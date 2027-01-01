import { join } from "path";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "../../service-isolation/guarded-fs.js";
import type { WatchEventSource } from "../types.js";
import { KEEP_DOWN_FILE, MIN_SESSION_REF_LENGTH } from "./constants.js";
import type { KeepDownFile, KeptDownSession } from "./types.js";

function keepDownPath(watchDir: string): string {
  return join(watchDir, KEEP_DOWN_FILE);
}

/** The sessions the user keeps down; a missing or unreadable file reads as none. */
export function readKeepDownList(watchDir: string): KeptDownSession[] {
  try {
    const parsed = JSON.parse(readFileSync(keepDownPath(watchDir), "utf-8")) as Partial<KeepDownFile>;
    return Array.isArray(parsed.sessions) ? parsed.sessions.filter((entry) => typeof entry?.sessionRef === "string") : [];
  } catch {
    return [];
  }
}

function writeKeepDownList(watchDir: string, sessions: KeptDownSession[]): void {
  mkdirSync(watchDir, { recursive: true });
  const filePath = keepDownPath(watchDir);
  const stagingPath = `${filePath}.${process.pid}.tmp`;
  writeFileSync(stagingPath, `${JSON.stringify({ sessions: sessions }, null, 2)}\n`);
  renameSync(stagingPath, filePath);
}

/** Whether `sessionRef` names the session: its full id, its short id, or a prefix of its id of at least eight characters. */
export function isSessionReferenced(sessionRef: string, session: { sessionId: string; shortId?: string }): boolean {
  const ref = sessionRef.trim().toLowerCase();
  if (ref === session.sessionId.toLowerCase() || ref === session.shortId?.toLowerCase()) return true;
  return ref.length >= MIN_SESSION_REF_LENGTH && session.sessionId.toLowerCase().startsWith(ref);
}

/** Whether the user keeps this session down. */
export function isKeptDown(keepDownList: KeptDownSession[], session: { sessionId: string; shortId?: string }): boolean {
  return keepDownList.some((entry) => isSessionReferenced(entry.sessionRef, session));
}

/**
 * Put a session on the keep-down list, so no capability restarts it.
 *
 * @param isParked - Parking holds it, so its next turn releases it.
 * @returns Whether it was added; false when it was on the list already.
 * @throws Error when the reference is shorter than a short id.
 */
export function holdSession(watchDir: string, sessionRef: string, heldBy: WatchEventSource, now: Date, isParked = false): boolean {
  const ref = sessionRef.trim();
  if (ref.length < MIN_SESSION_REF_LENGTH) throw new Error(`name the session by its id or its ${MIN_SESSION_REF_LENGTH}-character short id`);
  const sessions = readKeepDownList(watchDir);
  if (sessions.some((entry) => entry.sessionRef.toLowerCase() === ref.toLowerCase())) return false;
  writeKeepDownList(watchDir, [...sessions, { sessionRef: ref, heldAt: now.toISOString(), heldBy: heldBy, ...(isParked ? { isParked: true } : {}) }]);
  return true;
}

/** Take a session off the keep-down list; returns false when it was not on it. */
export function releaseSession(watchDir: string, sessionRef: string): boolean {
  const ref = sessionRef.trim().toLowerCase();
  const sessions = readKeepDownList(watchDir);
  const remaining = sessions.filter((entry) => entry.sessionRef.toLowerCase() !== ref);
  if (remaining.length === sessions.length) return false;
  writeKeepDownList(watchDir, remaining);
  return true;
}
