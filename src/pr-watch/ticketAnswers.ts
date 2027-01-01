import { LINEAR_KEY_MISSING_REASON, OTHER_CHOICE_LABEL } from "../pr-decision/constants.js";
import { listLinearComments } from "../pr-decision/decisionLinear.js";
import { decisionRecordsIn } from "../pr-decision/decisionStore.js";
import { resolveTicketDecisionRecord, ticketDecisionsOnIssue } from "../pr-decision/decisionTicket.js";
import type { LinearComment, LinearFailure, LinearRunner } from "../pr-decision/types.js";
import { LAST_SEEN_UNREADABLE_REASON, TICKET_ANSWERED_LINE_PREFIX, TICKET_ERROR_LINE_PREFIX } from "./constants.js";
import { resolveOpenTicketDecisions } from "./openDecisions.js";
import { lastSeenEntryFor } from "./slotFiles.js";

function isJsonText(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * The lines `ticket-answers` prints for the open ticket decisions `lastSeenJson` records under `prKey`: `ANSWERED id=<id> choice=<n|other>` for each
 * one its issue's comments answer, and `ERROR <reason>` for an issue Linear could not list, a missing key, or a
 * `last_seen.json` that is empty or not JSON. Each issue is listed once. It only reads: recording the answer, the receipt and any due default are left to the tick's
 * `muggle decision read`. The runner is resolved only when an open ticket decision needs it.
 *
 * Output shape: `["ANSWERED id=e2e-repair choice=2", "ERROR Linear could not list the comments: rate limited"]`.
 */
export function resolveTicketAnswerLines(
  lastSeenJson: string,
  prKey: string,
  resolveLinearRunner: () => LinearRunner | null,
): string[] {
  // An unread file looks like one with nothing open, and that silence would hide every answer.
  if (!isJsonText(lastSeenJson)) return [`${TICKET_ERROR_LINE_PREFIX} ${LAST_SEEN_UNREADABLE_REASON}`];
  const lastSeenEntry = lastSeenEntryFor(lastSeenJson, prKey);
  const openTicketDecisions = resolveOpenTicketDecisions(lastSeenEntry);
  if (openTicketDecisions.length === 0) return [];
  const runLinear = resolveLinearRunner();
  if (runLinear === null) return [`${TICKET_ERROR_LINE_PREFIX} ${LINEAR_KEY_MISSING_REASON}`];
  const records = decisionRecordsIn(lastSeenEntry);
  const commentsByIssueId = new Map<string, LinearComment[] | LinearFailure>();
  const answerLines: string[] = [];
  for (const { decisionId, ticketIssueId } of openTicketDecisions) {
    const record = records[decisionId];
    if (record === undefined) continue;
    const listed = commentsByIssueId.get(ticketIssueId);
    if (listed !== undefined && !Array.isArray(listed)) continue;
    const comments = listed ?? listLinearComments(ticketIssueId, runLinear);
    commentsByIssueId.set(ticketIssueId, comments);
    if (!Array.isArray(comments)) {
      answerLines.push(`${TICKET_ERROR_LINE_PREFIX} ${comments.failure}`);
      continue;
    }
    const { answer } = resolveTicketDecisionRecord(record, decisionId, comments, ticketDecisionsOnIssue(comments, records, ticketIssueId));
    if (answer === null) continue;
    answerLines.push(`${TICKET_ANSWERED_LINE_PREFIX} id=${decisionId} choice=${answer.choice ?? OTHER_CHOICE_LABEL}`);
  }
  return answerLines;
}
