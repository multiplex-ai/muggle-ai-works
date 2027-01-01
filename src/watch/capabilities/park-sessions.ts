import { finishedSessionsInMemory, heldMemoryBytes } from "../register/finished-sessions.js";
import { readRegister, writeRegister } from "../register/register-store.js";
import { SessionHealth, type SessionRegisterEntry } from "../register/types.js";
import { hasLiveProcess, isTurnOver } from "../session-liveness.js";
import { ClaudeJobState, ClaudeProcessStatus, ClaudeSessionKind, WatchEventKind, WatchEventSource, type WatchEvent } from "../types.js";
import { holdSession, isSessionReferenced, readKeepDownList, releaseSession } from "./keep-down-list.js";
import type { ParkDeps, ParkReport, ParkResult } from "./types.js";

// Why parking the session would lose or interrupt something; undefined when it would not.
function parkRefusalOf(entry: SessionRegisterEntry, deps: ParkDeps): string | undefined {
  const session = deps.sessions.find((candidate) => candidate.sessionId === entry.sessionId);
  if (session === undefined || !hasLiveProcess(session)) return "it is not in memory";
  if (session.kind !== ClaudeSessionKind.Background || session.shortId === undefined) return "it runs in a terminal; close it there";
  if (!isTurnOver(session)) return "a turn is in flight";
  if (deps.isFinishedRequired && session.jobState !== ClaudeJobState.Done) return "it is no longer finished";
  if (deps.isFinishedRequired && deps.readLastTurnAtMs(entry.transcriptPath) !== entry.lastTurnAtMs) return "it was used since the last pass";
  const activity = deps.readActivity(session.shortId);
  if (session.processStatus === ClaudeProcessStatus.Shell || (activity?.backgroundTaskCount ?? 0) > 0) return "a background command is running";
  if (activity?.isSelfWaking === true) return "it set itself a wake-up";
  if (entry.health === SessionHealth.NeedsYou || session.jobState === ClaudeJobState.Blocked) return "it is waiting for you";
  if (entry.watchers.length > 0) return `it owns ${entry.watchers.map((watcher) => watcher.prUrl).join(", ")}`;
  return undefined;
}

function parkOne(sessionRef: string, entries: SessionRegisterEntry[], deps: ParkDeps): { verdict: ParkResult; parked?: SessionRegisterEntry } {
  const entry = entries.find((candidate) => isSessionReferenced(sessionRef, candidate));
  if (entry === undefined) return { verdict: { sessionRef: sessionRef, isParked: false, reason: "no session by that id in the list" } };
  const refuse = (reason: string) => ({ verdict: { sessionRef: sessionRef, name: entry.name, isParked: false, reason: reason } });
  const refusal = parkRefusalOf(entry, deps);
  if (refusal !== undefined) return refuse(refusal);
  const shortId = entry.shortId ?? sessionRef;
  if (!deps.isDryRun) {
    deps.runCommand("claude", ["stop", shortId]);
    if (!deps.waitForExit(entry.sessionId)) return refuse("its process did not stop");
    holdSession(deps.watchDir, shortId, WatchEventSource.Cli, new Date(deps.nowMs), true);
  }
  return { verdict: { sessionRef: sessionRef, name: entry.name, isParked: !deps.isDryRun, reason: deps.isDryRun ? "can be parked" : "parked" }, parked: entry };
}

/**
 * Stop each session's process and hold the session down, keeping its history
 * and its place in the register. A session mid-turn, with background work, an
 * open pull request or a question for the user is refused.
 *
 * @param sessionRefs - Ids or short ids of sessions in the register.
 * Output shape: `{ results: [{ sessionRef: "18d3b618", name: "csv export", isParked: true, reason: "parked" }], freedMemoryBytes: 524288000 }`
 */
export function parkSessions(sessionRefs: string[], deps: ParkDeps): ParkReport {
  const register = readRegister(deps.watchDir);
  const outcomes = sessionRefs.map((sessionRef) => parkOne(sessionRef, register.entries, deps));
  const parked = outcomes.flatMap((outcome) => (outcome.parked === undefined ? [] : [outcome.parked]));
  if (!deps.isDryRun && parked.length > 0) {
    writeRegister(deps.watchDir, {
      ...register,
      entries: register.entries.map((entry) =>
        parked.includes(entry) ? { ...entry, isParked: true, isInMemory: false, isRemoteControlLinked: false, memoryBytes: undefined, turnStatus: undefined } : entry,
      ),
    });
  }
  return { results: outcomes.map((outcome) => outcome.verdict), freedMemoryBytes: heldMemoryBytes(parked) };
}

/** Short ids of the sessions `--finished` parks. */
export function finishedSessionRefs(entries: SessionRegisterEntry[], nowMs: number): string[] {
  return finishedSessionsInMemory(entries, nowMs).flatMap((entry) => (entry.shortId === undefined ? [] : [entry.shortId]));
}

/** Take each parked session that has run a turn since off the keep-down list; one the user holds down stays on it. */
export function releaseReturnedSessions(watchDir: string, entries: SessionRegisterEntry[], at: string): WatchEvent[] {
  return readKeepDownList(watchDir).flatMap((held): WatchEvent[] => {
    const entry = held.isParked === true ? entries.find((candidate) => isSessionReferenced(held.sessionRef, candidate)) : undefined;
    if (entry?.lastTurnAtMs === undefined || entry.lastTurnAtMs <= Date.parse(held.heldAt)) return [];
    releaseSession(watchDir, held.sessionRef);
    return [{ at: at, kind: WatchEventKind.SessionReleased, subject: `session ${held.sessionRef}`, message: "parked, then used again", source: WatchEventSource.Tick }];
  });
}
