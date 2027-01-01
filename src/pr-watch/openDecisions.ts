import { DecisionChannel } from "../pr-decision/types.js";
import {
  DECISION_COMMENT_SEPARATOR,
  OPEN_DECISION_STATE,
  STATE_LIST_SEPARATOR,
  WATERMARK_SAFE_DECISION_ID,
  WATERMARK_SAFE_DOCUMENT_PATH,
  WATERMARK_SAFE_LINEAR_ID,
} from "./constants.js";
import type { LastSeenDecision, LastSeenPrEntry, OpenDecision, OpenDocumentDecision, OpenTicketDecision } from "./types.js";

// The open records whose id a watermark line can carry, in decision-id order; a malformed entry is skipped.
function openDecisionRecords(lastSeenEntry: LastSeenPrEntry): Array<[string, LastSeenDecision]> {
  const decisions = lastSeenEntry.decisions;
  if (typeof decisions !== "object" || decisions === null || Array.isArray(decisions)) return [];
  return Object.entries(decisions)
    .filter(
      (entry): entry is [string, LastSeenDecision] =>
        typeof entry[1] === "object" &&
        entry[1] !== null &&
        entry[1].state === OPEN_DECISION_STATE &&
        WATERMARK_SAFE_DECISION_ID.test(entry[0]),
    )
    .sort(([leftId], [rightId]) => leftId.localeCompare(rightId));
}

/**
 * The decisions `last_seen.json` records as open with a posted PR comment, in decision-id order. A record asked in
 * chat or a spec document is left out, as are an id that could break the watermark's `<id>:<commentId>,...` list and
 * an entry with no positive integer comment id: the loop could not match it to a comment, and `muggle decision read`
 * still reads it on the next tick. A record with no channel was asked on the pull request.
 */
export function resolveOpenDecisions(lastSeenEntry: LastSeenPrEntry): OpenDecision[] {
  const openDecisions: OpenDecision[] = [];
  for (const [decisionId, decision] of openDecisionRecords(lastSeenEntry)) {
    if ((decision.channel ?? DecisionChannel.PullRequest) !== DecisionChannel.PullRequest) continue;
    const commentId = decision.commentId;
    if (typeof commentId !== "number" || !Number.isSafeInteger(commentId) || commentId <= 0) continue;
    openDecisions.push({ decisionId: decisionId, commentId: commentId });
  }
  return openDecisions;
}

/**
 * The decisions `last_seen.json` records as open in a spec document, in decision-id order. A path that could break the
 * watermark's quoted `<id>:<path>,...` list is left out; `muggle decision read` still reads its decision each tick.
 */
export function resolveOpenDocumentDecisions(lastSeenEntry: LastSeenPrEntry): OpenDocumentDecision[] {
  const openDocumentDecisions: OpenDocumentDecision[] = [];
  for (const [decisionId, decision] of openDecisionRecords(lastSeenEntry)) {
    if (decision.channel !== DecisionChannel.SpecDocument) continue;
    const documentPath = decision.documentPath;
    if (typeof documentPath !== "string" || !WATERMARK_SAFE_DOCUMENT_PATH.test(documentPath)) continue;
    openDocumentDecisions.push({ decisionId: decisionId, documentPath: documentPath });
  }
  return openDocumentDecisions;
}

/**
 * The decisions `last_seen.json` records as open on a Linear issue, in decision-id order. A record with no posted
 * comment is left out, as is an issue id that could break the watermark's quoted `<id>:<issueId>,...` list;
 * `muggle decision read` still reads those each tick.
 */
export function resolveOpenTicketDecisions(lastSeenEntry: LastSeenPrEntry): OpenTicketDecision[] {
  const openTicketDecisions: OpenTicketDecision[] = [];
  for (const [decisionId, decision] of openDecisionRecords(lastSeenEntry)) {
    if (decision.channel !== DecisionChannel.Ticket) continue;
    const { ticketIssueId, ticketCommentId } = decision;
    if (typeof ticketIssueId !== "string" || !WATERMARK_SAFE_LINEAR_ID.test(ticketIssueId)) continue;
    if (typeof ticketCommentId !== "string" || ticketCommentId === "") continue;
    openTicketDecisions.push({ decisionId: decisionId, ticketIssueId: ticketIssueId });
  }
  return openTicketDecisions;
}

/**
 * The open decisions as the watermark's `DECISIONS` value.
 *
 * Output shape: `"e2e-repair:6809364360,rebase-budget:6809364411"`.
 */
export function formatOpenDecisions(openDecisions: OpenDecision[]): string {
  return openDecisions
    .map((decision) => `${decision.decisionId}${DECISION_COMMENT_SEPARATOR}${decision.commentId}`)
    .join(STATE_LIST_SEPARATOR);
}

/**
 * The open spec-document decisions as the watermark's `DOC_DECISIONS` value.
 *
 * Output shape: `"retry-policy:docs/specs/retry.md,rollout:docs/specs/retry.md"`.
 */
export function formatOpenDocumentDecisions(openDocumentDecisions: OpenDocumentDecision[]): string {
  return openDocumentDecisions
    .map((decision) => `${decision.decisionId}${DECISION_COMMENT_SEPARATOR}${decision.documentPath}`)
    .join(STATE_LIST_SEPARATOR);
}

/**
 * The open ticket decisions as the watermark's `TICKET_DECISIONS` value.
 *
 * Output shape: `"e2e-repair:8d1f0c2e-3a4b-4c5d-9e6f-7a8b9c0d1e2f"`.
 */
export function formatOpenTicketDecisions(openTicketDecisions: OpenTicketDecision[]): string {
  return openTicketDecisions
    .map((decision) => `${decision.decisionId}${DECISION_COMMENT_SEPARATOR}${decision.ticketIssueId}`)
    .join(STATE_LIST_SEPARATOR);
}
