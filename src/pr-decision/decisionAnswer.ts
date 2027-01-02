import {
  BOT_LOGIN_SUFFIX,
  BOT_USER_TYPE,
  DECISION_MARKER_PREFIX,
  REPLY_ID_OPTION_ANSWER,
  REPLY_ID_OTHER_ANSWER,
  REPLY_OPTION_ANSWER,
  REPLY_OTHER_ANSWER,
  WRITER_AUTHOR_ASSOCIATIONS,
} from "./constants.js";
import { withoutQuotedLines } from "../comment-body/commentBody.js";
import { readTickedOption } from "./decisionComment.js";
import { isMuggleSignedBody } from "./postSignature.js";
import {
  DecisionChannel,
  DecisionState,
  type AnswerEligibility,
  type DecisionAnswer,
  type DecisionRecord,
  type GithubIssueComment,
  type GithubReviewComment,
  type ReplyAnswer,
} from "./types.js";

function epochSecondsOf(isoTime: string | undefined): number | null {
  const epochMs = isoTime ? Date.parse(isoTime) : NaN;
  return Number.isNaN(epochMs) ? null : Math.floor(epochMs / 1000);
}

/**
 * Whether a comment may answer a decision: written by the PR's author or a repo writer, never by a bot, and never a
 * muggle post (signed, loop-marked, or itself a decision comment) — under a shared account the login alone cannot
 * tell the loop's posts from the owner's. Only text outside `>` quote lines counts, so a quote-reply to the decision
 * comment stays the human's.
 */
export function isEligibleAnswerComment(comment: GithubIssueComment, eligibility: AnswerEligibility): boolean {
  const login = comment.user?.login ?? "";
  if (comment.user?.type === BOT_USER_TYPE || login.endsWith(BOT_LOGIN_SUFFIX)) return false;
  const authoredText = withoutQuotedLines(comment.body);
  if (isMuggleSignedBody(authoredText) || authoredText.includes(DECISION_MARKER_PREFIX)) return false;
  const isWriter = (WRITER_AUTHOR_ASSOCIATIONS as readonly string[]).includes(comment.author_association ?? "");
  const isPrAuthor = eligibility.prAuthorLogin !== null && login !== "" && login === eligibility.prAuthorLogin;
  return isWriter || isPrAuthor;
}

/**
 * The answer a reply's body spells outside its `>` quote lines — `/muggle <id> <n>`, `/muggle <id> other: <text>`, or
 * the bare `/muggle <n>` and `/muggle other: <text>` — or null when it spells none. The id-qualified forms are matched
 * first.
 */
export function parseReplyAnswer(body: string): ReplyAnswer | null {
  const trimmedBody = withoutQuotedLines(body).trim();
  const idOtherMatch = REPLY_ID_OTHER_ANSWER.exec(trimmedBody);
  if (idOtherMatch?.groups) {
    return { decisionId: idOtherMatch.groups.id, choice: null, otherText: idOtherMatch.groups.text.trim() };
  }
  const idOptionMatch = REPLY_ID_OPTION_ANSWER.exec(trimmedBody);
  if (idOptionMatch?.groups) {
    return { decisionId: idOptionMatch.groups.id, choice: Number(idOptionMatch.groups.option), otherText: "" };
  }
  const otherMatch = REPLY_OTHER_ANSWER.exec(trimmedBody);
  if (otherMatch) return { decisionId: null, choice: null, otherText: otherMatch[1].trim() };
  const optionMatch = REPLY_OPTION_ANSWER.exec(trimmedBody);
  return optionMatch ? { decisionId: null, choice: Number(optionMatch[1]), otherText: "" } : null;
}

/** Whether `choice` names one of the decision's options, counted from 1. */
export function isOptionOf(record: DecisionRecord, choice: number): boolean {
  return Number.isInteger(choice) && choice >= 1 && choice <= record.options.length;
}

function tickedAnswer(record: DecisionRecord, decisionComment: GithubIssueComment | undefined): DecisionAnswer | null {
  if (!decisionComment) return null;
  const choice = readTickedOption(decisionComment.body);
  if (choice === null || !isOptionOf(record, choice)) return null;
  return {
    choice: choice,
    choiceText: record.options[choice - 1],
    answeredBy: null,
    answeredAtEpochSeconds: epochSecondsOf(decisionComment.updated_at) ?? epochSecondsOf(decisionComment.created_at) ?? 0,
  };
}

// An id-qualified reply answers only the decision it names, in any channel, so a PR reply can answer a ticket decision.
// A bare reply answers a PR-comment decision and never a spec block or a ticket decision, which read their own.
function isReplyForRecord(reply: ReplyAnswer, record: DecisionRecord, decisionId: string): boolean {
  if (reply.decisionId !== null) return reply.decisionId === decisionId;
  return record.channel === DecisionChannel.PullRequest;
}

function answerOfReply(
  record: DecisionRecord,
  decisionId: string,
  comment: GithubIssueComment,
  eligibility: AnswerEligibility,
): DecisionAnswer | null {
  if (!isEligibleAnswerComment(comment, eligibility)) return null;
  const reply = parseReplyAnswer(comment.body);
  if (!reply || !isReplyForRecord(reply, record, decisionId)) return null;
  if (reply.choice !== null && !isOptionOf(record, reply.choice)) return null;
  return {
    choice: reply.choice,
    choiceText: reply.choice === null ? reply.otherText : record.options[reply.choice - 1],
    answeredBy: comment.user?.login ?? null,
    answeredAtEpochSeconds: epochSecondsOf(comment.created_at) ?? 0,
  };
}

function replyAnswers(
  record: DecisionRecord,
  decisionId: string,
  comments: GithubIssueComment[],
  eligibility: AnswerEligibility,
): DecisionAnswer[] {
  return comments
    .filter((comment) => comment.id > record.commentId)
    .map((comment) => answerOfReply(record, decisionId, comment, eligibility))
    .filter((answer): answer is DecisionAnswer => answer !== null);
}

// A reply in a thread names the thread's root in `in_reply_to_id`, whichever comment of the thread it answered, so a
// copy posted under a later reply is matched by that reply's root. Review-comment ids are a sequence of their own,
// so the decision comment's time, not its id, says which replies came after it.
function threadReplyAnswers(
  record: DecisionRecord,
  decisionId: string,
  decisionComment: GithubIssueComment | undefined,
  reviewComments: GithubReviewComment[],
  eligibility: AnswerEligibility,
): DecisionAnswer[] {
  const postedAtEpochSeconds = epochSecondsOf(decisionComment?.created_at);
  if (record.threadCommentIds.length === 0 || postedAtEpochSeconds === null) return [];
  const threadRootIds = new Set(
    record.threadCommentIds.map(
      (commentId) => reviewComments.find((comment) => comment.id === commentId)?.in_reply_to_id ?? commentId,
    ),
  );
  return reviewComments
    .filter(
      (comment) =>
        comment.in_reply_to_id !== undefined &&
        threadRootIds.has(comment.in_reply_to_id) &&
        (epochSecondsOf(comment.created_at) ?? 0) >= postedAtEpochSeconds,
    )
    .map((comment) => answerOfReply(record, decisionId, comment, eligibility))
    .filter((answer): answer is DecisionAnswer => answer !== null);
}

// Ties go to the later candidate: a reply posted the same second as a tick was typed after seeing it.
function newestAnswer(candidates: Array<DecisionAnswer | null>): DecisionAnswer | null {
  return candidates.reduce<DecisionAnswer | null>(
    (latest, answer) =>
      answer !== null && (latest === null || answer.answeredAtEpochSeconds >= latest.answeredAtEpochSeconds) ? answer : latest,
    null,
  );
}

/**
 * The record settled by `newest` when there is one, else defaulted once its default's deadline has passed, else
 * unchanged.
 */
export function settleDecisionRecord(record: DecisionRecord, newest: DecisionAnswer | null, nowEpochSeconds: number): DecisionRecord {
  if (newest) {
    return {
      ...record,
      state: DecisionState.Answered,
      choice: newest.choice,
      choiceText: newest.choiceText,
      answeredBy: newest.answeredBy,
      answeredAtEpochSeconds: newest.answeredAtEpochSeconds,
    };
  }
  const isDefaultDue =
    record.defaultOption !== null &&
    record.defaultAfterEpochSeconds !== null &&
    isOptionOf(record, record.defaultOption) &&
    nowEpochSeconds >= record.defaultAfterEpochSeconds;
  if (!isDefaultDue || record.defaultOption === null) return record;
  return {
    ...record,
    state: DecisionState.Defaulted,
    choice: record.defaultOption,
    choiceText: record.options[record.defaultOption - 1],
    answeredBy: null,
    answeredAtEpochSeconds: nowEpochSeconds,
  };
}

/** The newest eligible PR reply naming `decisionId`, or bare where its channel lets one answer; null when none has. */
export function newestReplyAnswer(
  record: DecisionRecord,
  decisionId: string,
  comments: GithubIssueComment[],
  eligibility: AnswerEligibility,
): DecisionAnswer | null {
  return newestAnswer(replyAnswers(record, decisionId, comments, eligibility));
}

/**
 * The record after reading the PR: answered by the newest eligible answer — a single ticked box in the decision
 * comment, or a `/muggle` reply posted after it (bare, or naming `decisionId`) in the conversation or in a review
 * thread carrying the decision's copy — else defaulted once its default's deadline has passed, else unchanged. A
 * record already settled is returned as it is.
 * @param reviewComments - The PR's review comments, read for replies in the decision's threads; empty when it has none.
 */
export function resolveDecisionRecord(
  record: DecisionRecord,
  decisionId: string,
  comments: GithubIssueComment[],
  eligibility: AnswerEligibility,
  nowEpochSeconds: number,
  reviewComments: GithubReviewComment[] = [],
): DecisionRecord {
  if (record.state !== DecisionState.Open) return record;
  const decisionComment = comments.find((comment) => comment.id === record.commentId);
  const newest = newestAnswer([
    tickedAnswer(record, decisionComment),
    ...replyAnswers(record, decisionId, comments, eligibility),
    ...threadReplyAnswers(record, decisionId, decisionComment, reviewComments, eligibility),
  ]);
  return settleDecisionRecord(record, newest, nowEpochSeconds);
}

/**
 * The record of a spec-document decision after reading its block at the PR head: answered by the block's single
 * ticked box, else by a `/muggle <id> <n>` reply naming it, else defaulted once its default's deadline has passed,
 * else unchanged. The read that sees a tick dates it, so a visible tick wins over any reply posted before that read.
 * A bare `/muggle <n>` never answers it. A record already settled is returned as it is.
 * @param tickedChoice - The block's one ticked option, or null when none or several are ticked.
 * @param comments - The PR's conversation, read for replies naming the decision.
 */
export function resolveDocumentDecisionRecord(
  record: DecisionRecord,
  decisionId: string,
  tickedChoice: number | null,
  comments: GithubIssueComment[],
  eligibility: AnswerEligibility,
  nowEpochSeconds: number,
): DecisionRecord {
  if (record.state !== DecisionState.Open) return record;
  // The contents API says nothing of who ticked the box or when, so the read that saw it dates the answer.
  const documentAnswer =
    tickedChoice !== null && isOptionOf(record, tickedChoice)
      ? { choice: tickedChoice, choiceText: record.options[tickedChoice - 1], answeredBy: null, answeredAtEpochSeconds: nowEpochSeconds }
      : null;
  const newest = newestAnswer([documentAnswer, ...replyAnswers(record, decisionId, comments, eligibility)]);
  return settleDecisionRecord(record, newest, nowEpochSeconds);
}
