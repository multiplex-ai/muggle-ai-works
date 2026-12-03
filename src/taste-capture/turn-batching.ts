/**
 * Decides whether one transcript's pending turns are due for a model call.
 */

import { BATCH_MAX_AGE_MS, BATCH_QUIET_MS, MAX_TURNS_PER_CALL } from "./constants.js";
import type { ChatTurn, TurnBatch } from "./types.js";

function ageMs(turn: ChatTurn, nowMs: number): number {
  return nowMs - Date.parse(turn.recordedAt);
}

/**
 * The turns to send now. A burst still in progress holds the position at its first turn; with no turn
 * pending, the position moves past everything read.
 * @param pendingTurns - Turns read from the position, oldest first.
 * @param readEndOffset - Where the read ended.
 */
export function selectDueBatch(pendingTurns: ChatTurn[], readEndOffset: number, nowMs: number): TurnBatch {
  if (pendingTurns.length === 0) return { turns: [], nextOffset: readEndOffset };

  const isQuiet = ageMs(pendingTurns[pendingTurns.length - 1], nowMs) >= BATCH_QUIET_MS;
  const isOverdue = ageMs(pendingTurns[0], nowMs) >= BATCH_MAX_AGE_MS;
  if (!isQuiet && !isOverdue) return { turns: [], nextOffset: pendingTurns[0].lineStartOffset };

  if (pendingTurns.length <= MAX_TURNS_PER_CALL) return { turns: pendingTurns, nextOffset: readEndOffset };

  // The position can only name a line, so a line's turns go in the same call.
  const nextOffset = pendingTurns[MAX_TURNS_PER_CALL].lineStartOffset;
  return { turns: pendingTurns.filter((turn) => turn.lineStartOffset < nextOffset), nextOffset: nextOffset };
}
