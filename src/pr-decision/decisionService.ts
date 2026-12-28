import { basename } from "path";
import { DEFAULT_PREFERENCES, PREFERENCE_ALLOWED_VALUES } from "../../packages/mcps/src/shared/preferences-constants.js";
import { PreferenceKey, PreferenceValue } from "../../packages/mcps/src/shared/preferences-types.js";
import { readPrAuthorLogin } from "../pr-walkthrough/gh.js";
import type { PrCoordinates } from "../pr-walkthrough/types.js";
import { WATERMARK_SAFE_DECISION_ID } from "../pr-watch/constants.js";
import {
  FALLBACK_REASON_JOINER,
  NO_CHOICE_LABEL,
  NO_DECISION_COMMENT_ID,
  OTHER_CHOICE_LABEL,
  REPO_SLUG_PATTERN,
} from "./constants.js";
import { isChatReachable } from "./chatReachability.js";
import { resolveDecisionRecord, resolveDocumentDecisionRecord } from "./decisionAnswer.js";
import { resolveDecisionChannel } from "./decisionChannel.js";
import { parseDecisionComment, parseDecisionMarker, renderDecisionComment } from "./decisionComment.js";
import {
  markDocumentDecisionAnswered,
  readDocumentDecisionChoice,
  renderDocumentDecisionBlock,
  upsertDocumentDecision,
} from "./decisionDocument.js";
import { isRepoRelativePath, readWorkingTreeDocument, writeWorkingTreeDocument } from "./decisionDocumentStore.js";
import {
  createHeadFileReader,
  issueCommentUrl,
  listIssueComments,
  postIssueComment,
  readPrHeadRef,
  readRepoFileAtRef,
} from "./decisionGithub.js";
import { readDecisionSlotState } from "./decisionSlotState.js";
import { lastSeenPrKey, readDecisionRecords, writeDecisionRecord } from "./decisionStore.js";
import { isMuggleSignedBody, signLoopBody } from "./postSignature.js";
import {
  DecisionChannel,
  DecisionState,
  type DecisionDeps,
  type DecisionPostOutcome,
  type DecisionPostRequest,
  type DecisionReadOutcome,
  type DecisionReadRequest,
  type DecisionReadout,
  type DecisionRecord,
  type DecisionSlotState,
  type GithubIssueComment,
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
  if (request.channelOverride === DecisionChannel.Chat) {
    return { resolved: { channel: DecisionChannel.Chat, documentPath: null, fallbackFrom: null, fallbackReason: null }, headRef: null };
  }
  if (request.channelOverride === DecisionChannel.PullRequest) {
    const isFallback = request.fallbackReason !== null && existing !== undefined;
    return {
      resolved: {
        channel: DecisionChannel.PullRequest,
        documentPath: null,
        fallbackFrom: isFallback ? existing.channel : null,
        fallbackReason: isFallback ? request.fallbackReason : null,
      },
      headRef: null,
    };
  }
  const isSpecPinned = request.channelOverride === DecisionChannel.SpecDocument;
  const preferredChannel = isSpecPinned ? PreferenceValue.Document : readChannelPreference(deps, PreferenceKey.DecisionChannel);
  const preferredDocument = isSpecPinned ? PreferenceValue.Spec : readChannelPreference(deps, PreferenceKey.DecisionDocument);
  const isChatOpen = isChatReachable(deps.environment, deps.readPreference(PreferenceKey.ChatQuestions));
  const specDocumentPath = slotState.specDocumentPath;
  const isSpecLookupNeeded =
    specDocumentPath !== null &&
    isRepoRelativePath(specDocumentPath) &&
    preferredDocument !== PreferenceValue.Pr &&
    !(preferredChannel === PreferenceValue.Chat && isChatOpen);
  const headRef = isSpecLookupNeeded ? readPrHeadRef(pr, deps.runGh) : null;
  const isSpecDocumentAtHead =
    specDocumentPath !== null && headRef !== null && readRepoFileAtRef(pr.repo, specDocumentPath, headRef, deps.runGh) !== null;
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
  const workingTreePath = slotState.workingTreePath ?? request.workingDirectory;
  const fileText = readWorkingTreeDocument(workingTreePath, documentPath);
  if (fileText === null || headRef === null) {
    const absentReason = `the spec document \`${documentPath}\` is not in the working tree \`${workingTreePath}\``;
    const reasons = [resolved.fallbackReason, absentReason].filter((reason): reason is string => reason !== null);
    return postToPullRequest(
      request,
      {
        channel: DecisionChannel.PullRequest,
        documentPath: null,
        fallbackFrom: resolved.fallbackFrom ?? DecisionChannel.SpecDocument,
        fallbackReason: reasons.join(FALLBACK_REASON_JOINER),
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

/**
 * Asks a decision where the owner's `decisionChannel` and `decisionDocument` preferences send it, or where
 * `--channel` names: in chat (no record), as a comment on the PR, or as a block in the working tree's spec document
 * (which the caller must push). Every post but chat records the decision open in the slot's `last_seen.json`.
 *
 * Idempotent per decision id: an id the slot already records, or whose comment is already on the PR, is returned as
 * it stands whatever the current preferences. The one re-post is `--channel pr` with `--fallback-reason` for an open
 * spec decision whose push failed; it replaces the record.
 * @throws {DecisionRequestError} When the request is malformed or the PR or document cannot be read or written.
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
  prKey: string;
  workingTreePath: string;
  readHeadFile: (filePath: string) => string | null;
  failures: string[];
}

// The worktree copy is marked before the record is written, as a receipt is posted first; a failed mark is reported
// but still records the answer, since the owner's tick is already on the branch.
function settleDocumentDecision(
  request: DecisionReadRequest,
  decisionId: string,
  record: DecisionRecord,
  context: DocumentReadContext,
  deps: DecisionDeps,
): DecisionReadout {
  const documentPath = record.documentPath;
  const headText = documentPath === null ? null : context.readHeadFile(documentPath);
  if (documentPath === null || headText === null) {
    context.failures.push(`could not read ${documentPath ?? "the spec document"} at the head of ${context.prKey}`);
    return { decisionId: decisionId, record: record };
  }
  const resolved = resolveDocumentDecisionRecord(record, readDocumentDecisionChoice(headText, decisionId), deps.nowEpochSeconds());
  if (resolved.state === DecisionState.Open) return { decisionId: decisionId, record: resolved };
  const worktreeText = readWorkingTreeDocument(context.workingTreePath, documentPath);
  const markedText =
    worktreeText === null ? null : markDocumentDecisionAnswered(worktreeText, decisionId, resolved.choice, resolved.choiceText ?? "");
  if (markedText === null || !writeWorkingTreeDocument(context.workingTreePath, documentPath, markedText)) {
    context.failures.push(`could not mark decision ${decisionId} settled in ${documentPath} under ${context.workingTreePath}`);
  }
  writeDecisionRecord(request.slotPath, context.prKey, decisionId, resolved);
  return { decisionId: decisionId, record: resolved };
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
  const isAnyCommentOpen = isAnyOpenOn(DecisionChannel.PullRequest);
  const comments = isAnyCommentOpen ? listIssueComments(pr, deps.runGh) : [];
  if (comments === null) failures.push(`could not read the comments of ${prKey}`);
  const eligibility = { prAuthorLogin: isAnyCommentOpen && comments !== null ? readPrAuthorLogin(pr, deps.runGh) : null };
  const documentContext: DocumentReadContext = {
    prKey: prKey,
    workingTreePath: isAnyOpenOn(DecisionChannel.SpecDocument)
      ? (readDecisionSlotState(request.slotPath).workingTreePath ?? request.workingDirectory)
      : request.workingDirectory,
    readHeadFile: createHeadFileReader(pr, deps.runGh),
    failures: failures,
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
      readouts.push(settleDocumentDecision(request, decisionId, record, documentContext, deps));
      continue;
    }
    if (comments === null) {
      readouts.push({ decisionId: decisionId, record: record });
      continue;
    }
    const resolved = resolveDecisionRecord(record, comments, eligibility, deps.nowEpochSeconds());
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
