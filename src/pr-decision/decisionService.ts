import { basename } from "path";
import { PreferenceKey, PreferenceValue } from "../../packages/mcps/src/shared/preferences-types.js";
import { readPrAuthorLogin } from "../pr-walkthrough/gh.js";
import type { PrCoordinates } from "../pr-walkthrough/types.js";
import {
  DECISION_FALLBACK_REPORT_LABEL,
  LINEAR_COMMENTS_PAGE_SIZE,
  LINEAR_KEY_MISSING_REASON,
  NO_CHOICE_LABEL,
  NO_DECISION_COMMENT_ID,
  OTHER_CHOICE_LABEL,
  REPLY_ADDRESSABLE_DECISION_ID,
  REPO_SLUG_PATTERN,
} from "./constants.js";
import { isChatReachable } from "./chatReachability.js";
import { newestReplyAnswer, resolveDecisionRecord, resolveDocumentDecisionRecord, settleDecisionRecord } from "./decisionAnswer.js";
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
import {
  issueCommentUrl,
  listIssueComments,
  listReviewComments,
  postIssueComment,
  postReviewCommentReply,
  readPrHead,
  readRepoFileAtRevision,
} from "./decisionGithub.js";
import { renderChatDecisionLines, renderReceiptOpening, renderThreadCopyBody } from "./decisionLines.js";
import { listLinearComments, postLinearComment, readLinearIssue } from "./decisionLinear.js";
import { resolveChannelPreference } from "./decisionPreferences.js";
import { readDecisionSlotState } from "./decisionSlotState.js";
import { selectPrWorkingTree } from "./decisionWorkingTree.js";
import { lastSeenPrKey, readDecisionRecords, writeDecisionRecord } from "./decisionStore.js";
import {
  hasTicketReceipt,
  renderTicketDecisionComment,
  resolveTicketDecisionRecord,
  ticketDecisionAnswer,
  ticketDecisionsOnIssue,
} from "./decisionTicket.js";
import { isMuggleSignedBody, signLoopBody, signTicketBody } from "./postSignature.js";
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
  type GithubReviewComment,
  type LinearComment,
  type LinearFailure,
  type LinearIssue,
  type PrHead,
  type RepoFileRead,
  type ResolvedDecisionChannel,
} from "./types.js";

/** A request the decision commands refuse before touching the PR or the slot. */
export class DecisionRequestError extends Error {}

function validatePostRequest(request: DecisionPostRequest): void {
  // An id a `/muggle <id> <n>` reply cannot name could be answered on the PR by a bare reply alone, never in a spec block.
  if (!REPLY_ADDRESSABLE_DECISION_ID.test(request.decisionId)) {
    throw new DecisionRequestError(`--id must match ${REPLY_ADDRESSABLE_DECISION_ID}`);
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
  if (request.threadCommentIds.length > 0 && request.channelOverride !== DecisionChannel.PullRequest) {
    throw new DecisionRequestError("--thread copies the decision into review threads of the pull request: use --channel pr");
  }
}

type SettledFieldName = "state" | "choice" | "choiceText" | "answeredBy" | "answeredAtEpochSeconds";
type OptionalFieldName = "ticketIssueId" | "ticketIdentifier" | "ticketCommentId" | "ticketUrl" | "threadCommentIds";

function openRecord(
  fields: Omit<DecisionRecord, SettledFieldName | OptionalFieldName> & Partial<Pick<DecisionRecord, OptionalFieldName>>,
): DecisionRecord {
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
    ticketIssueId: fields.ticketIssueId ?? null,
    ticketIdentifier: fields.ticketIdentifier ?? null,
    ticketCommentId: fields.ticketCommentId ?? null,
    ticketUrl: fields.ticketUrl ?? null,
    threadCommentIds: fields.threadCommentIds ?? [],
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

function existingOutcome(pr: PrCoordinates, decisionId: string, record: DecisionRecord): DecisionPostOutcome {
  const isOnPullRequest = record.channel === DecisionChannel.PullRequest;
  const { ticketIdentifier, ticketCommentId, ticketUrl } = record;
  const isOnTicket =
    record.channel === DecisionChannel.Ticket && ticketIdentifier !== null && ticketCommentId !== null && ticketUrl !== null;
  return {
    decisionId: decisionId,
    channel: record.channel,
    posted: isOnPullRequest ? { commentId: record.commentId, url: issueCommentUrl(pr, record.commentId) } : null,
    postedOnTicket: isOnTicket ? { issueIdentifier: ticketIdentifier, commentId: ticketCommentId, url: ticketUrl } : null,
    documentPath: record.documentPath,
    fallbackFrom: record.fallbackFrom,
    fallbackReason: record.fallbackReason,
    isExisting: true,
    warnings: [],
    chatQuestionLines: [],
  };
}

function readHeadOrRefuse(pr: PrCoordinates, deps: DecisionDeps): PrHead {
  const head = readPrHead(pr, deps.runGh);
  if (head === null) {
    throw new DecisionRequestError(`could not read the head branch of ${lastSeenPrKey(pr.repo, pr.prNumber)}; nothing was posted`);
  }
  return head;
}

function workingTreeCandidates(slotState: DecisionSlotState, workingDirectory: string): string[] {
  return [...slotState.workingTreePaths, workingDirectory];
}

interface PostTarget {
  resolved: ResolvedDecisionChannel;
  /** The PR's head, read only when the spec document had to be looked up. */
  head: PrHead | null;
  /** The Linear issue the decision is asked on, found only when it resolved to the ticket. */
  ticketIssue: LinearIssue | null;
}

function lookUpTicketIssue(slotState: DecisionSlotState, deps: DecisionDeps): LinearIssue | LinearFailure | null {
  if (slotState.ticketRef === null) return null;
  if (deps.runLinear === null) return { failure: LINEAR_KEY_MISSING_REASON };
  return readLinearIssue(slotState.ticketRef, deps.runLinear);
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
      head: null,
      ticketIssue: null,
    };
  }
  const isSpecPinned = request.channelOverride === DecisionChannel.SpecDocument;
  const isTicketPinned = request.channelOverride === DecisionChannel.Ticket;
  // A pinned chat still goes through reachability, so an unattended run falls back to the document, noted.
  const pinnedChannel = request.channelOverride === DecisionChannel.Chat ? PreferenceValue.Chat : null;
  const preferredChannel = isSpecPinned || isTicketPinned
    ? PreferenceValue.Document
    : (pinnedChannel ?? resolveChannelPreference(deps.readPreference, PreferenceKey.DecisionChannel));
  const preferredDocument = isTicketPinned
    ? PreferenceValue.Ticket
    : isSpecPinned
      ? PreferenceValue.Spec
      : resolveChannelPreference(deps.readPreference, PreferenceKey.DecisionDocument);
  const isChatOpen = isChatReachable(deps.environment, deps.readPreference(PreferenceKey.ChatQuestions));
  const specDocumentPath = slotState.specDocumentPath;
  const isSpecLookupNeeded =
    specDocumentPath !== null &&
    isRepoRelativePath(specDocumentPath) &&
    preferredDocument !== PreferenceValue.Pr &&
    preferredDocument !== PreferenceValue.Ticket &&
    !(preferredChannel === PreferenceValue.Chat && isChatOpen);
  // Only a decision headed for the ticket reads it, so every other channel makes no Linear call.
  const ticketIssue =
    preferredDocument === PreferenceValue.Ticket && !(preferredChannel === PreferenceValue.Chat && isChatOpen)
      ? lookUpTicketIssue(slotState, deps)
      : null;
  const head = isSpecLookupNeeded ? readHeadOrRefuse(pr, deps) : null;
  const headFile =
    head === null || specDocumentPath === null ? null : readRepoFileAtRevision(pr.repo, specDocumentPath, head.commitSha, deps.runGh);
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
    ticketIssue: ticketIssue,
  });
  if (isTicketPinned && resolved.channel !== DecisionChannel.Ticket) {
    throw new DecisionRequestError(`--channel ticket cannot be used: ${resolved.fallbackReason ?? "no ticket"}`);
  }
  if (isSpecPinned && resolved.channel !== DecisionChannel.SpecDocument) {
    throw new DecisionRequestError(`--channel spec cannot be used: ${resolved.fallbackReason ?? "no spec document"}`);
  }
  const foundIssue = ticketIssue !== null && !("failure" in ticketIssue) ? ticketIssue : null;
  return { resolved: resolved, head: head, ticketIssue: resolved.channel === DecisionChannel.Ticket ? foundIssue : null };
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
    threadCommentIds: request.threadCommentIds,
  };
  const outcomeOf = (commentId: number, url: string, isExisting: boolean, warnings: string[] = []): DecisionPostOutcome => ({
    decisionId: request.decisionId,
    channel: DecisionChannel.PullRequest,
    posted: { commentId: commentId, url: url },
    postedOnTicket: null,
    documentPath: null,
    fallbackFrom: resolved.fallbackFrom,
    fallbackReason: resolved.fallbackReason,
    isExisting: isExisting,
    warnings: warnings,
    chatQuestionLines: [],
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
  return outcomeOf(posted.commentId, posted.url, false, postThreadCopies(request, posted.url, pr, deps));
}

// Posted after the record is written, so a re-post of the id finds it and copies nothing twice. A refused copy is a
// warning: the decision comment stands and is answerable on its own.
function postThreadCopies(request: DecisionPostRequest, decisionUrl: string, pr: PrCoordinates, deps: DecisionDeps): string[] {
  const copyBody = signLoopBody(renderThreadCopyBody({ question: request.question, options: request.options }, decisionUrl));
  return request.threadCommentIds
    .filter((reviewCommentId) => !postReviewCommentReply(pr, reviewCommentId, copyBody, deps.runGh))
    .map(
      (reviewCommentId) =>
        `could not copy decision ${request.decisionId} into the thread of review comment ${reviewCommentId}; it is answerable on the decision comment`,
    );
}

function postToDocument(
  request: DecisionPostRequest,
  target: PostTarget,
  slotState: DecisionSlotState,
  pr: PrCoordinates,
  deps: DecisionDeps,
): DecisionPostOutcome {
  const { resolved, head } = target;
  const documentPath = resolved.documentPath ?? "";
  const workingTreePath =
    head === null ? null : selectPrWorkingTree(workingTreeCandidates(slotState, request.workingDirectory), pr, head.branch);
  const fileText = workingTreePath === null ? null : readWorkingTreeDocument(workingTreePath, documentPath);
  if (head === null || workingTreePath === null || fileText === null) {
    const unavailableReason =
      workingTreePath === null
        ? `no working tree in the slot is a checkout of ${pr.repo} on \`${head?.branch ?? ""}\``
        : `the spec document \`${documentPath}\` is not in the working tree \`${workingTreePath}\``;
    if (request.channelOverride === DecisionChannel.SpecDocument) {
      throw new DecisionRequestError(`--channel spec cannot be used: ${unavailableReason}`);
    }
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
  const block = renderDocumentDecisionBlock(record, request.decisionId, basename(request.slotPath), head.branch);
  if (!writeWorkingTreeDocument(workingTreePath, documentPath, upsertDocumentDecision(fileText, request.decisionId, block))) {
    throw new DecisionRequestError(`could not write the decision into ${documentPath} under ${workingTreePath}`);
  }
  writeDecisionRecord(request.slotPath, lastSeenPrKey(request.repo, request.prNumber), request.decisionId, record);
  return {
    decisionId: request.decisionId,
    channel: DecisionChannel.SpecDocument,
    posted: null,
    postedOnTicket: null,
    documentPath: documentPath,
    fallbackFrom: resolved.fallbackFrom,
    fallbackReason: resolved.fallbackReason,
    isExisting: false,
    warnings: [],
    chatQuestionLines: [],
  };
}

// A comment Linear will not take moves the decision to the PR, noted, as an unavailable spec document does.
function postToTicket(
  request: DecisionPostRequest,
  resolved: ResolvedDecisionChannel,
  issue: LinearIssue,
  pr: PrCoordinates,
  deps: DecisionDeps,
): DecisionPostOutcome {
  const record = openRecord({
    question: request.question,
    options: request.options,
    defaultOption: request.defaultOption,
    defaultAfterEpochSeconds: request.defaultAfterSeconds === null ? null : deps.nowEpochSeconds() + request.defaultAfterSeconds,
    commentId: NO_DECISION_COMMENT_ID,
    blocks: request.blocks,
    channel: DecisionChannel.Ticket,
    documentPath: null,
    fallbackFrom: resolved.fallbackFrom,
    fallbackReason: resolved.fallbackReason,
  });
  const posted =
    deps.runLinear === null
      ? { failure: LINEAR_KEY_MISSING_REASON }
      : postLinearComment(
          issue.issueId,
          renderTicketDecisionComment(record, request.decisionId, lastSeenPrKey(pr.repo, pr.prNumber)),
          null,
          deps.runLinear,
        );
  if ("failure" in posted) {
    if (request.channelOverride === DecisionChannel.Ticket) {
      throw new DecisionRequestError(`--channel ticket cannot be used: ${posted.failure}`);
    }
    return postToPullRequest(
      request,
      {
        channel: DecisionChannel.PullRequest,
        documentPath: null,
        fallbackFrom: resolved.fallbackFrom ?? DecisionChannel.Ticket,
        fallbackReason: joinFallbackReasons([resolved.fallbackReason, posted.failure]),
      },
      pr,
      deps,
    );
  }
  writeDecisionRecord(request.slotPath, lastSeenPrKey(request.repo, request.prNumber), request.decisionId, {
    ...record,
    ticketIssueId: issue.issueId,
    ticketIdentifier: issue.identifier,
    ticketCommentId: posted.commentId,
    ticketUrl: posted.url,
  });
  return {
    decisionId: request.decisionId,
    channel: DecisionChannel.Ticket,
    posted: null,
    postedOnTicket: { issueIdentifier: issue.identifier, commentId: posted.commentId, url: posted.url },
    documentPath: null,
    fallbackFrom: resolved.fallbackFrom,
    fallbackReason: resolved.fallbackReason,
    isExisting: false,
    warnings: [],
    chatQuestionLines: [],
  };
}

// Removed before the PR post: should the post fail, the record stays a replaceable spec decision and a retry posts it.
// With no checkout to remove it from, the re-post still goes ahead, and the warning says where the block is left.
function removeSpecBlock(
  request: DecisionPostRequest,
  existing: DecisionRecord,
  slotState: DecisionSlotState,
  pr: PrCoordinates,
  deps: DecisionDeps,
): string | null {
  const documentPath = existing.documentPath;
  if (documentPath === null) return null;
  const head = readHeadOrRefuse(pr, deps);
  const workingTreePath = selectPrWorkingTree(workingTreeCandidates(slotState, request.workingDirectory), pr, head.branch);
  const fileText = workingTreePath === null ? null : readWorkingTreeDocument(workingTreePath, documentPath);
  if (workingTreePath === null || fileText === null) {
    return (
      `the block of decision ${request.decisionId} was not removed: it was recorded in ${documentPath}, and no working tree ` +
      `of ${pr.repo} on \`${head.branch}\` holds that file; remove the block there before the next push`
    );
  }
  const withoutBlock = removeDocumentDecision(fileText, request.decisionId);
  if (withoutBlock !== fileText && !writeWorkingTreeDocument(workingTreePath, documentPath, withoutBlock)) {
    throw new DecisionRequestError(`could not remove decision ${request.decisionId} from ${documentPath} under ${workingTreePath}; nothing was posted`);
  }
  return null;
}

/**
 * Asks a decision where the owner's `decisionChannel` and `decisionDocument` preferences send it, or where
 * `--channel` names (a named chat still falls back when nobody can answer there): in chat (no record), as a comment
 * on the PR, as a block in the spec document of the working tree on the PR's repo and head branch (which the caller
 * must push), or as a comment on the Linear issue the slot's ticket names. Every post but chat records the decision
 * open in the slot's `last_seen.json`.
 *
 * With `--channel pr`, each `--thread` review comment gets a loop-signed copy of the decision in its thread, and the
 * record names those comments so `read` takes a `/muggle` reply there as an answer.
 *
 * Idempotent per decision id: an id the slot already records, or whose comment is already on the PR, is returned as
 * it stands whatever the current preferences, and no thread copy is posted again. The one re-post is `--channel pr` with `--fallback-reason` for an open
 * spec decision whose push failed; it removes the spec block from the working tree, or warns where it is left when
 * no checkout holds it, and replaces the record.
 * @throws {DecisionRequestError} When the request is malformed, or the PR, its head branch, the spec document at the
 *   head, or the working-tree copy cannot be read or written, or `--channel ticket` names a ticket Linear cannot take.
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
  const removalWarning = existing ? removeSpecBlock(request, existing, slotState, pr, deps) : null;
  const target = resolvePostTarget(request, existing, slotState, pr, deps);
  if (target.resolved.channel === DecisionChannel.Chat) {
    return {
      decisionId: request.decisionId,
      channel: DecisionChannel.Chat,
      posted: null,
      postedOnTicket: null,
      documentPath: null,
      fallbackFrom: null,
      fallbackReason: null,
      isExisting: false,
      warnings: [],
      chatQuestionLines: renderChatDecisionLines({
        question: request.question,
        options: request.options,
        defaultOption: request.defaultOption,
        blocks: request.blocks,
      }),
    };
  }
  const outcome =
    target.resolved.channel === DecisionChannel.SpecDocument
      ? postToDocument(request, target, slotState, pr, deps)
      : target.ticketIssue !== null
        ? postToTicket(request, target.resolved, target.ticketIssue, pr, deps)
        : postToPullRequest(request, target.resolved, pr, deps);
  return removalWarning === null ? outcome : { ...outcome, warnings: [removalWarning, ...outcome.warnings] };
}

/** The receipt posted under a settled decision: `Decision <id>: chose <n> — <option text>. Resuming.` */
export function renderDecisionReceipt(decisionId: string, record: DecisionRecord): string {
  const chosen = record.choice === null ? OTHER_CHOICE_LABEL : String(record.choice);
  return `${renderReceiptOpening(decisionId)}${chosen} — ${record.choiceText ?? ""}. Resuming.`;
}

function hasPostedReceipt(comments: GithubIssueComment[], decisionId: string): boolean {
  const receiptOpening = renderReceiptOpening(decisionId);
  return comments.some((comment) => isMuggleSignedBody(comment.body) && comment.body.startsWith(receiptOpening));
}

interface DocumentReadContext {
  pr: PrCoordinates;
  prKey: string;
  /** The PR's head, or null when no spec decision is open or it could not be read. */
  head: PrHead | null;
  /** The checkout on the PR's repo and head branch, or null when the slot names none. */
  workingTreePath: string | null;
  headFileByPath: Map<string, RepoFileRead>;
  /** The PR's comments, where `/muggle <id> <n>` replies to a spec decision are read; empty when none could be listed. */
  comments: GithubIssueComment[];
  eligibility: AnswerEligibility;
  warnings: string[];
}

// The worktree copy is marked before the record is written, as a receipt is posted first; a failed mark is reported
// but still records the answer, since the owner's tick is already on the branch. A file gone from the head holds no
// tick, yet a `/muggle <id> <n>` reply or the due default still settles its decision.
function settleDocumentDecision(
  decisionId: string,
  record: DecisionRecord,
  request: DecisionReadRequest,
  context: DocumentReadContext,
  deps: DecisionDeps,
): DecisionReadout {
  const unchanged = { decisionId: decisionId, record: record };
  const { head, workingTreePath } = context;
  const documentPath = record.documentPath;
  if (head === null) return unchanged;
  if (documentPath === null) {
    context.warnings.push(`decision ${decisionId} names no spec document; it stays open`);
    return unchanged;
  }
  const headFile =
    context.headFileByPath.get(documentPath) ?? readRepoFileAtRevision(context.pr.repo, documentPath, head.commitSha, deps.runGh);
  context.headFileByPath.set(documentPath, headFile);
  if (headFile.status === RepoFileReadStatus.Unreadable) {
    context.warnings.push(`could not read ${documentPath} at the head of ${context.prKey}; decision ${decisionId} stays open`);
    return unchanged;
  }
  if (headFile.fileText === null) {
    context.warnings.push(
      `${documentPath} is not on the head of ${context.prKey}; decision ${decisionId} is read from its replies and its default only`,
    );
  }
  const resolved = resolveDocumentDecisionRecord(
    record,
    decisionId,
    headFile.fileText === null ? null : readDocumentDecisionChoice(headFile.fileText, decisionId),
    context.comments,
    context.eligibility,
    deps.nowEpochSeconds(),
  );
  if (resolved.state === DecisionState.Open) return { decisionId: decisionId, record: resolved };
  const worktreeText = workingTreePath === null ? null : readWorkingTreeDocument(workingTreePath, documentPath);
  const markedText =
    worktreeText === null ? null : markDocumentDecisionAnswered(worktreeText, decisionId, resolved.choice, resolved.choiceText ?? "");
  const isMarked = workingTreePath !== null && markedText !== null && writeWorkingTreeDocument(workingTreePath, documentPath, markedText);
  if (!isMarked && headFile.fileText !== null) {
    context.warnings.push(
      `could not mark decision ${decisionId} settled in ${documentPath}: no working tree of ${context.pr.repo} on \`${head.branch}\` holds it`,
    );
  }
  writeDecisionRecord(request.slotPath, context.prKey, decisionId, resolved);
  return { decisionId: decisionId, record: resolved };
}

function documentReadContext(
  request: DecisionReadRequest,
  pr: PrCoordinates,
  head: PrHead | null,
  comments: GithubIssueComment[],
  eligibility: AnswerEligibility,
  warnings: string[],
): DocumentReadContext {
  const candidates = head === null ? [] : workingTreeCandidates(readDecisionSlotState(request.slotPath), request.workingDirectory);
  return {
    pr: pr,
    prKey: lastSeenPrKey(request.repo, request.prNumber),
    head: head,
    workingTreePath: head === null ? null : selectPrWorkingTree(candidates, pr, head.branch),
    headFileByPath: new Map<string, RepoFileRead>(),
    comments: comments,
    eligibility: eligibility,
    warnings: warnings,
  };
}

interface TicketReadContext {
  prKey: string;
  /** Every decision the PR records, which the open ticket decisions on an issue are counted from. */
  records: Record<string, DecisionRecord>;
  /** Each issue's comments as this read listed them, or why Linear could not, by Linear issue id. */
  commentsByIssueId: Map<string, LinearComment[] | LinearFailure>;
  /** The PR's comments, where `/muggle <id> <n>` replies to a ticket decision are read; empty when none could be listed. */
  prComments: GithubIssueComment[];
  eligibility: AnswerEligibility;
  warnings: string[];
}

// The issue is read by Linear's id, so a move to another team, which changes the identifier, loses no answer. The
// first answer on the issue wins; with none there, a `/muggle <id> <n>` PR reply or the due default settles it. The
// receipt goes in the decision's thread before the record is written, so a failed post leaves it open for the next read.
function settleTicketDecision(
  decisionId: string,
  record: DecisionRecord,
  request: DecisionReadRequest,
  context: TicketReadContext,
  deps: DecisionDeps,
): DecisionReadout {
  const unchanged = { decisionId: decisionId, record: record };
  const { ticketIssueId, ticketCommentId } = record;
  const issueName = record.ticketIdentifier ?? ticketIssueId;
  if (ticketIssueId === null || ticketCommentId === null) {
    context.warnings.push(`decision ${decisionId} names no Linear comment; it stays open`);
    return unchanged;
  }
  const runLinear = deps.runLinear;
  if (runLinear === null) {
    context.warnings.push(`could not read decision ${decisionId} on ${issueName}: ${LINEAR_KEY_MISSING_REASON}; it stays open`);
    return unchanged;
  }
  const listed = context.commentsByIssueId.get(ticketIssueId) ?? listLinearComments(ticketIssueId, runLinear);
  context.commentsByIssueId.set(ticketIssueId, listed);
  if ("failure" in listed) {
    context.warnings.push(`${listed.failure}; decision ${decisionId} on ${issueName} stays open`);
    return unchanged;
  }
  const resolution = resolveTicketDecisionRecord(
    record,
    decisionId,
    listed,
    ticketDecisionsOnIssue(listed, context.records, ticketIssueId),
  );
  if (resolution.isDecisionCommentUnlisted) {
    context.warnings.push(
      `decision ${decisionId}'s comment is not among the first ${LINEAR_COMMENTS_PAGE_SIZE} comments on ${issueName}, so only ` +
        `replies in its thread are read`,
    );
  }
  const nowEpochSeconds = deps.nowEpochSeconds();
  const answer =
    resolution.answer === null
      ? newestReplyAnswer(record, decisionId, context.prComments, context.eligibility)
      : ticketDecisionAnswer(resolution.answer, listed, nowEpochSeconds);
  const resolved = settleDecisionRecord(record, answer, nowEpochSeconds);
  if (resolved.state === DecisionState.Open) {
    if (resolution.isAmbiguous) {
      context.warnings.push(
        `a \`/muggle\` reply on ${issueName} outside decision ${decisionId}'s thread could answer it or another open one, ` +
          `so it answers none: reply in the decision's thread`,
      );
    }
    return { decisionId: decisionId, record: resolved };
  }
  const receiptBody = signTicketBody(renderDecisionReceipt(decisionId, resolved));
  const receiptPost = hasTicketReceipt(listed, ticketCommentId, decisionId)
    ? null
    : postLinearComment(ticketIssueId, receiptBody, ticketCommentId, runLinear);
  if (receiptPost !== null && "failure" in receiptPost) {
    context.warnings.push(
      `could not post the receipt for decision ${decisionId} on ${issueName}: ${receiptPost.failure}; it stays open until the next read`,
    );
    return unchanged;
  }
  writeDecisionRecord(request.slotPath, context.prKey, decisionId, resolved);
  return { decisionId: decisionId, record: resolved };
}

/**
 * Reads the answers to a slot's decisions and records each one answered or defaulted. A PR-comment decision is read
 * from the PR's comments, and from the review threads carrying its copy, and gets a receipt, posted before its record is written so a failed post leaves it open for
 * the next read. A spec-document decision is read from its block at the PR's head commit, and marked settled in the
 * working tree's copy, which the agent commits. A ticket decision is read from its Linear issue's comments and gets a
 * receipt in its thread. A decision this read cannot settle, or a top-level reply on an issue that cannot say which
 * decision it answers, is a warning, never a failure, so the ones it did settle are still dispatched; the read fails
 * only for an unknown id or a PR none of whose answers could be read.
 */
export function readDecisions(request: DecisionReadRequest, deps: DecisionDeps): DecisionReadOutcome {
  const pr: PrCoordinates = { repo: request.repo, prNumber: request.prNumber };
  const prKey = lastSeenPrKey(request.repo, request.prNumber);
  const records = readDecisionRecords(request.slotPath, prKey);
  const decisionIds = request.decisionId === null ? Object.keys(records).sort() : [request.decisionId];
  const warnings: string[] = [];
  const failures: string[] = [];
  const readouts: DecisionReadout[] = [];
  const isAnyOpenOn = (channel: DecisionChannel): boolean =>
    decisionIds.some((decisionId) => records[decisionId]?.state === DecisionState.Open && records[decisionId].channel === channel);
  const isAnySpecOpen = isAnyOpenOn(DecisionChannel.SpecDocument);
  const isAnyTicketOpen = isAnyOpenOn(DecisionChannel.Ticket);
  const isAnyCommentRead = isAnyOpenOn(DecisionChannel.PullRequest) || isAnySpecOpen || isAnyTicketOpen;
  const comments = isAnyCommentRead ? listIssueComments(pr, deps.runGh) : [];
  const head = isAnySpecOpen ? readPrHead(pr, deps.runGh) : null;
  // A ticket decision's answers are on its issue, so the PR's comments failing leaves them readable.
  const isPrUnreadable = comments === null && !isAnyTicketOpen && (!isAnySpecOpen || head === null);
  const providerProblems = isPrUnreadable ? failures : warnings;
  if (comments === null) providerProblems.push(`could not read the comments of ${prKey}`);
  if (isAnySpecOpen && head === null) providerProblems.push(`could not read the head branch of ${prKey}; its spec decisions stay open`);
  const eligibility = { prAuthorLogin: isAnyCommentRead && comments !== null ? readPrAuthorLogin(pr, deps.runGh) : null };
  const threadedDecisionIds = decisionIds.filter((decisionId) => {
    const record = records[decisionId];
    return record?.state === DecisionState.Open && record.channel === DecisionChannel.PullRequest && record.threadCommentIds.length > 0;
  });
  const reviewComments: GithubReviewComment[] | null =
    threadedDecisionIds.length > 0 && comments !== null ? listReviewComments(pr, deps.runGh) : [];
  if (reviewComments === null) {
    for (const decisionId of threadedDecisionIds) {
      warnings.push(`could not read the review comments of ${prKey}; decision ${decisionId} is read from the conversation only`);
    }
  }
  const documentContext = documentReadContext(request, pr, head, comments ?? [], eligibility, warnings);
  const ticketContext: TicketReadContext = {
    prKey: prKey,
    records: records,
    commentsByIssueId: new Map<string, LinearComment[] | LinearFailure>(),
    prComments: comments ?? [],
    eligibility: eligibility,
    warnings: warnings,
  };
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
    if (record.channel === DecisionChannel.Ticket) {
      readouts.push(settleTicketDecision(decisionId, record, request, ticketContext, deps));
      continue;
    }
    if (comments === null) {
      readouts.push({ decisionId: decisionId, record: record });
      continue;
    }
    const resolved = resolveDecisionRecord(record, decisionId, comments, eligibility, deps.nowEpochSeconds(), reviewComments ?? []);
    if (resolved.state === DecisionState.Open) {
      readouts.push({ decisionId: decisionId, record: resolved });
      continue;
    }
    const isReceiptPosted =
      hasPostedReceipt(comments, decisionId) ||
      postIssueComment(pr, signLoopBody(renderDecisionReceipt(decisionId, resolved)), deps.runGh) !== null;
    if (!isReceiptPosted) {
      warnings.push(`could not post the receipt for decision ${decisionId}; it stays open until the next read`);
      readouts.push({ decisionId: decisionId, record: record });
      continue;
    }
    writeDecisionRecord(request.slotPath, prKey, decisionId, resolved);
    readouts.push({ decisionId: decisionId, record: resolved });
  }
  return { readouts: readouts, warnings: warnings, failures: failures };
}

/**
 * `muggle decision post`'s first output line, with ` fallback-from=<channel>` when a fallback applied:
 * `DECISION-POSTED id=<id> channel=pr comment=<n> url=<url>`, `DECISION-POSTED id=<id> channel=spec doc=<path>
 * push=required`, `DECISION-POSTED id=<id> channel=ticket issue=<identifier> url=<comment url>`, or
 * `DECISION-CHAT id=<id>`, which the question to ask follows on the lines under it.
 */
export function formatDecisionPostedLine(outcome: DecisionPostOutcome): string {
  const fallbackSuffix = outcome.fallbackFrom === null ? "" : ` fallback-from=${outcome.fallbackFrom}`;
  if (outcome.channel === DecisionChannel.Chat) return `DECISION-CHAT id=${outcome.decisionId}${fallbackSuffix}`;
  if (outcome.postedOnTicket !== null) {
    const { issueIdentifier, url } = outcome.postedOnTicket;
    return `DECISION-POSTED id=${outcome.decisionId} channel=${outcome.channel} issue=${issueIdentifier} url=${url}${fallbackSuffix}`;
  }
  if (outcome.channel === DecisionChannel.SpecDocument || outcome.posted === null) {
    return `DECISION-POSTED id=${outcome.decisionId} channel=${outcome.channel} doc=${outcome.documentPath ?? ""} push=required${fallbackSuffix}`;
  }
  const { commentId, url } = outcome.posted;
  return `DECISION-POSTED id=${outcome.decisionId} channel=${outcome.channel} comment=${commentId} url=${url}${fallbackSuffix}`;
}

/**
 * The closing-report line for a decision asked on the pull request because the ticket could not take it, or null
 * when no ticket fallback applied. Output shape:
 * `**Decision fallback:** <id> — asked on the PR instead of the ticket because LINEAR_API_KEY is not set where this agent runs`.
 */
export function formatDecisionFallbackReportLine(outcome: DecisionPostOutcome): string | null {
  if (outcome.fallbackFrom !== DecisionChannel.Ticket || outcome.channel !== DecisionChannel.PullRequest) return null;
  const reasonClause = outcome.fallbackReason === null ? "" : ` because ${outcome.fallbackReason}`;
  return `${DECISION_FALLBACK_REPORT_LABEL} ${outcome.decisionId} — asked on the PR instead of the ticket${reasonClause}`;
}

/**
 * `muggle decision read`'s line for one decision:
 * `DECISION id=<id> state=<state> choice=<n|other|none> blocks=<directive> channel=<chat|pr|spec|ticket>`.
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
