import { DECISION_HEADING, TICKET_ANSWER_HINT, TICKET_DECISION_LINE } from "./constants.js";
import { isOptionOf, parseReplyAnswer } from "./decisionAnswer.js";
import { renderDecisionBodyLines, renderFallbackLines, renderNumberedOptionLines, renderReceiptOpening } from "./decisionLines.js";
import { isMuggleSignedBody, signTicketBody } from "./postSignature.js";
import {
  DecisionChannel,
  DecisionState,
  TicketReplyMatch,
  type DecisionAnswer,
  type DecisionRecord,
  type LinearComment,
  type TicketAnswer,
  type TicketIssueDecision,
  type TicketResolution,
} from "./types.js";

/**
 * The signed body of a decision posted on a Linear issue: the heading, the question, one numbered line per option,
 * what it blocks, the default, the fallback note, how to answer in its thread, and the decision's id with the PR it
 * belongs to, which tells apart two PRs' decisions sharing an id on one issue. Linear lets nobody tick another
 * person's comment, so it carries no checkboxes.
 */
export function renderTicketDecisionComment(record: DecisionRecord, decisionId: string, prKey: string): string {
  const body = [
    DECISION_HEADING,
    ...renderDecisionBodyLines(record, renderNumberedOptionLines),
    ...renderFallbackLines(record.fallbackReason),
    TICKET_ANSWER_HINT,
    `Decision \`${decisionId}\` on ${prKey}`,
  ].join("\n");
  return signTicketBody(body);
}

function createdAtMs(comment: LinearComment): number {
  const epochMs = Date.parse(comment.createdAt);
  return Number.isNaN(epochMs) ? 0 : epochMs;
}

// A comment Linear names no user for, one synced in from another tool or left by an integration, has nobody behind
// it who could be asked, so it never answers. With the decision comment missing from the listing nothing dates it, so
// only a reply in its own thread, which must be later, is weighed.
function isEligibleTicketComment(
  comment: LinearComment,
  decisionComment: LinearComment | undefined,
  ticketCommentId: string,
): comment is LinearComment & { authorName: string } {
  if (comment.isBot || comment.authorName === null || isMuggleSignedBody(comment.body)) return false;
  return decisionComment === undefined ? comment.parentId === ticketCommentId : createdAtMs(comment) > createdAtMs(decisionComment);
}

// A decision whose comment is missing from the listing cannot be dated, so it counts as open, and a reply it might
// have been meant for answers nothing rather than the wrong decision. One settled within the reply's second counts as
// open too, as `answeredAtEpochSeconds` drops the milliseconds.
function decisionsOpenAt(
  reply: LinearComment,
  issueDecisions: TicketIssueDecision[],
  comments: LinearComment[],
): TicketIssueDecision[] {
  const replyMs = createdAtMs(reply);
  return issueDecisions.filter((issueDecision) => {
    const decisionComment = comments.find((comment) => comment.commentId === issueDecision.ticketCommentId);
    const isPostedBefore = decisionComment === undefined || createdAtMs(decisionComment) < replyMs;
    const settledAt = issueDecision.settledAtEpochSeconds;
    return isPostedBefore && (settledAt === null || (settledAt + 1) * 1000 > replyMs);
  });
}

// A bare reply in the thread, or one naming the decision there, is for it. Elsewhere on the issue a bare top-level
// reply is for it only while it was the one decision open, and a reply naming it only while no other open decision,
// another PR's included, shares its id; a reply in another decision's thread that names that decision's id is that
// decision's.
function matchReplyToDecision(
  comment: LinearComment,
  replyDecisionId: string | null,
  decisionId: string,
  ticketCommentId: string,
  issueDecisions: TicketIssueDecision[],
  comments: LinearComment[],
): TicketReplyMatch {
  if (comment.parentId === ticketCommentId) {
    return replyDecisionId === null || replyDecisionId === decisionId ? TicketReplyMatch.Answers : TicketReplyMatch.Unrelated;
  }
  if (replyDecisionId === null && comment.parentId !== null) return TicketReplyMatch.Unrelated;
  if (replyDecisionId !== null && replyDecisionId !== decisionId) return TicketReplyMatch.Unrelated;
  const isOwnedByThread = issueDecisions.some(
    (issueDecision) => issueDecision.ticketCommentId === comment.parentId && issueDecision.decisionId === replyDecisionId,
  );
  if (isOwnedByThread) return TicketReplyMatch.Unrelated;
  const candidates = decisionsOpenAt(comment, issueDecisions, comments).filter(
    (issueDecision) => replyDecisionId === null || issueDecision.decisionId === replyDecisionId,
  );
  if (!candidates.some((issueDecision) => issueDecision.ticketCommentId === ticketCommentId)) return TicketReplyMatch.Unrelated;
  return candidates.length > 1 ? TicketReplyMatch.Ambiguous : TicketReplyMatch.Answers;
}

/**
 * The answer a ticket decision's issue holds: the first eligible comment, in `createdAt` order, that answers it. A
 * bare `/muggle <n>` answers in the decision's thread, or at the top level when this was the issue's one open ticket
 * decision at the time the reply was written; `/muggle <id> <n>` answers it anywhere on the issue unless another
 * decision open then, on any PR, carries the same id. A comment is eligible when a Linear user, not a bot, wrote it
 * after the decision comment and it carries no Muggle signature. When the decision comment is not among the listed
 * comments nothing dates it, so only replies in its own thread are read. A record already settled is never re-resolved.
 * @param issueDecisions - Every decision open or settled on the same issue, as `ticketDecisionsOnIssue` gives them.
 */
export function resolveTicketDecisionRecord(
  record: DecisionRecord,
  decisionId: string,
  comments: LinearComment[],
  issueDecisions: TicketIssueDecision[],
): TicketResolution {
  const ticketCommentId = record.ticketCommentId;
  const unresolved: TicketResolution = { answer: null, isAmbiguous: false, isDecisionCommentUnlisted: false };
  if (record.state !== DecisionState.Open || ticketCommentId === null) return unresolved;
  const decisionComment = comments.find((comment) => comment.commentId === ticketCommentId);
  const isDecisionCommentUnlisted = decisionComment === undefined;
  let isAmbiguous = false;
  const byCreation = [...comments].sort((first, second) => createdAtMs(first) - createdAtMs(second));
  for (const comment of byCreation) {
    if (comment.commentId === ticketCommentId || !isEligibleTicketComment(comment, decisionComment, ticketCommentId)) continue;
    const reply = parseReplyAnswer(comment.body);
    if (reply === null || (reply.choice !== null && !isOptionOf(record, reply.choice))) continue;
    const match = matchReplyToDecision(comment, reply.decisionId, decisionId, ticketCommentId, issueDecisions, comments);
    if (match === TicketReplyMatch.Ambiguous) isAmbiguous = true;
    if (match !== TicketReplyMatch.Answers) continue;
    const answer: TicketAnswer = {
      choice: reply.choice,
      choiceText: reply.choice === null ? reply.otherText : record.options[reply.choice - 1],
      answeredBy: comment.authorName,
      answerCommentId: comment.commentId,
    };
    return { answer: answer, isAmbiguous: isAmbiguous, isDecisionCommentUnlisted: isDecisionCommentUnlisted };
  }
  return { answer: null, isAmbiguous: isAmbiguous, isDecisionCommentUnlisted: isDecisionCommentUnlisted };
}

function parseTicketDecisionId(comment: LinearComment): string | null {
  if (comment.parentId !== null || !isMuggleSignedBody(comment.body) || !comment.body.startsWith(DECISION_HEADING)) return null;
  return TICKET_DECISION_LINE.exec(comment.body)?.[1] ?? null;
}

function receiptSettledAtEpochSeconds(comments: LinearComment[], ticketCommentId: string, decisionId: string): number | null {
  const receipt = comments.find((comment) => isTicketReceipt(comment, ticketCommentId, decisionId));
  return receipt === undefined ? null : Math.floor(createdAtMs(receipt) / 1000);
}

/**
 * Every decision on a Linear issue, open or settled, as the resolver weighs them: this PR's ticket decisions on
 * `ticketIssueId` from `records`, settled when their record is, and every other Muggle-signed decision comment the
 * listing holds, another PR's included, settled once a receipt sits in its thread.
 */
export function ticketDecisionsOnIssue(
  comments: LinearComment[],
  records: Record<string, DecisionRecord>,
  ticketIssueId: string,
): TicketIssueDecision[] {
  const recorded = Object.entries(records).flatMap(([decisionId, record]) =>
    record.channel === DecisionChannel.Ticket && record.ticketIssueId === ticketIssueId && record.ticketCommentId !== null
      ? [
          {
            decisionId: decisionId,
            ticketCommentId: record.ticketCommentId,
            settledAtEpochSeconds: record.state === DecisionState.Open ? null : record.answeredAtEpochSeconds,
          },
        ]
      : [],
  );
  const listed = comments.flatMap((comment) => {
    const decisionId = parseTicketDecisionId(comment);
    if (decisionId === null || recorded.some((issueDecision) => issueDecision.ticketCommentId === comment.commentId)) return [];
    return [
      {
        decisionId: decisionId,
        ticketCommentId: comment.commentId,
        settledAtEpochSeconds: receiptSettledAtEpochSeconds(comments, comment.commentId, decisionId),
      },
    ];
  });
  return [...recorded, ...listed];
}

/** A ticket answer as a record settles it, dated by the comment that gave it, else by `nowEpochSeconds`. */
export function ticketDecisionAnswer(answer: TicketAnswer, comments: LinearComment[], nowEpochSeconds: number): DecisionAnswer {
  const answerComment = comments.find((comment) => comment.commentId === answer.answerCommentId);
  const answeredAtMs = answerComment === undefined ? NaN : Date.parse(answerComment.createdAt);
  return {
    choice: answer.choice,
    choiceText: answer.choiceText ?? "",
    answeredBy: answer.answeredBy,
    answeredAtEpochSeconds: Number.isNaN(answeredAtMs) ? nowEpochSeconds : Math.floor(answeredAtMs / 1000),
  };
}

/** Whether the decision's thread already holds a Muggle-signed receipt for `decisionId`. */
export function hasTicketReceipt(comments: LinearComment[], ticketCommentId: string, decisionId: string): boolean {
  return comments.some((comment) => isTicketReceipt(comment, ticketCommentId, decisionId));
}

function isTicketReceipt(comment: LinearComment, ticketCommentId: string, decisionId: string): boolean {
  return (
    comment.parentId === ticketCommentId && isMuggleSignedBody(comment.body) && comment.body.startsWith(renderReceiptOpening(decisionId))
  );
}
