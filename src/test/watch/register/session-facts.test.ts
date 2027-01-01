import { mkdirSync, writeFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import { readClaudeJobActivity } from "../../../watch/claude-jobs.js";
import { readLastTurnAtMs } from "../../../watch/claude-transcripts.js";
import { TRANSCRIPT_TAIL_BYTES } from "../../../watch/constants.js";
import { buildSessionEntry, processTreeMemoryBytes } from "../../../watch/register/session-facts.js";
import { ClaudeJobState, ClaudeProcessStatus, ClaudeSessionKind, ClaudeTurnStatus, WatcherLiveness, WorkSessionAgent, type ProcessTableEntry } from "../../../watch/types.js";
import { makeTempDir } from "../fixtures.js";

const TURN_AT = "2026-12-29T05:39:07.450Z";

function writeJob(state: Record<string, unknown>): string {
  const jobsDir = makeTempDir("register-jobs");
  mkdirSync(join(jobsDir, "18d3b618"));
  writeFileSync(join(jobsDir, "18d3b618", "state.json"), JSON.stringify(state));
  return jobsDir;
}

function writeTranscript(entries: unknown[]): string {
  const transcriptPath = join(makeTempDir("register-transcript"), "s.jsonl");
  writeFileSync(transcriptPath, entries.map((entry) => `${JSON.stringify(entry)}\n`).join(""));
  return transcriptPath;
}

function processEntry(pid: number, parentPid: number, memoryBytes?: number): ProcessTableEntry {
  return { pid: pid, parentPid: parentPid, executableName: "node", commandLine: "", memoryBytes: memoryBytes };
}

describe("readClaudeJobActivity", () => {
  it("reads the next step, running work, self-wake, account and branch Claude records", () => {
    const jobsDir = writeJob({
      state: "working",
      detail: "start Key Vault build",
      inFlight: { tasks: 2 },
      selfWake: true,
      bridgeOwnerAccountUuid: "a1",
      worktreeBranch: "b",
      sessionId: "18d3b618-174f",
    });
    expect(readClaudeJobActivity(jobsDir, "18d3b618")).toMatchObject({
      declaredState: ClaudeJobState.Working,
      nextStep: "start Key Vault build",
      backgroundTaskCount: 2,
      isSelfWaking: true,
      accountId: "a1",
      branch: "b",
      sessionId: "18d3b618-174f",
    });
  });

  it("reads a job waiting on the user as blocked, though its state still says working", () => {
    expect(readClaudeJobActivity(writeJob({ state: "working", tempo: "blocked" }), "18d3b618")?.declaredState).toBe(ClaudeJobState.Blocked);
  });

  it("leaves every fact a record lacks undefined", () => {
    expect(readClaudeJobActivity(writeJob({}), "18d3b618")).toEqual({});
    expect(readClaudeJobActivity(writeJob({}), "absent00")).toBeUndefined();
  });
});

describe("readLastTurnAtMs", () => {
  it("takes the last main-thread turn, past what Claude writes after it", () => {
    const transcriptPath = writeTranscript([
      { type: "user", timestamp: "2026-12-29T05:38:00.000Z" },
      { type: "assistant", timestamp: TURN_AT },
      { type: "user", isMeta: true, timestamp: "2026-12-30T01:00:00.000Z" },
      { type: "assistant", isSidechain: true, timestamp: "2026-12-30T02:00:00.000Z" },
      { type: "system", subtype: "away_summary", timestamp: "2026-12-30T03:00:00.000Z" },
      { type: "custom-title", customTitle: "x" },
    ]);
    expect(readLastTurnAtMs(transcriptPath)).toBe(Date.parse(TURN_AT));
  });

  it("is unknown when the last line outgrows the tail window, or the file is gone", () => {
    const transcriptPath = writeTranscript([
      { type: "assistant", timestamp: TURN_AT },
      { type: "user", timestamp: TURN_AT, text: "x".repeat(TRANSCRIPT_TAIL_BYTES + 1) },
    ]);
    expect(readLastTurnAtMs(transcriptPath)).toBeUndefined();
    expect(readLastTurnAtMs(`${transcriptPath}.gone`)).toBeUndefined();
  });
});

describe("processTreeMemoryBytes", () => {
  it("sums a process and everything under it", () => {
    const table = [processEntry(10, 1, 100), processEntry(11, 10, 20), processEntry(12, 11, 3), processEntry(13, 1, 999)];
    expect(processTreeMemoryBytes(table, 10)).toBe(123);
  });

  it("survives a parent loop and reports nothing for an unlisted or unmeasured process", () => {
    expect(processTreeMemoryBytes([processEntry(10, 11, 1), processEntry(11, 10, 2)], 10)).toBe(3);
    expect(processTreeMemoryBytes([processEntry(10, 1, 1)], 99)).toBeUndefined();
    expect(processTreeMemoryBytes([processEntry(10, 1)], 10)).toBeUndefined();
  });
});

describe("buildSessionEntry", () => {
  const session = { agent: WorkSessionAgent.Claude, sessionId: "18d3b618-174f", shortId: "18d3b618", kind: ClaudeSessionKind.Background };

  it("joins a live session's own facts with its job record, transcript and watchers", () => {
    const entry = buildSessionEntry(
      { ...session, pid: 10, turnStatus: ClaudeTurnStatus.Idle, remoteControlSessionId: "rc", jobState: ClaudeJobState.Done },
      {
        activity: { declaredState: ClaudeJobState.Working, nextStep: "go" },
        transcript: { path: "/t.jsonl", sizeBytes: 9, lastTurnAtMs: 5 },
        watchers: [{ prUrl: "https://github.com/o/r/pull/1", liveness: WatcherLiveness.Polling, isHeardByService: true }],
        memoryBytes: 123,
        isHeldAsParked: false,
      },
    );
    expect(entry).toMatchObject({
      isInMemory: true,
      isRemoteControlLinked: true,
      declaredState: ClaudeJobState.Done,
      nextStep: "go",
      lastTurnAtMs: 5,
      transcriptPath: "/t.jsonl",
      transcriptBytes: 9,
      memoryBytes: 123,
      isParked: false,
    });
    expect(entry.watchers).toHaveLength(1);
  });

  it("reads an offline kept-down session as parked and a Codex session's memory as unknown", () => {
    expect(buildSessionEntry(session, { watchers: [], isHeldAsParked: true })).toMatchObject({ isInMemory: false, isParked: true });
    const codexEntry = buildSessionEntry({ agent: WorkSessionAgent.Codex, sessionId: "c1" }, { watchers: [], isHeldAsParked: false });
    expect(codexEntry.isInMemory).toBeUndefined();
    expect(codexEntry.isRemoteControlLinked).toBeUndefined();
  });

  it("takes no state from a job Claude has not classified, whatever its listing says", () => {
    const listed = { ...session, pid: 10, jobState: ClaudeJobState.Working };
    expect(buildSessionEntry(listed, { activity: { nextStep: undefined }, watchers: [], isHeldAsParked: false }).declaredState).toBeUndefined();
    expect(buildSessionEntry(listed, { watchers: [], isHeldAsParked: false }).declaredState).toBe(ClaudeJobState.Working);
  });

  it("reads a finished turn with a background command still running as between turns", () => {
    const entry = buildSessionEntry({ ...session, pid: 10, turnStatus: ClaudeTurnStatus.Busy, processStatus: ClaudeProcessStatus.Shell }, { watchers: [], isHeldAsParked: false });
    expect([entry.turnStatus, entry.backgroundTaskCount]).toEqual([ClaudeTurnStatus.Idle, 1]);
  });
});
