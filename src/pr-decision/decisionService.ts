import { basename } from "path";
import { readPrAuthorLogin } from "../pr-walkthrough/gh.js";
import type { PrCoordinates } from "../pr-walkthrough/types.js";
import { WATERMARK_SAFE_DECISION_ID } from "../pr-watch/constants.js";
import { NO_CHOICE_LABEL, OTHER_CHOICE_LABEL, REPO_SLUG_PATTERN } from "./constants.js";
import { resolveDecisionRecord } from "./decisionAnswer.js";
import { parseDecisionComment, parseDecisionMarker, renderDecisionComment } from "./decisionComment.js";
import { issueCommentUrl, listIssueComments, postIssueComment } from "./decisionGithub.js";
import { lastSeenPrKey, readDecisionRecords, writeDecisionRecord } from "./decisionStore.js";
import { isMuggleSignedBody, signLoopBody } from "./postSignature.js";
import {
  DecisionState,
  type DecisionDeps,
  type DecisionPostRequest,
  type DecisionReadOutcome,
  type DecisionReadRequest,
  type DecisionReadout,
  type DecisionRecord,
  type GithubIssueComment,
  type PostedDecisionComment,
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

/**
 * Posts a decision comment and records it open in the slot's `last_seen.json`.
 *
 * Idempotent per decision id: an id the slot already records, or whose comment is already on the PR (a post whose
 * record never landed), is returned as it stands rather than posted again.
 * @throws {DecisionRequestError} When the request is malformed or the PR cannot be read or posted to.
 */
export function postDecision(
  request: DecisionPostRequest,
  deps: DecisionDeps,
): { posted: PostedDecisionComment; isExisting: boolean } {
  validatePostRequest(request);
  const pr: PrCoordinates = { repo: request.repo, prNumber: request.prNumber };
  const prKey = lastSeenPrKey(request.repo, request.prNumber);
  const existing = readDecisionRecords(request.slotPath, prKey)[request.decisionId];
  if (existing) {
    return { posted: { commentId: existing.commentId, url: issueCommentUrl(pr, existing.commentId) }, isExisting: true };
  }
  const comments = listIssueComments(pr, deps.runGh);
  if (comments === null) throw new DecisionRequestError(`could not read the comments of ${prKey}`);
  const slotSlug = basename(request.slotPath);
  const alreadyPosted = findPostedDecisionComment(comments, request.decisionId, slotSlug);
  const postedSpec = alreadyPosted ? parseDecisionComment(alreadyPosted.body) : null;
  if (alreadyPosted && postedSpec) {
    writeDecisionRecord(
      request.slotPath,
      prKey,
      request.decisionId,
      openRecord({ ...postedSpec, commentId: alreadyPosted.id, blocks: request.blocks }),
    );
    return {
      posted: { commentId: alreadyPosted.id, url: alreadyPosted.html_url ?? issueCommentUrl(pr, alreadyPosted.id) },
      isExisting: true,
    };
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
  };
  const posted = postIssueComment(pr, renderDecisionComment(spec), deps.runGh);
  if (!posted) throw new DecisionRequestError(`could not post the decision comment on ${prKey}`);
  writeDecisionRecord(
    request.slotPath,
    prKey,
    request.decisionId,
    openRecord({ ...spec, commentId: posted.commentId, blocks: request.blocks }),
  );
  return { posted: posted, isExisting: false };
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

/**
 * Reads the answers to a slot's decisions from the PR, records each one answered or defaulted, and posts its receipt.
 * A receipt is posted before its record is written, so a failed post leaves the decision open for the next read.
 */
export function readDecisions(request: DecisionReadRequest, deps: DecisionDeps): DecisionReadOutcome {
  const pr: PrCoordinates = { repo: request.repo, prNumber: request.prNumber };
  const prKey = lastSeenPrKey(request.repo, request.prNumber);
  const records = readDecisionRecords(request.slotPath, prKey);
  const decisionIds = request.decisionId === null ? Object.keys(records).sort() : [request.decisionId];
  const failures: string[] = [];
  const readouts: DecisionReadout[] = [];
  const isAnyOpen = decisionIds.some((decisionId) => records[decisionId]?.state === DecisionState.Open);
  const comments = isAnyOpen ? listIssueComments(pr, deps.runGh) : [];
  if (comments === null) failures.push(`could not read the comments of ${prKey}`);
  const eligibility = { prAuthorLogin: isAnyOpen && comments !== null ? readPrAuthorLogin(pr, deps.runGh) : null };
  for (const decisionId of decisionIds) {
    const record = records[decisionId];
    if (!record) {
      failures.push(`no decision ${decisionId} recorded for ${prKey}`);
      continue;
    }
    if (record.state !== DecisionState.Open || comments === null) {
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

/** `muggle decision post`'s output line: `DECISION-POSTED id=<id> comment=<commentId> url=<url>`. */
export function formatDecisionPostedLine(decisionId: string, posted: PostedDecisionComment): string {
  return `DECISION-POSTED id=${decisionId} comment=${posted.commentId} url=${posted.url}`;
}

/** `muggle decision read`'s line for one decision: `DECISION id=<id> state=<state> choice=<n|other|none> blocks=<directive>`. */
export function formatDecisionReadLine(readout: DecisionReadout): string {
  const { record } = readout;
  const choiceLabel =
    record.state === DecisionState.Open
      ? NO_CHOICE_LABEL
      : record.choice === null
        ? OTHER_CHOICE_LABEL
        : String(record.choice);
  return `DECISION id=${readout.decisionId} state=${record.state} choice=${choiceLabel} blocks=${record.blocks}`;
}
