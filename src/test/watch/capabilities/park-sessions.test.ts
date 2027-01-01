import { mkdirSync, rmSync } from "fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { holdSession, readKeepDownList } from "../../../watch/capabilities/keep-down-list.js";
import { finishedSessionRefs, parkSessions, releaseReturnedSessions } from "../../../watch/capabilities/park-sessions.js";
import type { ParkDeps } from "../../../watch/capabilities/types.js";
import { readRegister, writeRegister } from "../../../watch/register/register-store.js";
import { SessionHealth, type SessionRegisterEntry } from "../../../watch/register/types.js";
import {
  ClaudeJobState,
  ClaudeProcessStatus,
  ClaudeSessionKind,
  ClaudeTurnStatus,
  WatcherLiveness,
  WatchEventKind,
  WatchEventSource,
  WorkSessionAgent,
  type ClaudeJobActivity,
  type WorkSession,
} from "../../../watch/types.js";
import { makeTempDir, scriptedRunner, succeeded } from "../fixtures.js";

const NOW_MS = Date.parse("2026-12-31T12:00:00Z");
const HOUR_MS = 60 * 60_000;
const MEMORY_BYTES = 500 * 1024 ** 2;
let watchDir: string;

beforeEach(() => {
  watchDir = makeTempDir("park");
  mkdirSync(watchDir, { recursive: true });
});

afterEach(() => rmSync(watchDir, { recursive: true, force: true }));

function entryOf(shortId: string, overrides: Partial<SessionRegisterEntry> = {}): SessionRegisterEntry {
  return {
    agent: WorkSessionAgent.Claude,
    sessionId: `${shortId}-0000-4000-8000-000000000001`,
    shortId: shortId,
    name: `${shortId} work`,
    isInMemory: true,
    memoryBytes: MEMORY_BYTES,
    lastTurnAtMs: NOW_MS - 25 * HOUR_MS,
    watchers: [],
    isParked: false,
    health: SessionHealth.Finished,
    healthReason: "it says its work is done",
    ...overrides,
  };
}

function liveOf(entry: SessionRegisterEntry, overrides: Partial<WorkSession> = {}): WorkSession {
  return {
    agent: WorkSessionAgent.Claude,
    sessionId: entry.sessionId,
    shortId: entry.shortId,
    kind: ClaudeSessionKind.Background,
    pid: 10,
    turnStatus: ClaudeTurnStatus.Idle,
    processStatus: ClaudeProcessStatus.Idle,
    ...overrides,
  };
}

function setUp(entries: SessionRegisterEntry[], overrides: Partial<WorkSession> = {}, activity?: ClaudeJobActivity) {
  writeRegister(watchDir, { entries: entries, dismissedAtTurnMs: {}, accountUsage: [] });
  const runner = scriptedRunner(() => succeeded("stopped"));
  const deps: ParkDeps = {
    watchDir: watchDir,
    nowMs: NOW_MS,
    sessions: entries.map((entry) => liveOf(entry, overrides)),
    readActivity: () => activity,
    runCommand: runner.runCommand,
    waitForExit: () => true,
    isDryRun: false,
    isFinishedRequired: false,
    readLastTurnAtMs: () => entries[0]?.lastTurnAtMs,
  };
  return { deps: deps, runner: runner };
}

describe("parkSessions", () => {
  it("stops the process, holds the session down and keeps its entry as parked", () => {
    const { deps, runner } = setUp([entryOf("aaaaaaaa")]);
    const report = parkSessions(["aaaaaaaa"], deps);
    expect(report).toMatchObject({ freedMemoryBytes: MEMORY_BYTES, results: [{ sessionRef: "aaaaaaaa", isParked: true }] });
    expect(runner.calls.map((call) => call.args)).toEqual([["stop", "aaaaaaaa"]]);
    expect(readKeepDownList(watchDir)).toMatchObject([{ sessionRef: "aaaaaaaa", isParked: true }]);
    expect(readRegister(watchDir).entries[0]).toMatchObject({ isParked: true, isInMemory: false });
    expect(readRegister(watchDir).entries[0].memoryBytes).toBeUndefined();
  });

  it.each<[string, Partial<SessionRegisterEntry>, Partial<WorkSession>, ClaudeJobActivity | undefined, RegExp]>([
    ["mid-turn", {}, { turnStatus: ClaudeTurnStatus.Busy, processStatus: ClaudeProcessStatus.Busy }, undefined, /turn/],
    ["with a background command running", {}, { processStatus: ClaudeProcessStatus.Shell }, undefined, /background/],
    ["with recorded background tasks", {}, {}, { backgroundTaskCount: 1 }, /background/],
    ["that set itself a wake-up", {}, {}, { isSelfWaking: true }, /wake-up/],
    ["that owns an open pull request", { watchers: [{ prUrl: "https://github.com/o/r/pull/7", liveness: WatcherLiveness.Dead, isHeardByService: true }] }, {}, undefined, /pull\/7/],
    ["blocked on the user", { health: SessionHealth.NeedsYou }, {}, undefined, /waiting for you/],
    ["in a terminal", {}, { kind: ClaudeSessionKind.Interactive }, undefined, /terminal/],
    ["with no process", {}, { pid: undefined, turnStatus: undefined, processStatus: undefined }, undefined, /not in memory/],
  ])("refuses a session %s", (_, entryOverrides, liveOverrides, activity, reason) => {
    const { deps, runner } = setUp([entryOf("aaaaaaaa", entryOverrides)], liveOverrides, activity);
    const [result] = parkSessions(["aaaaaaaa"], deps).results;
    expect(result.isParked).toBe(false);
    expect(result.reason).toMatch(reason);
    expect(runner.calls).toEqual([]);
    expect(readKeepDownList(watchDir)).toEqual([]);
  });

  it("parks a finished session by rule only if it is still finished and has taken no turn since the last pass", () => {
    const { deps, runner } = setUp([entryOf("aaaaaaaa")], { jobState: ClaudeJobState.Done });
    const byRule = { ...deps, isFinishedRequired: true };
    expect(parkSessions(["aaaaaaaa"], { ...byRule, readLastTurnAtMs: () => NOW_MS }).results[0].reason).toMatch(/used since/);
    const resumed = { ...byRule, sessions: deps.sessions.map((session) => ({ ...session, jobState: ClaudeJobState.Working })) };
    expect(parkSessions(["aaaaaaaa"], resumed).results[0].reason).toMatch(/no longer finished/);
    expect(runner.calls).toEqual([]);
    expect(parkSessions(["aaaaaaaa"], byRule).results[0].isParked).toBe(true);
  });

  it("refuses an unknown session, and holds nothing down whose process stays up", () => {
    const { deps } = setUp([entryOf("aaaaaaaa")]);
    expect(parkSessions(["deadbeef"], deps).results[0].reason).toMatch(/no session/);
    expect(parkSessions(["aaaaaaaa"], { ...deps, waitForExit: () => false }).results[0].isParked).toBe(false);
    expect(readKeepDownList(watchDir)).toEqual([]);
  });

  it("on a dry run stops nothing and reports the memory it would free", () => {
    const { deps, runner } = setUp([entryOf("aaaaaaaa"), entryOf("bbbbbbbb")]);
    expect(parkSessions(["aaaaaaaa", "bbbbbbbb"], { ...deps, isDryRun: true }).freedMemoryBytes).toBe(2 * MEMORY_BYTES);
    expect(runner.calls).toEqual([]);
    expect(readKeepDownList(watchDir)).toEqual([]);
  });
});

describe("finishedSessionRefs", () => {
  it("names only finished sessions in memory and idle for a day", () => {
    const entries = [
      entryOf("aaaaaaaa"),
      entryOf("bbbbbbbb", { lastTurnAtMs: NOW_MS - 23 * HOUR_MS }),
      entryOf("cccccccc", { health: SessionHealth.Slacking }),
      entryOf("dddddddd", { isInMemory: false }),
      entryOf("eeeeeeee", { lastTurnAtMs: undefined }),
      entryOf("ffffffff", { isParked: true }),
    ];
    expect(finishedSessionRefs(entries, NOW_MS)).toEqual(["aaaaaaaa"]);
  });
});

describe("releaseReturnedSessions", () => {
  it("releases a parked session that took a new turn, never one the user holds down", () => {
    const { deps } = setUp([entryOf("aaaaaaaa"), entryOf("bbbbbbbb")]);
    parkSessions(["aaaaaaaa", "bbbbbbbb"], deps);
    holdSession(watchDir, "cccccccc", WatchEventSource.Cli, new Date(NOW_MS));
    const later = NOW_MS + HOUR_MS;
    const entries = [entryOf("aaaaaaaa", { lastTurnAtMs: later }), entryOf("bbbbbbbb"), entryOf("cccccccc", { lastTurnAtMs: later })];
    const events = releaseReturnedSessions(watchDir, entries, "2026-12-31T13:00:00.000Z");
    expect(events).toMatchObject([{ kind: WatchEventKind.SessionReleased, subject: "session aaaaaaaa" }]);
    expect(readKeepDownList(watchDir).map((held) => held.sessionRef)).toEqual(["bbbbbbbb", "cccccccc"]);
  });
});
