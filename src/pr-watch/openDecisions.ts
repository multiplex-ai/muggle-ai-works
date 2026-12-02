import { DECISION_COMMENT_SEPARATOR, OPEN_DECISION_STATE, STATE_LIST_SEPARATOR, WATERMARK_SAFE_DECISION_ID } from "./constants.js";
import type { LastSeenPrEntry, OpenDecision } from "./types.js";

/**
 * The decisions `last_seen.json` records as open with a posted comment, in decision-id order. An id that could break
 * the watermark's `<id>:<commentId>,...` list, or an entry with no positive integer comment id, is left out: the loop
 * could not match it to a comment, and `muggle decision read` still reads it on the next tick.
 */
export function resolveOpenDecisions(lastSeenEntry: LastSeenPrEntry): OpenDecision[] {
  const decisions = lastSeenEntry.decisions;
  if (typeof decisions !== "object" || decisions === null || Array.isArray(decisions)) return [];
  const openDecisions: OpenDecision[] = [];
  for (const [decisionId, decision] of Object.entries(decisions)) {
    if (typeof decision !== "object" || decision === null) continue;
    if (decision.state !== OPEN_DECISION_STATE || !WATERMARK_SAFE_DECISION_ID.test(decisionId)) continue;
    const commentId = decision.commentId;
    if (typeof commentId !== "number" || !Number.isSafeInteger(commentId) || commentId <= 0) continue;
    openDecisions.push({ decisionId: decisionId, commentId: commentId });
  }
  return openDecisions.sort((left, right) => left.decisionId.localeCompare(right.decisionId));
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
