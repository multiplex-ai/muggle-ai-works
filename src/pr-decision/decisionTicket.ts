import { DECISION_HEADING, TICKET_ANSWER_HINT } from "./constants.js";
import { isOptionOf, parseReplyAnswer } from "./decisionAnswer.js";
import { renderDecisionBodyLines, renderFallbackLines, renderNumberedOptionLines, renderReceiptOpening } from "./decisionLines.js";
import { isMuggleSignedBody, signTicketBody } from "./postSignature.js";
import {
  DecisionChannel,
  DecisionState,
  type DecisionAnswer,
  type DecisionRecord,
  type LinearComment,
  type TicketAnswer,
  type TicketIssueDecision,
  type TicketResolution,
} from "./types.js";

/**
 * The signed body of a decision posted on a Linear issue: the heading, the question, one numbered line per option,
 * what it blocks, the default, the fallback note, how to answer in its thread, and the decision's id. Linear lets
 * nobody tick another person's comment, so it carries no checkboxes.
 */
export function renderTicketDecisionComment(record: DecisionRecord, decisionId: string): string {
  const body = [
    DECISION_HEADING,
    ...renderDecisionBodyLines(record, renderNumberedOptionLines),
    ...renderFallbackLines(record.fallbackReason),
    TICKET_ANSWER_HINT,
    `Decision \`${decisionId}\``,
  ].join("\n");
  return signTicketBody(body);
}

function createdAtMs(comment: LinearComment): number {
  const epochMs = Date.parse(comment.createdAt);
  return Number.isNaN(epochMs) ? 0 : epochMs;
}

// With the decision comment missing from the listing nothing dates it, so every other comment is weighed.
function isEligibleTicketComment(comment: LinearComment, decisionComment: LinearComment | undefined): boolean {
  if (comment.isBot || isMuggleSignedBody(comment.body)) return false;
  return decisionComment === undefined || createdAtMs(comment) > createdAtMs(decisionComment);
}

// A decision whose comment is missing from the listing cannot be dated, so it counts as open, and a reply it might
// have been meant for answers nothing rather than the wrong decision. One settled within the reply's second counts as
// open too, as `answeredAtEpochSeconds` drops the milliseconds.
function decisionsOpenAt(reply: LinearComment, issueDecisions: TicketIssueDecision[], comments: LinearComment[]): string[] {
  const replyMs = createdAtMs(reply);
  return issueDecisions
    .filter((issueDecision) => {
      const decisionComment = comments.find((comment) => comment.commentId === issueDecision.ticketCommentId);
      const isPostedBefore = decisionComment === undefined || createdAtMs(decisionComment) < replyMs;
      const settledAt = issueDecision.settledAtEpochSeconds;
      return isPostedBefore && (settledAt === null || (settledAt + 1) * 1000 > replyMs);
    })
    .map((issueDecision) => issueDecision.decisionId);
}

/**
 * The answer a ticket decision's issue holds: the first eligible comment, in `createdAt` order, that answers it. A
 * bare `/muggle <n>` answers in the decision's thread, or at the top level when this was the issue's one open ticket
 * decision at the time the reply was written; `/muggle <id> <n>` answers it anywhere on the issue. A comment is
 * eligible when a person wrote it after the decision comment and it carries no Muggle signature. A record already
 * settled is never re-resolved.
 * @param issueDecisions - The PR's ticket decisions on the same issue, open or settled, this one included.
 */
export function resolveTicketDecisionRecord(
  record: DecisionRecord,
  decisionId: string,
  comments: LinearComment[],
  issueDecisions: TicketIssueDecision[],
): TicketResolution {
  const ticketCommentId = record.ticketCommentId;
  if (record.state !== DecisionState.Open || ticketCommentId === null) return { answer: null, isAmbiguous: false };
  const decisionComment = comments.find((comment) => comment.commentId === ticketCommentId);
  let isAmbiguous = false;
  const byCreation = [...comments].sort((first, second) => createdAtMs(first) - createdAtMs(second));
  for (const comment of byCreation) {
    if (comment.commentId === ticketCommentId || !isEligibleTicketComment(comment, decisionComment)) continue;
    const reply = parseReplyAnswer(comment.body);
    if (reply === null || (reply.choice !== null && !isOptionOf(record, reply.choice))) continue;
    const isTopLevelBare = reply.decisionId === null && comment.parentId === null;
    if (isTopLevelBare) {
      const openAtReply = decisionsOpenAt(comment, issueDecisions, comments);
      if (!openAtReply.includes(decisionId)) continue;
      if (openAtReply.length > 1) {
        isAmbiguous = true;
        continue;
      }
    }
    const isForDecision =
      reply.decisionId === null ? isTopLevelBare || comment.parentId === ticketCommentId : reply.decisionId === decisionId;
    if (!isForDecision) continue;
    const answer: TicketAnswer = {
      choice: reply.choice,
      choiceText: reply.choice === null ? reply.otherText : record.options[reply.choice - 1],
      answeredBy: comment.authorName,
      answerCommentId: comment.commentId,
    };
    return { answer: answer, isAmbiguous: isAmbiguous };
  }
  return { answer: null, isAmbiguous: isAmbiguous };
}

/** Every ticket decision `records` holds on the Linear issue `ticketIssueId`, open or settled, as the resolver weighs them. */
export function ticketDecisionsOnIssue(records: Record<string, DecisionRecord>, ticketIssueId: string): TicketIssueDecision[] {
  return Object.entries(records).flatMap(([decisionId, record]) =>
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
  const receiptOpening = renderReceiptOpening(decisionId);
  return comments.some(
    (comment) => comment.parentId === ticketCommentId && isMuggleSignedBody(comment.body) && comment.body.startsWith(receiptOpening),
  );
}
