import { OTHER_DECISION_CHOICE, SETTLED_DECISION_STATES, WATERMARK_SAFE_DECISION_ID } from "./constants.js";
import { asRecord } from "./slotFiles.js";
import { PostMergeWatchState, type LastSeenPrEntry, type PostMergeWatchVerdict } from "./types.js";

// Null is the unbounded `watcherLifetime`; an absent or unreadable instant reads as passed, so a malformed entry can
// never hold a merged slot open.
function isWatchExpired(expiresAt: unknown, nowEpochSeconds: number): boolean {
  if (expiresAt === null) return false;
  const expiresAtMs = typeof expiresAt === "string" ? Date.parse(expiresAt) : Number.NaN;
  return Number.isNaN(expiresAtMs) || nowEpochSeconds * 1000 >= expiresAtMs;
}

/**
 * What a merged PR's watch does about the build decisions `last_seen.json` lists under `build_decision_watch`. The one
 * place this is decided: the arm, the loop's per-poll read and the tick all ask here.
 *
 * - `none` — nothing listed: the PR is terminal like any merged PR.
 * - `settle` — a listed decision is answered or defaulted; the first in list order is the one to dispatch.
 * - `expired` — none settled and `expires_at` has passed.
 * - `polling` — none settled and the watch is still live.
 *
 * Output shape: `{ state: "settle", decisionId: "build-after-design", choice: "1" }`.
 */
export function resolvePostMergeWatch(lastSeenEntry: LastSeenPrEntry, nowEpochSeconds: number): PostMergeWatchVerdict {
  const watch = asRecord(lastSeenEntry.build_decision_watch);
  const listedDecisionIds = Array.isArray(watch.decisions) ? watch.decisions : [];
  const decisionIds = listedDecisionIds.filter(
    (decisionId): decisionId is string => typeof decisionId === "string" && WATERMARK_SAFE_DECISION_ID.test(decisionId),
  );
  if (decisionIds.length === 0) return { state: PostMergeWatchState.None };
  const decisions = asRecord(lastSeenEntry.decisions);
  for (const decisionId of decisionIds) {
    const decision = asRecord(decisions[decisionId]);
    if (typeof decision.state !== "string" || !SETTLED_DECISION_STATES.includes(decision.state)) continue;
    const choice = typeof decision.choice === "number" ? String(decision.choice) : OTHER_DECISION_CHOICE;
    return { state: PostMergeWatchState.Settle, decisionId: decisionId, choice: choice };
  }
  if (isWatchExpired(watch.expires_at, nowEpochSeconds)) return { state: PostMergeWatchState.Expired };
  return { state: PostMergeWatchState.Polling };
}
