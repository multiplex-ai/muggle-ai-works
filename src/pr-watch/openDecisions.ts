import { DecisionChannel } from "../pr-decision/types.js";
import {
  DECISION_COMMENT_SEPARATOR,
  OPEN_DECISION_STATE,
  STATE_LIST_SEPARATOR,
  WATERMARK_SAFE_DECISION_ID,
  WATERMARK_SAFE_DOCUMENT_PATH,
} from "./constants.js";
import type { LastSeenDecision, LastSeenPrEntry, OpenDecision, OpenDocumentDecision } from "./types.js";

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
 * The decisions `last_seen.json` records as open in Slack, in decision-id order. An id that could break the
 * watermark's quoted, comma-joined `IM_DECISIONS` list is left out; `muggle decision read` still reads it each tick.
 */
export function resolveOpenImDecisionIds(lastSeenEntry: LastSeenPrEntry): string[] {
  return openDecisionRecords(lastSeenEntry)
    .filter(([, decision]) => decision.channel === DecisionChannel.Im)
    .map(([decisionId]) => decisionId);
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
 * The open Slack decisions as the watermark's `IM_DECISIONS` value.
 *
 * Output shape: `"e2e-repair,fix-ci-4f1c2e9"`.
 */
export function formatOpenImDecisionIds(openImDecisionIds: string[]): string {
  return openImDecisionIds.join(STATE_LIST_SEPARATOR);
}
