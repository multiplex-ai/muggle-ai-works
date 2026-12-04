/**
 * Which listing is read next, and how a pass over one advances and ends.
 */

import { MAX_BATCH_FAILURES } from "../taste-capture/constants.js";
import {
  RATE_LIMIT_BACKOFF_MAX_MS,
  RATE_LIMIT_BACKOFF_MS,
  REVIEW_FAILURE_RETRY_MS,
  REVIEW_HISTORY_MS,
  REVIEW_PASS_INTERVAL_MS,
  REVIEW_PASS_OVERLAP_MS,
} from "./constants.js";
import { repositoryKeyOf } from "./repository-discovery.js";
import {
  ProviderFailure,
  type CandidateComment,
  type CommentPage,
  type HostBackoff,
  type RepositoryStream,
  type ReviewProvider,
  type ReviewProviderKind,
  type ReviewState,
  type StreamProgress,
} from "./types.js";

function isoAt(timeMs: number): string {
  return new Date(timeMs).toISOString();
}

function isWaiting(retryAt: string | undefined, nowMs: number): boolean {
  return retryAt !== undefined && Date.parse(retryAt) > nowMs;
}

// A pass not yet under way has reached nowhere, so what is new is read before older history.
function reachedMs(progress: StreamProgress | undefined): number {
  return progress?.reachedAt === undefined ? Number.MAX_SAFE_INTEGER : Date.parse(progress.reachedAt);
}

/**
 * The listing to read now: of those neither waiting nor passed over this tick, the one whose pass has reached
 * least far back, so history is read newest first across repositories.
 */
export function selectDueStream(
  reviewState: ReviewState,
  providers: Record<ReviewProviderKind, ReviewProvider>,
  skippedStreamKeys: ReadonlySet<string>,
  nowMs: number,
): RepositoryStream | undefined {
  const dueStreams = reviewState.repositories
    .filter((repository) => !isWaiting(reviewState.hostBackoffs[repository.host]?.retryAt, nowMs))
    .flatMap((repository) =>
      providers[repository.providerKind].streams.map((stream) => ({
        repository: repository,
        stream: stream,
        streamKey: `${repositoryKeyOf(repository)}#${stream}`,
      })),
    )
    .filter(({ streamKey }) => !skippedStreamKeys.has(streamKey) && !isWaiting(reviewState.streams[streamKey]?.nextPassAt, nowMs));
  return dueStreams.sort(
    (first, second) => reachedMs(reviewState.streams[second.streamKey]) - reachedMs(reviewState.streams[first.streamKey]),
  )[0];
}

/** The listing's progress with a pass under way. A new listing reaches back the whole history from the opt-in. */
export function startPass(progress: StreamProgress | undefined, collectSince: string, nowMs: number): StreamProgress {
  const known = progress ?? { since: isoAt(Date.parse(collectSince) - REVIEW_HISTORY_MS), judged: {} };
  return { ...known, passStartedAt: known.passStartedAt ?? isoAt(nowMs) };
}

/** The progress once these comments need no further judging. */
export function markJudged(progress: StreamProgress, candidates: CandidateComment[]): StreamProgress {
  const { failedBatch: _failedBatch, ...kept } = progress;
  const judged = { ...kept.judged };
  for (const candidate of candidates) judged[candidate.commentKey] = candidate.createdAt;
  return { ...kept, judged: judged };
}

/** The progress after a failed model call: the batch is retried until it has failed often enough to be passed over. */
export function markBatchFailed(progress: StreamProgress, batch: CandidateComment[]): StreamProgress {
  const { commentKey } = batch[0];
  const earlierFailures = progress.failedBatch?.commentKey === commentKey ? progress.failedBatch.failureCount : 0;
  const failureCount = earlierFailures + 1;
  if (failureCount >= MAX_BATCH_FAILURES) return markJudged(progress, batch);
  return { ...progress, failedBatch: { commentKey: commentKey, failureCount: failureCount } };
}

/**
 * The progress once every comment of a page is handled: on to the next page, or the pass is over and the next
 * one reads only from shortly before this one started.
 */
export function advancePass(progress: StreamProgress, page: CommentPage, nowMs: number): StreamProgress {
  const isWithinRange = page.oldestAt === undefined || Date.parse(page.oldestAt) >= Date.parse(progress.since);
  if (page.nextCursor !== undefined && isWithinRange) {
    return { ...progress, cursor: page.nextCursor, reachedAt: page.oldestAt };
  }

  const startedMs = Date.parse(progress.passStartedAt ?? isoAt(nowMs));
  const sinceMs = Math.max(Date.parse(progress.since), startedMs - REVIEW_PASS_OVERLAP_MS);
  return {
    since: isoAt(sinceMs),
    judged: Object.fromEntries(Object.entries(progress.judged).filter(([, createdAt]) => Date.parse(createdAt) >= sinceMs)),
    nextPassAt: isoAt(nowMs + REVIEW_PASS_INTERVAL_MS),
  };
}

/** How long to leave a host alone after a failed call to it. */
export function backoffAfter(failure: ProviderFailure, earlier: HostBackoff | undefined, nowMs: number): HostBackoff {
  if (failure !== ProviderFailure.RateLimited) return { retryAt: isoAt(nowMs + REVIEW_FAILURE_RETRY_MS), rateLimitCount: 0 };
  const rateLimitCount = (earlier?.rateLimitCount ?? 0) + 1;
  const waitMs = Math.min(RATE_LIMIT_BACKOFF_MS * 2 ** (rateLimitCount - 1), RATE_LIMIT_BACKOFF_MAX_MS);
  return { retryAt: isoAt(nowMs + waitMs), rateLimitCount: rateLimitCount };
}
