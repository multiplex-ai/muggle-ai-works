import { formatDuration } from "../format.js";
import { ClaudeJobState, ClaudeTurnStatus, WatcherLiveness, WorkSessionAgent, type LimitStop } from "../types.js";
import { isAtLimit } from "./account-usage.js";
import { SLACKING_AFTER_MS } from "./constants.js";
import { SessionHealth, type AccountUsage, type SessionFactsEntry, type SessionHealthJudgment } from "./types.js";

function judged(health: SessionHealth, reason: string): SessionHealthJudgment {
  return { health: health, reason: reason };
}

// Codex records turns but neither its process nor whether the work is done.
function codexHealthOf(entry: SessionFactsEntry, idleMs: number | undefined): SessionHealthJudgment {
  if (entry.turnStatus === ClaudeTurnStatus.Busy) {
    return idleMs !== undefined && idleMs < SLACKING_AFTER_MS
      ? judged(SessionHealth.Working, "turn in flight")
      : judged(SessionHealth.Unknown, "its turn never closed and it has gone quiet");
  }
  return judged(SessionHealth.Unknown, "Codex does not record whether work is left");
}

// A watch loop is itself a background command of the session that armed it, and is not work in progress.
function isOnlyWatching(entry: SessionFactsEntry): boolean {
  const ownLoopCount = entry.watchers.filter((watcher) => watcher.liveness !== WatcherLiveness.Dead && !watcher.isHeardByService).length;
  return entry.declaredState === ClaudeJobState.Done && (entry.backgroundTaskCount ?? 0) <= ownLoopCount;
}

/**
 * What one session needs now, and the evidence for it: the first rule that
 * applies, from a turn in flight down to work left with nothing running. A
 * session too little is known about is Unknown, and nothing acts on one.
 *
 * @param usage - Its account's usage, when that is known.
 * @param limitStop - The usage-limit notice its last turn ended on, if it did.
 */
export function deriveSessionHealth(
  entry: SessionFactsEntry,
  usage: AccountUsage | undefined,
  limitStop: LimitStop | undefined,
  nowMs: number,
): SessionHealthJudgment {
  const idleMs = entry.lastTurnAtMs === undefined ? undefined : Math.max(0, nowMs - entry.lastTurnAtMs);
  if (entry.agent === WorkSessionAgent.Codex) return codexHealthOf(entry, idleMs);
  if (entry.isParked) return judged(SessionHealth.Finished, "parked");
  if (entry.turnStatus === ClaudeTurnStatus.Waiting) return judged(SessionHealth.NeedsYou, "waiting for your answer or permission");
  if (entry.turnStatus === ClaudeTurnStatus.Busy) return judged(SessionHealth.Working, "turn in flight");
  if (entry.declaredState === ClaudeJobState.Blocked) return judged(SessionHealth.NeedsYou, "it says it is blocked on you");

  const isWorkLeft = entry.declaredState === ClaudeJobState.Working;
  if (isWorkLeft && limitStop !== undefined) return judged(SessionHealth.AtLimit, "its last turn ended on a usage limit");
  if (entry.isInMemory === true && entry.isSelfWaking === true) return judged(SessionHealth.Working, "it set itself a wake-up");
  if (entry.isInMemory === true && (entry.backgroundTaskCount ?? 0) > 0 && !isOnlyWatching(entry)) {
    return judged(SessionHealth.Working, `${entry.backgroundTaskCount} background command(s) running`);
  }
  if (isWorkLeft && usage !== undefined && isAtLimit(usage)) return judged(SessionHealth.AtLimit, "its account is at a usage limit");

  if (entry.declaredState === undefined) return judged(SessionHealth.Unknown, "it records no state");
  if (entry.declaredState === ClaudeJobState.Stopped) return judged(SessionHealth.Unknown, "it was stopped");
  if (entry.declaredState === ClaudeJobState.Failed) return judged(SessionHealth.Unknown, "its job failed");
  const unwatched = entry.watchers.filter((watcher) => watcher.liveness === WatcherLiveness.Dead);
  if (unwatched.length > 0 && !isWorkLeft) return judged(SessionHealth.Unknown, `no live watcher on ${unwatched.map((watcher) => watcher.prUrl).join(", ")}`);
  if (entry.watchers.length > unwatched.length) return judged(SessionHealth.Watching, `waiting on ${entry.watchers.map((watcher) => watcher.prUrl).join(", ")}`);
  if (!isWorkLeft) return judged(SessionHealth.Finished, "it says its work is done");
  if (idleMs === undefined) return judged(SessionHealth.Unknown, "its last turn could not be read");
  if (idleMs < SLACKING_AFTER_MS) return judged(SessionHealth.Working, "between turns");
  return judged(SessionHealth.Slacking, `work left, nothing running for ${formatDuration(idleMs)}`);
}
