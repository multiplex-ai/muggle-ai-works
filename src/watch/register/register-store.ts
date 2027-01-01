import { join } from "path";
import { mkdirSync, readFileSync } from "../../service-isolation/guarded-fs.js";
import { isSessionReferenced } from "../capabilities/keep-down-list.js";
import { writeJsonAtomically } from "../ledger.js";
import { WorkSessionAgent } from "../types.js";
import { SESSION_REGISTER_FILE } from "./constants.js";
import type { RegisterMergeContext, SessionRegister, SessionRegisterEntry } from "./types.js";

/** The stored register; a missing or corrupt file reads as empty. */
export function readRegister(watchDir: string): SessionRegister {
  try {
    const parsed = JSON.parse(readFileSync(join(watchDir, SESSION_REGISTER_FILE), "utf-8")) as Partial<SessionRegister>;
    return { entries: Array.isArray(parsed.entries) ? parsed.entries : [], dismissedAtTurnMs: parsed.dismissedAtTurnMs ?? {}, accountUsage: parsed.accountUsage ?? [] };
  } catch {
    return { entries: [], dismissedAtTurnMs: {}, accountUsage: [] };
  }
}

/** Replace the stored register. */
export function writeRegister(watchDir: string, register: SessionRegister): void {
  mkdirSync(watchDir, { recursive: true });
  writeJsonAtomically(join(watchDir, SESSION_REGISTER_FILE), register);
}

// What a session's process was doing says nothing once it is no longer listed.
function asUnlisted(entry: SessionRegisterEntry): SessionRegisterEntry {
  if (entry.agent !== WorkSessionAgent.Claude) return entry;
  return {
    ...entry,
    isInMemory: false,
    isRemoteControlLinked: false,
    memoryBytes: undefined,
    turnStatus: undefined,
    backgroundTaskCount: undefined,
    isSelfWaking: undefined,
  };
}

/**
 * This tick's sessions over the stored ones. A session the tick did not see
 * stays, out of memory, until its transcript is gone; being quiet never
 * removes one. A dismissed session stays hidden until it takes a new turn.
 */
export function mergeRegister(previous: SessionRegister, observed: SessionRegisterEntry[], context: RegisterMergeContext): SessionRegister {
  const observedIds = new Set(observed.map((entry) => entry.sessionId));
  const retained = previous.entries.flatMap((entry) => {
    if (observedIds.has(entry.sessionId)) return [];
    if (entry.transcriptPath === undefined || !context.isTranscriptPresent(entry.transcriptPath)) return [];
    return [entry.agent === WorkSessionAgent.Claude && !context.isClaudeListed ? entry : asUnlisted(entry)];
  });
  const dismissedAtTurnMs = { ...previous.dismissedAtTurnMs };
  const entries = [...observed, ...retained].filter((entry) => {
    const dismissedTurnMs = dismissedAtTurnMs[entry.sessionId];
    if (dismissedTurnMs === undefined) return true;
    if ((entry.lastTurnAtMs ?? 0) <= dismissedTurnMs) return false;
    delete dismissedAtTurnMs[entry.sessionId];
    return true;
  });
  return { ...previous, entries: entries, dismissedAtTurnMs: dismissedAtTurnMs };
}

/** Hide a session from the register until its next turn; returns false when none matches. */
export function dismissSession(watchDir: string, sessionRef: string): boolean {
  const register = readRegister(watchDir);
  const dismissed = register.entries.find((entry) => isSessionReferenced(sessionRef, entry));
  if (dismissed === undefined) return false;
  writeRegister(watchDir, {
    ...register,
    entries: register.entries.filter((entry) => entry !== dismissed),
    dismissedAtTurnMs: { ...register.dismissedAtTurnMs, [dismissed.sessionId]: dismissed.lastTurnAtMs ?? 0 },
  });
  return true;
}
