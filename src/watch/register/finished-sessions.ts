import { PARK_AFTER_IDLE_MS } from "./constants.js";
import { SessionHealth, type SessionRegisterEntry } from "./types.js";

/** The finished sessions still holding memory a day after their last turn: the ones worth parking. */
export function finishedSessionsInMemory(entries: SessionRegisterEntry[], nowMs: number): SessionRegisterEntry[] {
  return entries.filter(
    (entry) =>
      entry.health === SessionHealth.Finished &&
      entry.isInMemory === true &&
      !entry.isParked &&
      entry.shortId !== undefined &&
      entry.lastTurnAtMs !== undefined &&
      nowMs - entry.lastTurnAtMs >= PARK_AFTER_IDLE_MS,
  );
}

/** Memory a set of sessions holds; one that was not measured counts as none. */
export function heldMemoryBytes(entries: SessionRegisterEntry[]): number {
  return entries.reduce((totalBytes, entry) => totalBytes + (entry.memoryBytes ?? 0), 0);
}
