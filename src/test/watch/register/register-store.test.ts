import { join } from "path";
import { describe, expect, it } from "vitest";
import { dismissSession, mergeRegister, readRegister, writeRegister } from "../../../watch/register/register-store.js";
import { SessionHealth, type SessionRegisterEntry } from "../../../watch/register/types.js";
import { ClaudeTurnStatus, WorkSessionAgent } from "../../../watch/types.js";
import { makeTempDir } from "../fixtures.js";

function entryOf(sessionId: string, overrides: Partial<SessionRegisterEntry> = {}): SessionRegisterEntry {
  return {
    agent: WorkSessionAgent.Claude,
    sessionId: sessionId,
    watchers: [],
    isParked: false,
    isInMemory: true,
    lastTurnAtMs: 100,
    transcriptPath: `/${sessionId}.jsonl`,
    health: SessionHealth.Unknown,
    healthReason: "",
    ...overrides,
  };
}

const everythingPresent = { isTranscriptPresent: () => true, isClaudeListed: true };

describe("mergeRegister", () => {
  it("keeps a session this tick no longer lists, as out of memory with no turn", () => {
    const previous = { entries: [entryOf("gone", { turnStatus: ClaudeTurnStatus.Busy, memoryBytes: 5, backgroundTaskCount: 1, isRemoteControlLinked: true })], dismissedAtTurnMs: {}, accountUsage: [] };
    const merged = mergeRegister(previous, [entryOf("here")], everythingPresent);
    expect(merged.entries.map((entry) => entry.sessionId).sort()).toEqual(["gone", "here"]);
    const gone = merged.entries.find((entry) => entry.sessionId === "gone");
    expect(gone?.isInMemory).toBe(false);
    expect([gone?.turnStatus, gone?.memoryBytes, gone?.backgroundTaskCount, gone?.isRemoteControlLinked]).toEqual([undefined, undefined, undefined, false]);
  });

  it("leaves Claude entries as they were when Claude could not list its sessions", () => {
    const previous = { entries: [entryOf("kept")], dismissedAtTurnMs: {}, accountUsage: [] };
    expect(mergeRegister(previous, [], { ...everythingPresent, isClaudeListed: false }).entries).toEqual(previous.entries);
  });

  it("drops a session once its transcript is gone", () => {
    const previous = { entries: [entryOf("gone")], dismissedAtTurnMs: {}, accountUsage: [] };
    expect(mergeRegister(previous, [], { ...everythingPresent, isTranscriptPresent: () => false }).entries).toEqual([]);
  });

  it("hides a dismissed session until it takes a new turn", () => {
    const previous = { entries: [], dismissedAtTurnMs: { quiet: 100 }, accountUsage: [] };
    expect(mergeRegister(previous, [entryOf("quiet")], everythingPresent).entries).toEqual([]);
    const returned = mergeRegister(previous, [entryOf("quiet", { lastTurnAtMs: 101 })], everythingPresent);
    expect(returned.entries).toHaveLength(1);
    expect(returned.dismissedAtTurnMs).toEqual({});
  });
});

describe("the register file", () => {
  it("round-trips, reads as empty when missing, and records a dismissal", () => {
    const watchDir = join(makeTempDir("register"), "watch");
    expect(readRegister(watchDir)).toEqual({ entries: [], dismissedAtTurnMs: {}, accountUsage: [] });
    writeRegister(watchDir, { entries: [entryOf("aaaa1111-0000")], dismissedAtTurnMs: {}, accountUsage: [] });
    expect(dismissSession(watchDir, "nope1234")).toBe(false);
    expect(dismissSession(watchDir, "aaaa1111")).toBe(true);
    expect(readRegister(watchDir)).toEqual({ entries: [], dismissedAtTurnMs: { "aaaa1111-0000": 100 }, accountUsage: [] });
  });
});
