import { mkdirSync, writeFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import { observeRegister } from "../../../watch/register/observe-register.js";
import { ClaudeTurnStatus, WatcherLiveness, WorkSessionAgent, type WatchSlotAssessment, type WorkSession } from "../../../watch/types.js";
import { makeTempDir, makeWatchPaths } from "../fixtures.js";

const TURN_AT = "2026-12-29T05:39:07.450Z";

function writeClaudeHome(sessionIds: string[]) {
  const paths = makeWatchPaths(makeTempDir("register-tick"));
  mkdirSync(join(paths.claudeProjectsDir, "repo"), { recursive: true });
  for (const sessionId of sessionIds) {
    writeFileSync(join(paths.claudeProjectsDir, "repo", `${sessionId}.jsonl`), `${JSON.stringify({ type: "assistant", timestamp: TURN_AT })}\n`);
  }
  return paths;
}

const emptyRegister = { entries: [], dismissedAtTurnMs: {}, accountUsage: [] };
const liveSession: WorkSession = { agent: WorkSessionAgent.Claude, sessionId: "live-session-1", shortId: "live-ses", pid: 10, turnStatus: ClaudeTurnStatus.Idle };

describe("observeRegister", () => {
  it("joins live, offline and Codex sessions into one list", () => {
    const paths = writeClaudeHome(["live-session-1", "offline-session"]);
    mkdirSync(join(paths.claudeJobsDir, "offline0"), { recursive: true });
    writeFileSync(join(paths.claudeJobsDir, "offline0", "state.json"), JSON.stringify({ sessionId: "offline-session", name: "old work", state: "done" }));
    const assessment = {
      pr: { repo: "o/r", number: 1, url: "https://github.com/o/r/pull/1" },
      watcher: WatcherLiveness.Polling,
      isHeardByService: false,
      ownerSessionId: "live-session-1",
    } as WatchSlotAssessment;
    const register = observeRegister({
      paths: paths,
      claudeSessions: [liveSession],
      codexRecords: [{ agent: WorkSessionAgent.Codex, sessionId: "codex-1", lastActivityAtMs: 7, rolloutPath: "/r.jsonl", rolloutBytes: 3, accountId: "acct" }],
      processTable: [{ pid: 10, parentPid: 1, executableName: "claude", commandLine: "", memoryBytes: 50 }],
      assessments: [assessment],
      keptDownSessions: [],
      previous: emptyRegister,
      nowMs: Date.parse(TURN_AT),
    });
    const entryById = new Map(register.entries.map((entry) => [entry.sessionId, entry]));
    expect(entryById.get("live-session-1")).toMatchObject({ isInMemory: true, memoryBytes: 50, lastTurnAtMs: Date.parse(TURN_AT) });
    expect(entryById.get("live-session-1")?.watchers).toEqual([{ prUrl: assessment.pr.url, liveness: WatcherLiveness.Polling, isHeardByService: false }]);
    expect(entryById.get("offline-session")).toMatchObject({ shortId: "offline0", name: "old work", isInMemory: false });
    expect(entryById.get("codex-1")).toMatchObject({ lastTurnAtMs: 7, transcriptPath: "/r.jsonl", transcriptBytes: 3, accountId: "acct" });
  });

  it("does not read a session as offline when Claude could not list any", () => {
    const paths = writeClaudeHome(["live-session-1"]);
    mkdirSync(join(paths.claudeJobsDir, "live-ses"), { recursive: true });
    writeFileSync(join(paths.claudeJobsDir, "live-ses", "state.json"), JSON.stringify({ sessionId: "live-session-1" }));
    const register = observeRegister({
      paths: paths,
      claudeSessions: null,
      codexRecords: [],
      processTable: null,
      assessments: [],
      keptDownSessions: [],
      previous: emptyRegister,
      nowMs: Date.parse(TURN_AT),
    });
    expect(register.entries).toEqual([]);
  });
});
