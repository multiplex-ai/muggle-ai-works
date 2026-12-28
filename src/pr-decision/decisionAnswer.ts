import {
  BOT_LOGIN_SUFFIX,
  BOT_USER_TYPE,
  DECISION_MARKER_PREFIX,
  REPLY_OPTION_ANSWER,
  REPLY_OTHER_ANSWER,
  WRITER_AUTHOR_ASSOCIATIONS,
} from "./constants.js";
import { readTickedOption } from "./decisionComment.js";
import { isMuggleSignedBody } from "./postSignature.js";
import {
  DecisionState,
  type AnswerEligibility,
  type DecisionAnswer,
  type DecisionRecord,
  type GithubIssueComment,
  type ReplyAnswer,
} from "./types.js";

function epochSecondsOf(isoTime: string | undefined): number | null {
  const epochMs = isoTime ? Date.parse(isoTime) : NaN;
  return Number.isNaN(epochMs) ? null : Math.floor(epochMs / 1000);
}

/**
 * Whether a comment may answer a decision: written by the PR's author or a repo writer, never by a bot, and never a
 * muggle post (signed, loop-marked, or itself a decision comment) — under a shared account the login alone cannot
 * tell the loop's posts from the owner's.
 */
export function isEligibleAnswerComment(comment: GithubIssueComment, eligibility: AnswerEligibility): boolean {
  const login = comment.user?.login ?? "";
  if (comment.user?.type === BOT_USER_TYPE || login.endsWith(BOT_LOGIN_SUFFIX)) return false;
  if (isMuggleSignedBody(comment.body) || comment.body.includes(DECISION_MARKER_PREFIX)) return false;
  const isWriter = (WRITER_AUTHOR_ASSOCIATIONS as readonly string[]).includes(comment.author_association ?? "");
  const isPrAuthor = eligibility.prAuthorLogin !== null && login !== "" && login === eligibility.prAuthorLogin;
  return isWriter || isPrAuthor;
}

/** The answer a reply's body spells — `/muggle <n>` or `/muggle other: <text>` — or null when it spells none. */
export function parseReplyAnswer(body: string): ReplyAnswer | null {
  const trimmedBody = body.trim();
  const otherMatch = REPLY_OTHER_ANSWER.exec(trimmedBody);
  if (otherMatch) return { choice: null, otherText: otherMatch[1].trim() };
  const optionMatch = REPLY_OPTION_ANSWER.exec(trimmedBody);
  return optionMatch ? { choice: Number(optionMatch[1]), otherText: "" } : null;
}

function isOptionOf(record: DecisionRecord, choice: number): boolean {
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

function replyAnswers(
  record: DecisionRecord,
  comments: GithubIssueComment[],
  eligibility: AnswerEligibility,
): DecisionAnswer[] {
  const answers: DecisionAnswer[] = [];
  for (const comment of comments) {
    if (comment.id <= record.commentId || !isEligibleAnswerComment(comment, eligibility)) continue;
    const reply = parseReplyAnswer(comment.body);
    if (!reply) continue;
    if (reply.choice !== null && !isOptionOf(record, reply.choice)) continue;
    answers.push({
      choice: reply.choice,
      choiceText: reply.choice === null ? reply.otherText : record.options[reply.choice - 1],
      answeredBy: comment.user?.login ?? null,
      answeredAtEpochSeconds: epochSecondsOf(comment.created_at) ?? 0,
    });
  }
  return answers;
}

function settleDecisionRecord(record: DecisionRecord, newest: DecisionAnswer | null, nowEpochSeconds: number): DecisionRecord {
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

/**
 * The record after reading the PR: answered by the newest eligible answer — a single ticked box in the decision
 * comment, or a `/muggle` reply posted after it — else defaulted once its default's deadline has passed, else
 * unchanged. A record already settled is returned as it is.
 */
export function resolveDecisionRecord(
  record: DecisionRecord,
  comments: GithubIssueComment[],
  eligibility: AnswerEligibility,
  nowEpochSeconds: number,
): DecisionRecord {
  if (record.state !== DecisionState.Open) return record;
  const decisionComment = comments.find((comment) => comment.id === record.commentId);
  const candidates = [tickedAnswer(record, decisionComment), ...replyAnswers(record, comments, eligibility)].filter(
    (answer): answer is DecisionAnswer => answer !== null,
  );
  // Ties go to the later candidate: a reply posted the same second as a tick was typed after seeing it.
  const newest = candidates.reduce<DecisionAnswer | null>(
    (latest, answer) => (latest === null || answer.answeredAtEpochSeconds >= latest.answeredAtEpochSeconds ? answer : latest),
    null,
  );
  return settleDecisionRecord(record, newest, nowEpochSeconds);
}

/**
 * The record of a spec-document decision after reading its block at the PR head: answered by the block's single
 * ticked box, else defaulted once its default's deadline has passed, else unchanged. A record already settled is
 * returned as it is.
 * @param tickedChoice - The block's one ticked option, or null when none or several are ticked.
 */
export function resolveDocumentDecisionRecord(
  record: DecisionRecord,
  tickedChoice: number | null,
  nowEpochSeconds: number,
): DecisionRecord {
  if (record.state !== DecisionState.Open) return record;
  // The contents API says nothing of who ticked the box or when, so the read that saw it dates the answer.
  const documentAnswer =
    tickedChoice !== null && isOptionOf(record, tickedChoice)
      ? { choice: tickedChoice, choiceText: record.options[tickedChoice - 1], answeredBy: null, answeredAtEpochSeconds: nowEpochSeconds }
      : null;
  return settleDecisionRecord(record, documentAnswer, nowEpochSeconds);
}
