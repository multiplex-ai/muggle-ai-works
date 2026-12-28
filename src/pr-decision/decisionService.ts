import { basename } from "path";
import { DEFAULT_PREFERENCES, PREFERENCE_ALLOWED_VALUES } from "../../packages/mcps/src/shared/preferences-constants.js";
import { PreferenceKey, PreferenceValue } from "../../packages/mcps/src/shared/preferences-types.js";
import { readPrAuthorLogin } from "../pr-walkthrough/gh.js";
import type { PrCoordinates } from "../pr-walkthrough/types.js";
import { WATERMARK_SAFE_DECISION_ID } from "../pr-watch/constants.js";
import {
  NO_CHOICE_LABEL,
  NO_DECISION_COMMENT_ID,
  OTHER_CHOICE_LABEL,
  REPO_SLUG_PATTERN,
} from "./constants.js";
import { isChatReachable } from "./chatReachability.js";
import { resolveDecisionRecord, resolveDocumentDecisionRecord } from "./decisionAnswer.js";
import { joinFallbackReasons, resolveDecisionChannel } from "./decisionChannel.js";
import { parseDecisionComment, parseDecisionMarker, renderDecisionComment } from "./decisionComment.js";
import {
  markDocumentDecisionAnswered,
  readDocumentDecisionChoice,
  removeDocumentDecision,
  renderDocumentDecisionBlock,
  upsertDocumentDecision,
} from "./decisionDocument.js";
import { isRepoRelativePath, readWorkingTreeDocument, writeWorkingTreeDocument } from "./decisionDocumentStore.js";
import { issueCommentUrl, listIssueComments, postIssueComment, readPrHeadRef, readRepoFileAtRef } from "./decisionGithub.js";
import { readDecisionSlotState } from "./decisionSlotState.js";
import { selectPrWorkingTree } from "./decisionWorkingTree.js";
import { lastSeenPrKey, readDecisionRecords, writeDecisionRecord } from "./decisionStore.js";
import { isMuggleSignedBody, signLoopBody } from "./postSignature.js";
import {
  DecisionChannel,
  DecisionState,
  RepoFileReadStatus,
  type AnswerEligibility,
  type DecisionDeps,
  type DecisionPostOutcome,
  type DecisionPostRequest,
  type DecisionReadOutcome,
  type DecisionReadRequest,
  type DecisionReadout,
  type DecisionRecord,
  type DecisionSlotState,
  type GithubIssueComment,
  type RepoFileRead,
  type ResolvedDecisionChannel,
} from "./types.js";

/** A request the decision commands refuse before touching the PR or the slot. */
export class DecisionRequestError extends Error {}

function validatePostRequest(request: DecisionPostRequest): void {
  if (!WATERMARK_SAFE_DECISION_ID.test(request.decisionId)) {
    throw new DecisionRequestError(`--id must match ${WATERMARK_SAFE_DECISION_ID}`);
  }
  if (!REPO_SLUG_PATTERN.test(request.repo)) throw new DecisionRequestError("--repo must be <owner>/<repo>");
  if (request.question.trim() === "") throw new DecisionRequestError("--question is empty");
  if (request.options.length === 0) throw new DecisionRequestError("at least one --option is required");
  if (request.blocks.trim() === "") throw new DecisionRequestError("--blocks is empty");
  const defaultOption = request.defaultOption;
  if (defaultOption !== null && (!Number.isInteger(defaultOption) || defaultOption < 1 || defaultOption > request.options.length)) {
    throw new DecisionRequestError(`--default must name one of the ${request.options.length} options`);
  }
  if (request.defaultAfterSeconds !== null && defaultOption === null) {
    throw new DecisionRequestError("--default-after needs --default");
  }
  if (request.fallbackReason !== null) {
    if (request.channelOverride === null) throw new DecisionRequestError("--fallback-reason needs --channel");
    if (request.channelOverride !== DecisionChannel.PullRequest) {
      throw new DecisionRequestError("--fallback-reason re-posts on the pull request: use --channel pr");
    }
    if (request.fallbackReason.trim() === "") throw new DecisionRequestError("--fallback-reason is empty");
  }
}

function openRecord(fields: Omit<DecisionRecord, "state" | "choice" | "choiceText" | "answeredBy" | "answeredAtEpochSeconds">): DecisionRecord {
  return {
    state: DecisionState.Open,
    question: fields.question,
    options: fields.options,
    defaultOption: fields.defaultOption,
    defaultAfterEpochSeconds: fields.defaultAfterEpochSeconds,
    commentId: fields.commentId,
    choice: null,
    choiceText: null,
    answeredBy: null,
    answeredAtEpochSeconds: null,
    blocks: fields.blocks,
    channel: fields.channel,
    documentPath: fields.documentPath,
    fallbackFrom: fields.fallbackFrom,
    fallbackReason: fields.fallbackReason,
  };
}

function findPostedDecisionComment(
  comments: GithubIssueComment[],
  decisionId: string,
  slotSlug: string,
): GithubIssueComment | undefined {
  return comments.find((comment) => {
    const marker = parseDecisionMarker(comment.body);
    return marker?.decisionId === decisionId && marker.slotSlug === slotSlug;
  });
}

// An unset or invalid value reads as the shipped default, so a hand-edited preferences file cannot strand a decision.
function readChannelPreference(
  deps: DecisionDeps,
  preferenceKey: PreferenceKey.DecisionChannel | PreferenceKey.DecisionDocument,
): PreferenceValue {
  const configuredValue = deps.readPreference(preferenceKey);
  return PREFERENCE_ALLOWED_VALUES[preferenceKey].find((allowedValue) => allowedValue === configuredValue) ?? DEFAULT_PREFERENCES[preferenceKey];
}

function existingOutcome(pr: PrCoordinates, decisionId: string, record: DecisionRecord): DecisionPostOutcome {
  const isOnPullRequest = record.channel === DecisionChannel.PullRequest;
  return {
    decisionId: decisionId,
    channel: record.channel,
    posted: isOnPullRequest ? { commentId: record.commentId, url: issueCommentUrl(pr, record.commentId) } : null,
    documentPath: record.documentPath,
    fallbackFrom: record.fallbackFrom,
    isExisting: true,
  };
}

function readHeadRefOrRefuse(pr: PrCoordinates, deps: DecisionDeps): string {
  const headRef = readPrHeadRef(pr, deps.runGh);
  if (headRef === null) {
    throw new DecisionRequestError(`could not read the head branch of ${lastSeenPrKey(pr.repo, pr.prNumber)}; nothing was posted`);
  }
  return headRef;
}

function workingTreeCandidates(slotState: DecisionSlotState, workingDirectory: string): string[] {
  return [...slotState.workingTreePaths, workingDirectory];
}

interface PostTarget {
  resolved: ResolvedDecisionChannel;
  /** The PR's head branch, read only when the spec document had to be looked up. */
  headRef: string | null;
}

function resolvePostTarget(
  request: DecisionPostRequest,
  existing: DecisionRecord | undefined,
  slotState: DecisionSlotState,
  pr: PrCoordinates,
  deps: DecisionDeps,
): PostTarget {
  if (request.channelOverride === DecisionChannel.PullRequest) {
    const isFallback = request.fallbackReason !== null && existing !== undefined;
    return {
      resolved: {
        channel: DecisionChannel.PullRequest,
        documentPath: null,
        fallbackFrom: isFallback ? DecisionChannel.SpecDocument : null,
        // `fallbackFrom` holds one channel, so an earlier fallback (chat to spec) survives only in the reason.
        fallbackReason: isFallback ? joinFallbackReasons([existing.fallbackReason, request.fallbackReason]) : null,
      },
      headRef: null,
    };
  }
  const isSpecPinned = request.channelOverride === DecisionChannel.SpecDocument;
  // A pinned chat still goes through reachability, so an unattended run falls back to the document, noted.
  const pinnedChannel = request.channelOverride === DecisionChannel.Chat ? PreferenceValue.Chat : null;
  const preferredChannel = isSpecPinned
    ? PreferenceValue.Document
    : (pinnedChannel ?? readChannelPreference(deps, PreferenceKey.DecisionChannel));
  const preferredDocument = isSpecPinned ? PreferenceValue.Spec : readChannelPreference(deps, PreferenceKey.DecisionDocument);
  const isChatOpen = isChatReachable(deps.environment, deps.readPreference(PreferenceKey.ChatQuestions));
  const specDocumentPath = slotState.specDocumentPath;
  const isSpecLookupNeeded =
    specDocumentPath !== null &&
    isRepoRelativePath(specDocumentPath) &&
    preferredDocument !== PreferenceValue.Pr &&
    !(preferredChannel === PreferenceValue.Chat && isChatOpen);
  const headRef = isSpecLookupNeeded ? readHeadRefOrRefuse(pr, deps) : null;
  const headFile = headRef === null || specDocumentPath === null ? null : readRepoFileAtRef(pr.repo, specDocumentPath, headRef, deps.runGh);
  // Only a file the provider says is missing reads as "not at head"; an unreadable provider must not move the
  // decision to the PR for good.
  if (headFile?.status === RepoFileReadStatus.Unreadable) {
    throw new DecisionRequestError(`could not read ${specDocumentPath} at the head of ${lastSeenPrKey(pr.repo, pr.prNumber)}; nothing was posted`);
  }
  const isSpecDocumentAtHead = headFile?.status === RepoFileReadStatus.Found;
  const resolved = resolveDecisionChannel({
    preferredChannel: preferredChannel,
    preferredDocument: preferredDocument,
    specDocumentPath: specDocumentPath,
    isSpecDocumentAtHead: isSpecDocumentAtHead,
    isChatReachable: isChatOpen,
  });
  if (isSpecPinned && resolved.channel !== DecisionChannel.SpecDocument) {
    throw new DecisionRequestError(`--channel spec cannot be used: ${resolved.fallbackReason ?? "no spec document"}`);
  }
  return { resolved: resolved, headRef: headRef };
}

function postToPullRequest(
  request: DecisionPostRequest,
  resolved: ResolvedDecisionChannel,
  pr: PrCoordinates,
  deps: DecisionDeps,
): DecisionPostOutcome {
  const prKey = lastSeenPrKey(request.repo, request.prNumber);
  const comments = listIssueComments(pr, deps.runGh);
  if (comments === null) throw new DecisionRequestError(`could not read the comments of ${prKey}`);
  const slotSlug = basename(request.slotPath);
  const channelFields = {
    blocks: request.blocks,
    channel: DecisionChannel.PullRequest,
    documentPath: null,
    fallbackFrom: resolved.fallbackFrom,
    fallbackReason: resolved.fallbackReason,
  };
  const outcomeOf = (commentId: number, url: string, isExisting: boolean): DecisionPostOutcome => ({
    decisionId: request.decisionId,
    channel: DecisionChannel.PullRequest,
    posted: { commentId: commentId, url: url },
    documentPath: null,
    fallbackFrom: resolved.fallbackFrom,
    isExisting: isExisting,
  });
  const alreadyPosted = findPostedDecisionComment(comments, request.decisionId, slotSlug);
  const postedSpec = alreadyPosted ? parseDecisionComment(alreadyPosted.body) : null;
  if (alreadyPosted && postedSpec) {
    writeDecisionRecord(
      request.slotPath,
      prKey,
      request.decisionId,
      openRecord({ ...postedSpec, ...channelFields, commentId: alreadyPosted.id }),
    );
    return outcomeOf(alreadyPosted.id, alreadyPosted.html_url ?? issueCommentUrl(pr, alreadyPosted.id), true);
  }
  const defaultAfterEpochSeconds =
    request.defaultAfterSeconds === null ? null : deps.nowEpochSeconds() + request.defaultAfterSeconds;
  const spec = {
    decisionId: request.decisionId,
    slotSlug: slotSlug,
    question: request.question,
    options: request.options,
    defaultOption: request.defaultOption,
    defaultAfterEpochSeconds: defaultAfterEpochSeconds,
    blocks: request.blocks,
    fallbackReason: resolved.fallbackReason,
  };
  const posted = postIssueComment(pr, renderDecisionComment(spec), deps.runGh);
  if (!posted) throw new DecisionRequestError(`could not post the decision comment on ${prKey}`);
  writeDecisionRecord(request.slotPath, prKey, request.decisionId, openRecord({ ...spec, ...channelFields, commentId: posted.commentId }));
  return outcomeOf(posted.commentId, posted.url, false);
}

function postToDocument(
  request: DecisionPostRequest,
  target: PostTarget,
  slotState: DecisionSlotState,
  pr: PrCoordinates,
  deps: DecisionDeps,
): DecisionPostOutcome {
  const { resolved, headRef } = target;
  const documentPath = resolved.documentPath ?? "";
  const workingTreePath =
    headRef === null ? null : selectPrWorkingTree(workingTreeCandidates(slotState, request.workingDirectory), pr, headRef);
  const fileText = workingTreePath === null ? null : readWorkingTreeDocument(workingTreePath, documentPath);
  if (headRef === null || workingTreePath === null || fileText === null) {
    const unavailableReason =
      workingTreePath === null
        ? `no working tree in the slot is a checkout of ${pr.repo} on \`${headRef ?? ""}\``
        : `the spec document \`${documentPath}\` is not in the working tree \`${workingTreePath}\``;
    return postToPullRequest(
      request,
      {
        channel: DecisionChannel.PullRequest,
        documentPath: null,
        fallbackFrom: resolved.fallbackFrom ?? DecisionChannel.SpecDocument,
        fallbackReason: joinFallbackReasons([resolved.fallbackReason, unavailableReason]),
      },
      pr,
      deps,
    );
  }
  const record = openRecord({
    question: request.question,
    options: request.options,
    defaultOption: request.defaultOption,
    defaultAfterEpochSeconds: request.defaultAfterSeconds === null ? null : deps.nowEpochSeconds() + request.defaultAfterSeconds,
    commentId: NO_DECISION_COMMENT_ID,
    blocks: request.blocks,
    channel: DecisionChannel.SpecDocument,
    documentPath: documentPath,
    fallbackFrom: resolved.fallbackFrom,
    fallbackReason: resolved.fallbackReason,
  });
  const block = renderDocumentDecisionBlock(record, request.decisionId, basename(request.slotPath), headRef);
  if (!writeWorkingTreeDocument(workingTreePath, documentPath, upsertDocumentDecision(fileText, request.decisionId, block))) {
    throw new DecisionRequestError(`could not write the decision into ${documentPath} under ${workingTreePath}`);
  }
  writeDecisionRecord(request.slotPath, lastSeenPrKey(request.repo, request.prNumber), request.decisionId, record);
  return {
    decisionId: request.decisionId,
    channel: DecisionChannel.SpecDocument,
    posted: null,
    documentPath: documentPath,
    fallbackFrom: resolved.fallbackFrom,
    isExisting: false,
  };
}

// Removed before the PR post: should the post fail, the record stays a replaceable spec decision and a retry posts it.
function removeSpecBlock(
  request: DecisionPostRequest,
  existing: DecisionRecord,
  slotState: DecisionSlotState,
  pr: PrCoordinates,
  deps: DecisionDeps,
): void {
  const documentPath = existing.documentPath;
  if (documentPath === null) return;
  const headRef = readHeadRefOrRefuse(pr, deps);
  const workingTreePath = selectPrWorkingTree(workingTreeCandidates(slotState, request.workingDirectory), pr, headRef);
  const fileText = workingTreePath === null ? null : readWorkingTreeDocument(workingTreePath, documentPath);
  if (workingTreePath === null || fileText === null) return;
  const withoutBlock = removeDocumentDecision(fileText, request.decisionId);
  if (withoutBlock !== fileText && !writeWorkingTreeDocument(workingTreePath, documentPath, withoutBlock)) {
    throw new DecisionRequestError(`could not remove decision ${request.decisionId} from ${documentPath} under ${workingTreePath}; nothing was posted`);
  }
}

/**
 * Asks a decision where the owner's `decisionChannel` and `decisionDocument` preferences send it, or where
 * `--channel` names (a named chat still falls back when nobody can answer there): in chat (no record), as a comment
 * on the PR, or as a block in the spec document of the working tree on the PR's repo and head branch (which the
 * caller must push). Every post but chat records the decision open in the slot's `last_seen.json`.
 *
 * Idempotent per decision id: an id the slot already records, or whose comment is already on the PR, is returned as
 * it stands whatever the current preferences. The one re-post is `--channel pr` with `--fallback-reason` for an open
 * spec decision whose push failed; it removes the spec block from the working tree and replaces the record.
 * @throws {DecisionRequestError} When the request is malformed, or the PR, its head branch, the spec document at the
 *   head, or the working-tree copy cannot be read or written.
 */
export function postDecision(request: DecisionPostRequest, deps: DecisionDeps): DecisionPostOutcome {
  validatePostRequest(request);
  const pr: PrCoordinates = { repo: request.repo, prNumber: request.prNumber };
  const existing = readDecisionRecords(request.slotPath, lastSeenPrKey(request.repo, request.prNumber))[request.decisionId];
  const isFallbackRepost = request.fallbackReason !== null;
  if (isFallbackRepost && existing === undefined) {
    throw new DecisionRequestError(`--fallback-reason replaces a spec decision; none is recorded for ${request.decisionId}`);
  }
  const isReplaceable = existing?.channel === DecisionChannel.SpecDocument && existing.state === DecisionState.Open;
  if (existing && !(isFallbackRepost && isReplaceable)) return existingOutcome(pr, request.decisionId, existing);
  const slotState = readDecisionSlotState(request.slotPath);
  if (existing) removeSpecBlock(request, existing, slotState, pr, deps);
  const target = resolvePostTarget(request, existing, slotState, pr, deps);
  if (target.resolved.channel === DecisionChannel.Chat) {
    return {
      decisionId: request.decisionId,
      channel: DecisionChannel.Chat,
      posted: null,
      documentPath: null,
      fallbackFrom: null,
      isExisting: false,
    };
  }
  if (target.resolved.channel === DecisionChannel.SpecDocument) return postToDocument(request, target, slotState, pr, deps);
  return postToPullRequest(request, target.resolved, pr, deps);
}

/** The receipt posted under a settled decision: `Decision <id>: chose <n> — <option text>. Resuming.` */
export function renderDecisionReceipt(decisionId: string, record: DecisionRecord): string {
  const chosen = record.choice === null ? OTHER_CHOICE_LABEL : String(record.choice);
  return `Decision ${decisionId}: chose ${chosen} — ${record.choiceText ?? ""}. Resuming.`;
}

function hasPostedReceipt(comments: GithubIssueComment[], decisionId: string): boolean {
  const receiptOpening = `Decision ${decisionId}: chose `;
  return comments.some((comment) => isMuggleSignedBody(comment.body) && comment.body.startsWith(receiptOpening));
}

interface DocumentReadContext {
  pr: PrCoordinates;
  prKey: string;
  /** The PR's head branch, or null when no spec decision is open or it could not be read. */
  headRef: string | null;
  /** The checkout on the PR's repo and head branch, or null when the slot names none. */
  workingTreePath: string | null;
  headFileByPath: Map<string, RepoFileRead>;
  /** The PR's comments, where `/muggle <id> <n>` replies to a spec decision are read; empty when none could be listed. */
  comments: GithubIssueComment[];
  eligibility: AnswerEligibility;
  failures: string[];
}

// The worktree copy is marked before the record is written, as a receipt is posted first; a failed mark is reported
// but still records the answer, since the owner's tick is already on the branch.
function settleDocumentDecision(
  decisionId: string,
  record: DecisionRecord,
  request: DecisionReadRequest,
  context: DocumentReadContext,
  deps: DecisionDeps,
): DecisionReadout {
  const unchanged = { decisionId: decisionId, record: record };
  const { headRef, workingTreePath } = context;
  const documentPath = record.documentPath;
  if (headRef === null) return unchanged;
  if (documentPath === null) {
    context.failures.push(`decision ${decisionId} names no spec document`);
    return unchanged;
  }
  const headFile = context.headFileByPath.get(documentPath) ?? readRepoFileAtRef(context.pr.repo, documentPath, headRef, deps.runGh);
  context.headFileByPath.set(documentPath, headFile);
  if (headFile.fileText === null) {
    context.failures.push(
      headFile.status === RepoFileReadStatus.Missing
        ? `${documentPath} is not on the head branch of ${context.prKey}; decision ${decisionId} stays open`
        : `could not read ${documentPath} at the head of ${context.prKey}`,
    );
    return unchanged;
  }
  const resolved = resolveDocumentDecisionRecord(
    record,
    decisionId,
    readDocumentDecisionChoice(headFile.fileText, decisionId),
    context.comments,
    context.eligibility,
    deps.nowEpochSeconds(),
  );
  if (resolved.state === DecisionState.Open) return { decisionId: decisionId, record: resolved };
  const worktreeText = workingTreePath === null ? null : readWorkingTreeDocument(workingTreePath, documentPath);
  const markedText =
    worktreeText === null ? null : markDocumentDecisionAnswered(worktreeText, decisionId, resolved.choice, resolved.choiceText ?? "");
  if (workingTreePath === null || markedText === null || !writeWorkingTreeDocument(workingTreePath, documentPath, markedText)) {
    context.failures.push(
      `could not mark decision ${decisionId} settled in ${documentPath}: no working tree of ${context.pr.repo} on \`${headRef}\` holds it`,
    );
  }
  writeDecisionRecord(request.slotPath, context.prKey, decisionId, resolved);
  return { decisionId: decisionId, record: resolved };
}

function documentReadContext(
  request: DecisionReadRequest,
  pr: PrCoordinates,
  isAnySpecOpen: boolean,
  comments: GithubIssueComment[],
  eligibility: AnswerEligibility,
  failures: string[],
  deps: DecisionDeps,
): DocumentReadContext {
  const prKey = lastSeenPrKey(request.repo, request.prNumber);
  const headRef = isAnySpecOpen ? readPrHeadRef(pr, deps.runGh) : null;
  if (isAnySpecOpen && headRef === null) failures.push(`could not read the head branch of ${prKey}; its spec decisions stay open`);
  const candidates = headRef === null ? [] : workingTreeCandidates(readDecisionSlotState(request.slotPath), request.workingDirectory);
  return {
    pr: pr,
    prKey: prKey,
    headRef: headRef,
    workingTreePath: headRef === null ? null : selectPrWorkingTree(candidates, pr, headRef),
    headFileByPath: new Map<string, RepoFileRead>(),
    comments: comments,
    eligibility: eligibility,
    failures: failures,
  };
}

/**
 * Reads the answers to a slot's decisions and records each one answered or defaulted. A PR-comment decision is read
 * from the PR's comments and gets a receipt, posted before its record is written so a failed post leaves it open for
 * the next read. A spec-document decision is read from its block at the PR head, and marked settled in the working
 * tree's copy, which the next push carries.
 */
export function readDecisions(request: DecisionReadRequest, deps: DecisionDeps): DecisionReadOutcome {
  const pr: PrCoordinates = { repo: request.repo, prNumber: request.prNumber };
  const prKey = lastSeenPrKey(request.repo, request.prNumber);
  const records = readDecisionRecords(request.slotPath, prKey);
  const decisionIds = request.decisionId === null ? Object.keys(records).sort() : [request.decisionId];
  const failures: string[] = [];
  const readouts: DecisionReadout[] = [];
  const isAnyOpenOn = (channel: DecisionChannel): boolean =>
    decisionIds.some((decisionId) => records[decisionId]?.state === DecisionState.Open && records[decisionId].channel === channel);
  const isAnySpecOpen = isAnyOpenOn(DecisionChannel.SpecDocument);
  const isAnyCommentRead = isAnyOpenOn(DecisionChannel.PullRequest) || isAnySpecOpen;
  const comments = isAnyCommentRead ? listIssueComments(pr, deps.runGh) : [];
  if (comments === null) failures.push(`could not read the comments of ${prKey}`);
  const eligibility = { prAuthorLogin: isAnyCommentRead && comments !== null ? readPrAuthorLogin(pr, deps.runGh) : null };
  const documentContext = documentReadContext(request, pr, isAnySpecOpen, comments ?? [], eligibility, failures, deps);
  for (const decisionId of decisionIds) {
    const record = records[decisionId];
    if (!record) {
      failures.push(`no decision ${decisionId} recorded for ${prKey}`);
      continue;
    }
    if (record.state !== DecisionState.Open) {
      readouts.push({ decisionId: decisionId, record: record });
      continue;
    }
    if (record.channel === DecisionChannel.SpecDocument) {
      readouts.push(settleDocumentDecision(decisionId, record, request, documentContext, deps));
      continue;
    }
    if (comments === null) {
      readouts.push({ decisionId: decisionId, record: record });
      continue;
    }
    const resolved = resolveDecisionRecord(record, decisionId, comments, eligibility, deps.nowEpochSeconds());
    if (resolved.state === DecisionState.Open) {
      readouts.push({ decisionId: decisionId, record: resolved });
      continue;
    }
    const isReceiptPosted =
      hasPostedReceipt(comments, decisionId) ||
      postIssueComment(pr, signLoopBody(renderDecisionReceipt(decisionId, resolved)), deps.runGh) !== null;
    if (!isReceiptPosted) {
      failures.push(`could not post the receipt for decision ${decisionId}; it stays open until the next read`);
      readouts.push({ decisionId: decisionId, record: record });
      continue;
    }
    writeDecisionRecord(request.slotPath, prKey, decisionId, resolved);
    readouts.push({ decisionId: decisionId, record: resolved });
  }
  return { readouts: readouts, failures: failures };
}

/**
 * `muggle decision post`'s output line, with ` fallback-from=<channel>` when a fallback applied:
 * `DECISION-POSTED id=<id> channel=pr comment=<n> url=<url>`, `DECISION-POSTED id=<id> channel=spec doc=<path>
 * push=required`, or `DECISION-CHAT id=<id>`.
 */
export function formatDecisionPostedLine(outcome: DecisionPostOutcome): string {
  const fallbackSuffix = outcome.fallbackFrom === null ? "" : ` fallback-from=${outcome.fallbackFrom}`;
  if (outcome.channel === DecisionChannel.Chat) return `DECISION-CHAT id=${outcome.decisionId}${fallbackSuffix}`;
  if (outcome.channel === DecisionChannel.SpecDocument || outcome.posted === null) {
    return `DECISION-POSTED id=${outcome.decisionId} channel=${outcome.channel} doc=${outcome.documentPath ?? ""} push=required${fallbackSuffix}`;
  }
  const { commentId, url } = outcome.posted;
  return `DECISION-POSTED id=${outcome.decisionId} channel=${outcome.channel} comment=${commentId} url=${url}${fallbackSuffix}`;
}

/**
 * `muggle decision read`'s line for one decision:
 * `DECISION id=<id> state=<state> choice=<n|other|none> blocks=<directive> channel=<chat|pr|spec>`.
 */
export function formatDecisionReadLine(readout: DecisionReadout): string {
  const { record } = readout;
  const choiceLabel =
    record.state === DecisionState.Open
      ? NO_CHOICE_LABEL
      : record.choice === null
        ? OTHER_CHOICE_LABEL
        : String(record.choice);
  return `DECISION id=${readout.decisionId} state=${record.state} choice=${choiceLabel} blocks=${record.blocks} channel=${record.channel}`;
}
