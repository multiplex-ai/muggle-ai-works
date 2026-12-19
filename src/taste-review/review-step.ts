/**
 * One collection pass: look up the repositories worked in, read a bounded number of comment pages, have the
 * model judge the user's own unmarked comments and journal the ones that state taste.
 */

import { existsSync, mkdirSync, rmSync } from "fs";
import { PreferenceValue } from "../../packages/mcps/src/shared/preferences-types.js";
import { getTasteReviewStatePath } from "../../packages/mcps/src/shared/taste-profile/taste-paths.js";
import { readTasteCustomDisciplineFile } from "../../packages/mcps/src/shared/taste-profile/taste-custom-discipline-store.js";
import {
  appendTasteSignal,
  listJournaledReviewCommentKeys,
} from "../../packages/mcps/src/shared/taste-profile/taste-signal-journal.js";
import { TasteSignalKind } from "../../packages/mcps/src/shared/taste-profile/types.js";
import { withFileLock } from "../guardrails/store/fileLock.js";
import { resolveCapturePaths } from "../taste-capture/capture-paths.js";
import {
  CAPTURE_STEP_TIME_LIMIT_MS,
  MAX_MODEL_CALLS_PER_DAY,
  MAX_MODEL_CALLS_PER_TICK,
  MAX_TURNS_PER_CALL,
  MODEL_CALL_MIN_TIME_MS,
  MODEL_CALL_TIMEOUT_MS,
} from "../taste-capture/constants.js";
import { hasModelCallLeft, recordModelCall } from "../taste-capture/model-call-ceiling.js";
import type { CapturePaths } from "../taste-capture/types.js";
import { selectCandidates } from "./candidate-selection.js";
import { validateCommentJudgements } from "./comment-judgement.js";
import {
  MAX_PROVIDER_CALLS_PER_TICK,
  PROVIDER_COMMAND_TIMEOUT_MS,
  REPOSITORY_REFRESH_MS,
  REVIEW_CALL_CEILING_BESIDE_CHAT_CAPTURE,
} from "./constants.js";
import { createProviderCli } from "./providers/provider-cli.js";
import { createReviewProviders } from "./providers/review-providers.js";
import { discoverRepositories, repositoryKeyOf } from "./repository-discovery.js";
import { readReviewState, writeReviewState } from "./review-state.js";
import { advancePass, backoffAfter, markBatchFailed, markJudged, selectDueStream, startPass } from "./stream-progress.js";
import {
  ProviderFailure,
  type CandidateComment,
  type CommentPage,
  type JudgedComment,
  type RepositoryStream,
  type ReviewDeps,
  type ReviewerIdentity,
  type ReviewProvider,
  type ReviewProviderKind,
  type ReviewRepository,
  type ReviewState,
  type StreamProgress,
} from "./types.js";

interface ReviewTick {
  deps: ReviewDeps;
  paths: CapturePaths;
  statePath: string;
  reviewState: ReviewState;
  deadlineMs: number;
  providers: Record<ReviewProviderKind, ReviewProvider>;
  reviewersByHost: Map<string, ReviewerIdentity>;
  /** Listings not to be read again this tick. */
  skippedStreamKeys: Set<string>;
  providerCallCount: number;
  modelCallCount: number;
}

function isCollectionOn(deps: ReviewDeps): boolean {
  return deps.readCollectionPreference() === PreferenceValue.Always;
}

// The preference writer deletes the state when collection is turned off, even if it is turned on again before this asks.
function isOptInStanding(tick: ReviewTick): boolean {
  return isCollectionOn(tick.deps) && readReviewState(tick.statePath).collectSince === tick.reviewState.collectSince;
}

// False once the opt-in this tick runs under is gone: writing the state back would revive it.
function saveIfOptInStands(tick: ReviewTick): boolean {
  if (!isOptInStanding(tick)) return false;
  writeReviewState(tick.statePath, tick.reviewState, new Date(tick.deps.nowMs()).toISOString());
  return true;
}

function hasReviewCallLeft({ deps, paths }: ReviewTick): boolean {
  const isChatCaptureOn = deps.readChatCapturePreference() === PreferenceValue.Always;
  const dailyCeiling = isChatCaptureOn ? REVIEW_CALL_CEILING_BESIDE_CHAT_CAPTURE : MAX_MODEL_CALLS_PER_DAY;
  return hasModelCallLeft(paths.modelCallLedgerPath, deps.nowMs(), dailyCeiling);
}

function callTimeoutMs({ deps, deadlineMs }: ReviewTick): number {
  return Math.max(1, Math.min(PROVIDER_COMMAND_TIMEOUT_MS, deadlineMs - deps.nowMs()));
}

function hasProviderCallLeft(tick: ReviewTick): boolean {
  return tick.providerCallCount < MAX_PROVIDER_CALLS_PER_TICK && tick.deps.nowMs() < tick.deadlineMs;
}

function refreshRepositories({ deps, paths, reviewState, deadlineMs }: ReviewTick): void {
  const refreshedMs = Date.parse(reviewState.repositoriesRefreshedAt ?? "");
  if (deps.nowMs() - refreshedMs < REPOSITORY_REFRESH_MS) return;
  const found = discoverRepositories(deps, paths.runDir, deadlineMs);
  const foundKeys = new Set(found.map(repositoryKeyOf));
  // A repository whose transcripts are gone was still worked in.
  const earlier = reviewState.repositories.filter((repository: ReviewRepository) => !foundKeys.has(repositoryKeyOf(repository)));
  reviewState.repositories = [...found, ...earlier];
  reviewState.repositoriesRefreshedAt = new Date(deps.nowMs()).toISOString();
}

// A rate limit holds the whole host; any other failure only what failed, so one repository never stops the rest.
function holdAfterFailure(
  tick: ReviewTick,
  failure: ProviderFailure,
  due: RepositoryStream,
  progress: StreamProgress | undefined,
): void {
  const { host } = due.repository;
  const backoff = backoffAfter(failure, tick.reviewState.hostBackoffs[host], tick.deps.nowMs());
  if (failure === ProviderFailure.RateLimited || !progress) tick.reviewState.hostBackoffs[host] = backoff;
  else tick.reviewState.streams[due.streamKey] = { ...progress, nextPassAt: backoff.retryAt };
}

function journalComment(tick: ReviewTick, repository: ReviewRepository, judged: JudgedComment): void {
  appendTasteSignal(
    {
      kind: TasteSignalKind.ReviewComment,
      text: judged.candidate.said,
      decided: judged.decided,
      discipline: judged.discipline,
      projectId: repository.projectId,
      sourceRef: judged.candidate.url,
      isCollected: true,
      recordedAt: judged.candidate.createdAt,
    },
    tick.deps.dataDir,
  );
  tick.reviewState.lastCollectionAt = new Date(tick.deps.nowMs()).toISOString();
}

// Undefined ends the tick: no call may be made now, or the opt-in is gone.
function judgeBatch(
  tick: ReviewTick,
  due: RepositoryStream,
  progress: StreamProgress,
  batch: CandidateComment[],
): { progress: StreamProgress; isBatchSettled: boolean } | undefined {
  const timeLeftMs = tick.deadlineMs - tick.deps.nowMs();
  if (tick.modelCallCount >= MAX_MODEL_CALLS_PER_TICK || timeLeftMs < MODEL_CALL_MIN_TIME_MS) return undefined;
  if (!isOptInStanding(tick)) return undefined;
  // Counted before the call, so a tick killed mid-call still spends it.
  tick.modelCallCount += 1;
  recordModelCall(tick.paths.modelCallLedgerPath, tick.deps.nowMs());
  // Read at the moment of judging, so a discipline defined mid-session classifies from its first comment.
  const customDisciplines = readTasteCustomDisciplineFile(tick.deps.dataDir).customDisciplines;
  const rawJudgements = tick.deps.judgeComments({
    candidates: batch,
    runDir: tick.paths.runDir,
    timeoutMs: Math.min(MODEL_CALL_TIMEOUT_MS, timeLeftMs),
    customDisciplines: customDisciplines,
  });
  // The user may have turned collection off while the model was reading.
  if (!isOptInStanding(tick)) return undefined;

  if (rawJudgements === undefined) {
    tick.skippedStreamKeys.add(due.streamKey);
    return { progress: markBatchFailed(progress, batch), isBatchSettled: false };
  }
  for (const judged of validateCommentJudgements(rawJudgements, batch, customDisciplines)) {
    journalComment(tick, due.repository, judged);
  }
  return { progress: markJudged(progress, batch), isBatchSettled: true };
}

// Judges one batch of the page, and moves the pass on once nothing on the page is left. False ends the tick.
function handlePage(
  tick: ReviewTick,
  due: RepositoryStream,
  reviewer: ReviewerIdentity,
  progress: StreamProgress,
  page: CommentPage,
): boolean {
  const handledKeys = new Set([...Object.keys(progress.judged), ...listJournaledReviewCommentKeys(tick.deps.dataDir)]);
  const candidates = selectCandidates({ comments: page.comments, reviewer: reviewer, since: progress.since, handledKeys: handledKeys });
  const batch = candidates.slice(0, MAX_TURNS_PER_CALL);
  let nextProgress = progress;
  let isPageDone = batch.length === 0;

  if (batch.length > 0) {
    const judgement = judgeBatch(tick, due, progress, batch);
    if (!judgement) return false;
    nextProgress = judgement.progress;
    isPageDone = judgement.isBatchSettled && candidates.length === batch.length;
  }

  tick.reviewState.streams[due.streamKey] = isPageDone ? advancePass(nextProgress, page, tick.deps.nowMs()) : nextProgress;
  return saveIfOptInStands(tick);
}

// Asked once a tick for each host: the signed-in account is what tells the user's comments from others'.
function reviewerOf(tick: ReviewTick, due: RepositoryStream): ReviewerIdentity | undefined {
  const { host, providerKind } = due.repository;
  const knownReviewer = tick.reviewersByHost.get(host);
  if (knownReviewer) return knownReviewer;
  tick.providerCallCount += 1;
  const reviewerRead = tick.providers[providerKind].readReviewer(host, callTimeoutMs(tick));
  if (reviewerRead.failure !== undefined) {
    holdAfterFailure(tick, reviewerRead.failure, due, undefined);
    return undefined;
  }
  tick.reviewersByHost.set(host, reviewerRead.value);
  return reviewerRead.value;
}

function collectComments(tick: ReviewTick): void {
  while (hasProviderCallLeft(tick) && hasReviewCallLeft(tick)) {
    const due = selectDueStream(tick.reviewState, tick.providers, tick.skippedStreamKeys, tick.deps.nowMs());
    if (!due) return;

    const reviewer = reviewerOf(tick, due);
    if (!reviewer) {
      if (!saveIfOptInStands(tick)) return;
      continue;
    }
    if (!hasProviderCallLeft(tick)) return;

    const { nextPassAt: _nextPassAt, ...progress } = startPass(
      tick.reviewState.streams[due.streamKey],
      tick.reviewState.collectSince as string,
      tick.deps.nowMs(),
    );
    tick.providerCallCount += 1;
    const pageRead = tick.providers[due.repository.providerKind].readCommentPage({
      repository: due.repository,
      stream: due.stream,
      login: reviewer.login,
      since: progress.since,
      cursor: progress.cursor,
      timeoutMs: callTimeoutMs(tick),
    });
    if (pageRead.failure !== undefined) {
      holdAfterFailure(tick, pageRead.failure, due, progress);
      if (!saveIfOptInStands(tick)) return;
      continue;
    }
    delete tick.reviewState.hostBackoffs[due.repository.host];
    if (!handlePage(tick, due, reviewer, progress, pageRead.value)) return;
  }
}

function collectUnderLock(deps: ReviewDeps, paths: CapturePaths, statePath: string): void {
  const reviewState = readReviewState(statePath);
  if (reviewState.collectSince === undefined) {
    reviewState.collectSince = new Date(deps.nowMs()).toISOString();
    writeReviewState(statePath, reviewState, reviewState.collectSince);
  }
  const tick: ReviewTick = {
    deps: deps,
    paths: paths,
    statePath: statePath,
    reviewState: reviewState,
    deadlineMs: deps.nowMs() + CAPTURE_STEP_TIME_LIMIT_MS,
    providers: createReviewProviders(createProviderCli(deps.runCommand, paths.runDir)),
    reviewersByHost: new Map(),
    skippedStreamKeys: new Set(),
    providerCallCount: 0,
    modelCallCount: 0,
  };
  if (deps.isUsageNearLimit(deps.nowMs()) || !hasReviewCallLeft(tick)) return;
  refreshRepositories(tick);
  if (!saveIfOptInStands(tick)) return;
  collectComments(tick);
}

/**
 * Collect the user's own review comments when `tasteReviewCollection` is `always`; otherwise read nothing and
 * delete any earlier opt-in's state.
 */
export function runReviewStep(deps: ReviewDeps): void {
  const paths = resolveCapturePaths(deps.dataDir);
  const statePath = getTasteReviewStatePath(deps.dataDir);
  if (!isCollectionOn(deps)) {
    if (existsSync(statePath)) withFileLock(paths.lockPath, 0, () => rmSync(statePath, { force: true }));
    return;
  }
  mkdirSync(paths.runDir, { recursive: true });
  withFileLock(paths.lockPath, 0, () => collectUnderLock(deps, paths, statePath));
}
