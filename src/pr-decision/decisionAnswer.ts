import {
  BOT_LOGIN_SUFFIX,
  BOT_USER_TYPE,
  DECISION_MARKER_PREFIX,
  MILLISECONDS_PER_SECOND,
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
  SlackDecisionSettledBy,
  type AnswerEligibility,
  type DecisionAnswer,
  type DecisionRecord,
  type GithubIssueComment,
  type ImDecisionResolution,
  type ReplyAnswer,
  type SlackDecisionAnswer,
} from "./types.js";

function epochSecondsOf(isoTime: string | undefined): number | null {
  const epochMs = isoTime ? Date.parse(isoTime) : NaN;
  return Number.isNaN(epochMs) ? null : Math.floor(epochMs / MILLISECONDS_PER_SECOND);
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

// An id-qualified reply answers only the decision it names, in any channel. A bare reply answers a PR-comment
// decision and never a spec block, whose answer is its ticked box or a reply naming its id.
function isReplyForRecord(reply: ReplyAnswer, record: DecisionRecord, decisionId: string): boolean {
  if (reply.decisionId !== null) return reply.decisionId === decisionId;
  return record.channel === DecisionChannel.PullRequest;
}

function replyAnswers(
  record: DecisionRecord,
  decisionId: string,
  comments: GithubIssueComment[],
  eligibility: AnswerEligibility,
): DecisionAnswer[] {
  const answers: DecisionAnswer[] = [];
  for (const comment of comments) {
    if (comment.id <= record.commentId || !isEligibleAnswerComment(comment, eligibility)) continue;
    const reply = parseReplyAnswer(comment.body);
    if (!reply || !isReplyForRecord(reply, record, decisionId)) continue;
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

// Ties go to the later candidate: a reply posted the same second as a tick was typed after seeing it.
function newestAnswer(candidates: Array<DecisionAnswer | null>): DecisionAnswer | null {
  return candidates.reduce<DecisionAnswer | null>(
    (latest, answer) =>
      answer !== null && (latest === null || answer.answeredAtEpochSeconds >= latest.answeredAtEpochSeconds) ? answer : latest,
    null,
  );
}

// Ties go to the earlier candidate, so list the channel that records its own first answer first.
function earliestAnswer(candidates: Array<DecisionAnswer | null>): DecisionAnswer | null {
  return candidates.reduce<DecisionAnswer | null>(
    (earliest, answer) =>
      answer !== null && (earliest === null || answer.answeredAtEpochSeconds < earliest.answeredAtEpochSeconds) ? answer : earliest,
    null,
  );
}

function settleDecisionRecord(record: DecisionRecord, answer: DecisionAnswer | null, nowEpochSeconds: number): DecisionRecord {
  if (answer) {
    return {
      ...record,
      state: DecisionState.Answered,
      choice: answer.choice,
      choiceText: answer.choiceText,
      answeredBy: answer.answeredBy,
      answeredAtEpochSeconds: answer.answeredAtEpochSeconds,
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
 * comment, or a `/muggle` reply posted after it (bare, or naming `decisionId`) — else defaulted once its default's
 * deadline has passed, else unchanged. A record already settled is returned as it is.
 */
export function resolveDecisionRecord(
  record: DecisionRecord,
  decisionId: string,
  comments: GithubIssueComment[],
  eligibility: AnswerEligibility,
  nowEpochSeconds: number,
): DecisionRecord {
  if (record.state !== DecisionState.Open) return record;
  const decisionComment = comments.find((comment) => comment.id === record.commentId);
  const newest = newestAnswer([
    tickedAnswer(record, decisionComment),
    ...replyAnswers(record, decisionId, comments, eligibility),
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

// Slack counts options from 0, the record from 1; an index past the record's options is no answer. An answer the
// decision took outside Slack carries no Slack user.
function slackChoiceAnswer(record: DecisionRecord, slackAnswer: SlackDecisionAnswer | null): DecisionAnswer | null {
  if (slackAnswer === null) return null;
  const answeredBy = slackAnswer.slackUserName || slackAnswer.slackUserId || null;
  const answeredAtEpochSeconds = Math.floor(slackAnswer.answeredAt / MILLISECONDS_PER_SECOND);
  if (slackAnswer.choiceIndex === null) {
    return { choice: null, choiceText: slackAnswer.otherText ?? "", answeredBy: answeredBy, answeredAtEpochSeconds: answeredAtEpochSeconds };
  }
  const choice = slackAnswer.choiceIndex + 1;
  if (!isOptionOf(record, choice)) return null;
  return { choice: choice, choiceText: record.options[choice - 1], answeredBy: answeredBy, answeredAtEpochSeconds: answeredAtEpochSeconds };
}

/**
 * The record of a decision asked in Slack after reading its Slack answer and the PR: answered by the earlier of the
 * Slack answer and the first `/muggle <id> <n>` reply naming it, else defaulted once its default's deadline has passed,
 * else unchanged — with how it was settled when the Slack answer did not settle it, which Slack is then told. The
 * first answer wins: a Slack answer and a reply landing between two reads settle as the one given first. A bare
 * `/muggle <n>` never answers it. A record already settled is returned as it is, so the first answer read stands
 * whichever channel a later one arrives in.
 * @param slackAnswer - The answer prompt-service holds, or null while the Slack decision is open.
 * @param comments - The PR's conversation, read for replies naming the decision.
 */
export function resolveImDecisionRecord(
  record: DecisionRecord,
  decisionId: string,
  slackAnswer: SlackDecisionAnswer | null,
  comments: GithubIssueComment[],
  eligibility: AnswerEligibility,
  nowEpochSeconds: number,
): ImDecisionResolution {
  if (record.state !== DecisionState.Open) return { record: record, settledOutsideSlackBy: null };
  const slackAnswered = slackChoiceAnswer(record, slackAnswer);
  const firstAnswer = earliestAnswer([slackAnswered, ...replyAnswers(record, decisionId, comments, eligibility)]);
  const settled = settleDecisionRecord(record, firstAnswer, nowEpochSeconds);
  if (settled.state === DecisionState.Open || (firstAnswer !== null && firstAnswer === slackAnswered)) {
    return { record: settled, settledOutsideSlackBy: null };
  }
  return {
    record: settled,
    settledOutsideSlackBy: settled.state === DecisionState.Defaulted ? SlackDecisionSettledBy.Default : SlackDecisionSettledBy.PullRequestReply,
  };
}

/**
 * The record of a decision asked in Slack answered by the answer Slack recorded first, which the decision takes
 * whatever it was settled by outside Slack. Null when that answer names none of the record's options.
 */
export function adoptSlackAnswer(record: DecisionRecord, slackAnswer: SlackDecisionAnswer): DecisionRecord | null {
  const slackAnswered = slackChoiceAnswer(record, slackAnswer);
  return slackAnswered === null ? null : settleDecisionRecord(record, slackAnswered, slackAnswered.answeredAtEpochSeconds);
}
