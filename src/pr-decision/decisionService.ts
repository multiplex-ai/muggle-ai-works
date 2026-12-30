import { basename } from "path";
import { PreferenceKey, PreferenceValue } from "../../packages/mcps/src/shared/preferences-types.js";
import { readPrAuthorLogin } from "../pr-walkthrough/gh.js";
import type { PrCoordinates } from "../pr-walkthrough/types.js";
import {
  NO_AUTOMATIC_DEFAULT_TEXT,
  NO_CHOICE_LABEL,
  NO_DECISION_COMMENT_ID,
  OTHER_CHOICE_LABEL,
  REPLY_ADDRESSABLE_DECISION_ID,
  REPO_SLUG_PATTERN,
  SLACK_NEEDS_DEFAULT_REASON,
} from "./constants.js";
import { isChatReachable } from "./chatReachability.js";
import { adoptSlackAnswer, resolveDecisionRecord, resolveDocumentDecisionRecord, resolveImDecisionRecord } from "./decisionAnswer.js";
import { fallBackFromIm, joinFallbackReasons, resolveDecisionChannel } from "./decisionChannel.js";
import { parseDecisionComment, parseDecisionMarker, renderDecisionComment } from "./decisionComment.js";
import {
  markDocumentDecisionAnswered,
  readDocumentDecisionChoice,
  removeDocumentDecision,
  renderDocumentDecisionBlock,
  upsertDocumentDecision,
} from "./decisionDocument.js";
import { isRepoRelativePath, readWorkingTreeDocument, writeWorkingTreeDocument } from "./decisionDocumentStore.js";
import { issueCommentUrl, listIssueComments, postIssueComment, readPrHead, readRepoFileAtRevision } from "./decisionGithub.js";
import { formatDefaultDeadline, renderChatDecisionLines } from "./decisionLines.js";
import { resolveChannelPreference } from "./decisionPreferences.js";
import { readDecisionSlotState } from "./decisionSlotState.js";
import { selectPrWorkingTree } from "./decisionWorkingTree.js";
import { lastSeenPrKey, readDecisionRecords, writeDecisionRecord } from "./decisionStore.js";
import { isMuggleSignedBody, signLoopBody } from "./postSignature.js";
import {
  DecisionChannel,
  DecisionState,
  RepoFileReadStatus,
  SlackDecisionReadStatus,
  SlackDecisionSettleStatus,
  SlackDecisionState,
  type AnswerEligibility,
  type DecisionChannelInput,
  type DecisionDeps,
  type DecisionPostOutcome,
  type DecisionPostRequest,
  type DecisionReadOutcome,
  type DecisionReadRequest,
  type DecisionReadout,
  type DecisionRecord,
  type DecisionSlotState,
  type GithubIssueComment,
  type PrHead,
  type RepoFileRead,
  type ResolvedDecisionChannel,
  type SlackDecisionPostResult,
  type SlackDecisionSettledBy,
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
    slackDecisionId: fields.slackDecisionId,
    projectId: fields.projectId,
    permalink: fields.permalink,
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
  return {
    decisionId: decisionId,
    channel: record.channel,
    posted: isOnPullRequest ? { commentId: record.commentId, url: issueCommentUrl(pr, record.commentId) } : null,
    documentPath: record.documentPath,
    fallbackFrom: record.fallbackFrom,
    isExisting: true,
    warnings: [],
    chatQuestionLines: [],
    slackPermalink: record.channel === DecisionChannel.Im ? (record.permalink ?? "") : null,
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
}

interface ChannelPreferences {
  preferredChannel: PreferenceValue;
  preferredDocument: PreferenceValue;
  isChatOpen: boolean;
}

interface SpecAtHead {
  /** The PR's head, read only when the spec document had to be looked up. */
  head: PrHead | null;
  isSpecDocumentAtHead: boolean;
}

// A pinned chat or im still goes through its own checks, so an unattended run or an unresolved project falls back to
// the document, noted.
function pinnedChannelPreference(channelOverride: DecisionChannel | null): PreferenceValue | null {
  if (channelOverride === DecisionChannel.Chat) return PreferenceValue.Chat;
  if (channelOverride === DecisionChannel.Im) return PreferenceValue.Im;
  return null;
}

function readChannelPreferences(request: DecisionPostRequest, deps: DecisionDeps): ChannelPreferences {
  const isSpecPinned = request.channelOverride === DecisionChannel.SpecDocument;
  return {
    preferredChannel: isSpecPinned
      ? PreferenceValue.Document
      : (pinnedChannelPreference(request.channelOverride) ?? resolveChannelPreference(deps.readPreference, PreferenceKey.DecisionChannel)),
    preferredDocument: isSpecPinned
      ? PreferenceValue.Spec
      : resolveChannelPreference(deps.readPreference, PreferenceKey.DecisionDocument),
    isChatOpen: isChatReachable(deps.environment, deps.readPreference(PreferenceKey.ChatQuestions)),
  };
}

function lookUpSpecAtHead(
  slotState: DecisionSlotState,
  preferences: ChannelPreferences,
  isDocumentPossible: boolean,
  pr: PrCoordinates,
  deps: DecisionDeps,
): SpecAtHead {
  const specDocumentPath = slotState.specDocumentPath;
  const isSpecLookupNeeded =
    isDocumentPossible &&
    specDocumentPath !== null &&
    isRepoRelativePath(specDocumentPath) &&
    preferences.preferredDocument !== PreferenceValue.Pr;
  const head = isSpecLookupNeeded ? readHeadOrRefuse(pr, deps) : null;
  const headFile =
    head === null || specDocumentPath === null ? null : readRepoFileAtRevision(pr.repo, specDocumentPath, head.commitSha, deps.runGh);
  // Only a file the provider says is missing reads as "not at head"; an unreadable provider must not move the
  // decision to the PR for good.
  if (headFile?.status === RepoFileReadStatus.Unreadable) {
    throw new DecisionRequestError(`could not read ${specDocumentPath} at the head of ${lastSeenPrKey(pr.repo, pr.prNumber)}; nothing was posted`);
  }
  return { head: head, isSpecDocumentAtHead: headFile?.status === RepoFileReadStatus.Found };
}

function channelInput(preferences: ChannelPreferences, slotState: DecisionSlotState, specAtHead: SpecAtHead): DecisionChannelInput {
  return {
    preferredChannel: preferences.preferredChannel,
    preferredDocument: preferences.preferredDocument,
    specDocumentPath: slotState.specDocumentPath,
    isSpecDocumentAtHead: specAtHead.isSpecDocumentAtHead,
    isChatReachable: preferences.isChatOpen,
    projectId: slotState.projectId,
  };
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
    };
  }
  const preferences = readChannelPreferences(request, deps);
  const isAskedOutsideDocument =
    (preferences.preferredChannel === PreferenceValue.Chat && preferences.isChatOpen) ||
    (preferences.preferredChannel === PreferenceValue.Im && slotState.projectId !== null);
  const specAtHead = lookUpSpecAtHead(slotState, preferences, !isAskedOutsideDocument, pr, deps);
  const resolved = resolveDecisionChannel(channelInput(preferences, slotState, specAtHead));
  if (request.channelOverride === DecisionChannel.SpecDocument && resolved.channel !== DecisionChannel.SpecDocument) {
    throw new DecisionRequestError(`--channel spec cannot be used: ${resolved.fallbackReason ?? "no spec document"}`);
  }
  return { resolved: resolved, head: specAtHead.head };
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
    warnings: [],
    chatQuestionLines: [],
    slackPermalink: null,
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
    documentPath: documentPath,
    fallbackFrom: resolved.fallbackFrom,
    isExisting: false,
    warnings: [],
    chatQuestionLines: [],
    slackPermalink: null,
  };
}

function postToDocumentChannel(
  request: DecisionPostRequest,
  target: PostTarget,
  slotState: DecisionSlotState,
  pr: PrCoordinates,
  deps: DecisionDeps,
): DecisionPostOutcome {
  return target.resolved.channel === DecisionChannel.SpecDocument
    ? postToDocument(request, target, slotState, pr, deps)
    : postToPullRequest(request, target.resolved, pr, deps);
}

// The spec document is looked up only once Slack has refused the decision, so a post that lands never reads the PR.
async function postToSlack(
  request: DecisionPostRequest,
  slotState: DecisionSlotState,
  pr: PrCoordinates,
  deps: DecisionDeps,
): Promise<DecisionPostOutcome> {
  const projectId = slotState.projectId ?? "";
  const defaultAfterEpochSeconds =
    request.defaultAfterSeconds === null ? null : deps.nowEpochSeconds() + request.defaultAfterSeconds;
  const slackPost: SlackDecisionPostResult =
    request.defaultOption === null
      ? { posted: false, reason: SLACK_NEEDS_DEFAULT_REASON }
      : await deps.postSlackDecision({
          projectId: projectId,
          decisionId: request.decisionId,
          slot: basename(request.slotPath),
          question: request.question,
          options: request.options,
          defaultIndex: request.defaultOption - 1,
          blocks: request.blocks,
          defaultAppliesAt: defaultAfterEpochSeconds === null ? NO_AUTOMATIC_DEFAULT_TEXT : formatDefaultDeadline(defaultAfterEpochSeconds),
        });
  if (!slackPost.posted) {
    const preferences = readChannelPreferences(request, deps);
    const specAtHead = lookUpSpecAtHead(slotState, preferences, true, pr, deps);
    const resolved = fallBackFromIm(channelInput(preferences, slotState, specAtHead), slackPost.reason);
    return postToDocumentChannel(request, { resolved: resolved, head: specAtHead.head }, slotState, pr, deps);
  }
  const record = openRecord({
    question: request.question,
    options: request.options,
    defaultOption: request.defaultOption,
    defaultAfterEpochSeconds: defaultAfterEpochSeconds,
    commentId: NO_DECISION_COMMENT_ID,
    blocks: request.blocks,
    channel: DecisionChannel.Im,
    documentPath: null,
    fallbackFrom: null,
    fallbackReason: null,
    slackDecisionId: slackPost.slackDecisionId,
    projectId: projectId,
    permalink: slackPost.permalink,
  });
  writeDecisionRecord(request.slotPath, lastSeenPrKey(request.repo, request.prNumber), request.decisionId, record);
  return {
    decisionId: request.decisionId,
    channel: DecisionChannel.Im,
    posted: null,
    documentPath: null,
    fallbackFrom: null,
    isExisting: false,
    warnings: [],
    chatQuestionLines: [],
    slackPermalink: slackPost.permalink,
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
 * `--channel` names (a named chat or im still falls back when it cannot be used): in chat (no record), in the Slack
 * channel of the change's Muggle Test project, as a comment on the PR, or as a block in the spec document of the
 * working tree on the PR's repo and head branch (which the caller must push). Every post but chat records the
 * decision open in the slot's `last_seen.json`.
 *
 * Idempotent per decision id: an id the slot already records, or whose comment is already on the PR, is returned as
 * it stands whatever the current preferences. The one re-post is `--channel pr` with `--fallback-reason` for an open
 * spec decision whose push failed; it removes the spec block from the working tree, or warns where it is left when
 * no checkout holds it, and replaces the record.
 * @throws {DecisionRequestError} When the request is malformed, or the PR, its head branch, the spec document at the
 *   head, or the working-tree copy cannot be read or written.
 */
export async function postDecision(request: DecisionPostRequest, deps: DecisionDeps): Promise<DecisionPostOutcome> {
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
      documentPath: null,
      fallbackFrom: null,
      isExisting: false,
      warnings: [],
      chatQuestionLines: renderChatDecisionLines({
        question: request.question,
        options: request.options,
        defaultOption: request.defaultOption,
        blocks: request.blocks,
      }),
      slackPermalink: null,
    };
  }
  const outcome =
    target.resolved.channel === DecisionChannel.Im
      ? await postToSlack(request, slotState, pr, deps)
      : postToDocumentChannel(request, target, slotState, pr, deps);
  return removalWarning === null ? outcome : { ...outcome, warnings: [removalWarning, ...outcome.warnings] };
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

interface ImReadContext {
  prKey: string;
  /** The PR's comments, where `/muggle <id> <n>` replies to a Slack decision are read. */
  comments: GithubIssueComment[];
  eligibility: AnswerEligibility;
  warnings: string[];
}

// Tells Slack the answer a decision took outside it, so its message stops offering buttons. Slack answering first wins
// the decision, since its message already shows that answer; a settle that fails is a warning and the decision
// settles anyway. Null when Slack answered first with an answer this read cannot map, so the next read takes it.
async function settleOutsideSlack(
  decisionId: string,
  settled: DecisionRecord,
  settledBy: SlackDecisionSettledBy,
  slackDecision: { projectId: string; slackDecisionId: string },
  context: ImReadContext,
  deps: DecisionDeps,
): Promise<DecisionRecord | null> {
  const settleResult = await deps.settleSlackDecision(slackDecision.projectId, slackDecision.slackDecisionId, {
    choiceIndex: settled.choice === null ? null : settled.choice - 1,
    otherText: settled.choice === null ? settled.choiceText : null,
    settledBy: settledBy,
  });
  if (settleResult.status === SlackDecisionSettleStatus.Settled) return settled;
  if (settleResult.status === SlackDecisionSettleStatus.Failed) {
    context.warnings.push(
      `decision ${decisionId} is settled, but its Slack message could not be marked answered: ${settleResult.reason ?? "no reason given"}`,
    );
    return settled;
  }
  const adopted = settleResult.answer === null ? null : adoptSlackAnswer(settled, settleResult.answer);
  if (adopted === null) {
    context.warnings.push(`decision ${decisionId} was answered in Slack first, but its answer could not be read; it stays open`);
  }
  return adopted;
}

// A decision prompt-service cannot answer for stays open, its default included: an answer given in Slack may be there
// unseen. A decision prompt-service does not hold is never taken as answered or dropped either, since a prompt-service
// without the decisions route answers the same 404.
async function settleImDecision(
  decisionId: string,
  record: DecisionRecord,
  request: DecisionReadRequest,
  context: ImReadContext,
  deps: DecisionDeps,
): Promise<DecisionReadout> {
  const unchanged = { decisionId: decisionId, record: record };
  const { projectId, slackDecisionId } = record;
  if (!projectId || !slackDecisionId) {
    context.warnings.push(`decision ${decisionId} names no Slack decision; it stays open`);
    return unchanged;
  }
  const slackRead = await deps.readSlackDecision(projectId, slackDecisionId);
  if (slackRead.status === SlackDecisionReadStatus.NotFound) {
    context.warnings.push(`prompt-service holds no Slack decision ${slackDecisionId} for ${decisionId}; it stays open`);
    return unchanged;
  }
  if (slackRead.status !== SlackDecisionReadStatus.Found || slackRead.decision === null) {
    context.warnings.push(`could not read the Slack decision of ${decisionId}: ${slackRead.reason ?? "no reason given"}; it stays open`);
    return unchanged;
  }
  const slackAnswer = slackRead.decision.state === SlackDecisionState.Answered ? slackRead.decision.answer : null;
  const resolution = resolveImDecisionRecord(record, decisionId, slackAnswer, context.comments, context.eligibility, deps.nowEpochSeconds());
  if (resolution.record.state === DecisionState.Open) return { decisionId: decisionId, record: resolution.record };
  const settled =
    resolution.settledOutsideSlackBy === null
      ? resolution.record
      : await settleOutsideSlack(
          decisionId,
          resolution.record,
          resolution.settledOutsideSlackBy,
          { projectId: projectId, slackDecisionId: slackDecisionId },
          context,
          deps,
        );
  if (settled === null) return unchanged;
  writeDecisionRecord(request.slotPath, context.prKey, decisionId, settled);
  return { decisionId: decisionId, record: settled };
}

/**
 * Reads the answers to a slot's decisions and records each one answered or defaulted. A PR-comment decision is read
 * from the PR's comments and gets a receipt, posted before its record is written so a failed post leaves it open for
 * the next read. A spec-document decision is read from its block at the PR's head commit, and marked settled in the
 * working tree's copy, which the agent commits. A decision this read cannot settle is a warning, never a failure, so
 * the ones it did settle are still dispatched; the read fails only for an unknown id or a PR none of whose answers
 * could be read. A decision asked in Slack is read from prompt-service and from the PR's replies naming it; one
 * prompt-service cannot answer for stays open, named in a warning.
 */
export async function readDecisions(request: DecisionReadRequest, deps: DecisionDeps): Promise<DecisionReadOutcome> {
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
  const isAnyCommentRead = isAnyOpenOn(DecisionChannel.PullRequest) || isAnySpecOpen || isAnyOpenOn(DecisionChannel.Im);
  const comments = isAnyCommentRead ? listIssueComments(pr, deps.runGh) : [];
  const head = isAnySpecOpen ? readPrHead(pr, deps.runGh) : null;
  const isPrUnreadable = comments === null && (!isAnySpecOpen || head === null);
  const providerProblems = isPrUnreadable ? failures : warnings;
  if (comments === null) providerProblems.push(`could not read the comments of ${prKey}`);
  if (isAnySpecOpen && head === null) providerProblems.push(`could not read the head branch of ${prKey}; its spec decisions stay open`);
  const eligibility = { prAuthorLogin: isAnyCommentRead && comments !== null ? readPrAuthorLogin(pr, deps.runGh) : null };
  const documentContext = documentReadContext(request, pr, head, comments ?? [], eligibility, warnings);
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
    if (record.channel === DecisionChannel.Im) {
      const imContext = { prKey: prKey, comments: comments, eligibility: eligibility, warnings: warnings };
      readouts.push(await settleImDecision(decisionId, record, request, imContext, deps));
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
 * push=required`, `DECISION-POSTED id=<id> channel=im url=<permalink>`, or `DECISION-CHAT id=<id>`, which the
 * question to ask follows on the lines under it.
 */
export function formatDecisionPostedLine(outcome: DecisionPostOutcome): string {
  const fallbackSuffix = outcome.fallbackFrom === null ? "" : ` fallback-from=${outcome.fallbackFrom}`;
  if (outcome.channel === DecisionChannel.Chat) return `DECISION-CHAT id=${outcome.decisionId}${fallbackSuffix}`;
  if (outcome.channel === DecisionChannel.Im) {
    return `DECISION-POSTED id=${outcome.decisionId} channel=${outcome.channel} url=${outcome.slackPermalink ?? ""}${fallbackSuffix}`;
  }
  if (outcome.channel === DecisionChannel.SpecDocument || outcome.posted === null) {
    return `DECISION-POSTED id=${outcome.decisionId} channel=${outcome.channel} doc=${outcome.documentPath ?? ""} push=required${fallbackSuffix}`;
  }
  const { commentId, url } = outcome.posted;
  return `DECISION-POSTED id=${outcome.decisionId} channel=${outcome.channel} comment=${commentId} url=${url}${fallbackSuffix}`;
}

/**
 * `muggle decision read`'s line for one decision:
 * `DECISION id=<id> state=<state> choice=<n|other|none> blocks=<directive> channel=<chat|im|pr|spec>`.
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
