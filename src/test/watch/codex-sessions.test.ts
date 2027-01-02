import { mkdirSync, utimesSync, writeFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import { activeCodexSessionsOf, canWakeCodexOwner, listCodexSessions } from "../../watch/codex-sessions.js";
import { resolveCodexExecutable } from "../../watch/codex-executable.js";
import { ClaudeTurnStatus } from "../../watch/types.js";
import { makeTempDir } from "./fixtures.js";

const NOW_MS = Date.parse("2026-12-31T12:00:00Z");
const DAY_MS = 24 * 3_600_000;
const SESSION_A = "01a2b6c5-ca84-7603-8d95-1bd6093dd2ef";
const SESSION_B = "01a2bed7-93e5-7891-a36c-dcc89192657c";

function writeRollout(sessionsDir: string, dayPath: string, fileId: string, ageMs: number, lines: unknown[]): string {
  const dayDir = join(sessionsDir, ...dayPath.split("/"));
  mkdirSync(dayDir, { recursive: true });
  const rolloutPath = join(dayDir, `rollout-2026-12-28T14-48-48-${fileId}.jsonl`);
  writeFileSync(rolloutPath, lines.map((line) => `${JSON.stringify(line)}\n`).join(""));
  utimesSync(rolloutPath, (NOW_MS - ageMs) / 1000, (NOW_MS - ageMs) / 1000);
  return rolloutPath;
}

function metaOf(id: string, sessionId: string = id): unknown {
  return { type: "session_meta", payload: { id: id, session_id: sessionId, cwd: "C:\\repo", creator_account_id: "acct" } };
}

const turnEvent = (type: string): unknown => ({ type: "event_msg", payload: { type: type } });

describe("listCodexSessions", () => {
  it("refuses a stale turn snapshot or mismatching owner identity before launching", () => {
    const dir = makeTempDir("codex-owner");
    const meta = { type: "session_meta", payload: { id: SESSION_A, cwd: dir } };
    const path = writeRollout(dir, "2026/12/28", SESSION_A, 60_000, [meta, turnEvent("task_complete")]);
    const record = listCodexSessions(dir, NOW_MS)[0];
    expect(canWakeCodexOwner(record)).toBe(true);
    expect(canWakeCodexOwner({ ...record, sessionId: SESSION_B })).toBe(false);
    writeFileSync(path, JSON.stringify(turnEvent("task_started")), { flag: "a" });
    expect(canWakeCodexOwner(record)).toBe(false);
  });

  it("prefers a native Windows executable and never executes a shim through a shell", () => {
    const env = { PATH: ".;C:\\Program Files\\Codex", APPDATA: "C:\\User\\AppData" };
    expect(resolveCodexExecutable("win32", env, "x64", () => true)).toBe("C:\\Program Files\\Codex\\codex.exe");
    expect(resolveCodexExecutable("win32", env, "x64", (path) => path.includes("vendor"))).toContain("vendor\\x86_64-pc-windows-msvc\\bin\\codex.exe");
    expect(resolveCodexExecutable("win32", env, "x64", (path) => path.endsWith(".cmd"))).toBeUndefined();
  });

  it("names a session by its own record, not by the file's last id", () => {
    const sessionsDir = makeTempDir("codex");
    const rolloutPath = writeRollout(sessionsDir, "2026/12/28", `${SESSION_A}_${SESSION_B}`, 60_000, [metaOf(SESSION_A)]);
    expect(listCodexSessions(sessionsDir, NOW_MS)).toMatchObject([{ sessionId: SESSION_A, cwd: "C:\\repo", accountId: "acct", rolloutPath: rolloutPath }]);
  });

  it("falls back to the file's first id when the record cannot be read", () => {
    const sessionsDir = makeTempDir("codex");
    writeRollout(sessionsDir, "2026/12/28", `${SESSION_A}_${SESSION_B}`, 60_000, [{}]);
    expect(listCodexSessions(sessionsDir, NOW_MS).map((session) => session.sessionId)).toEqual([SESSION_A]);
  });

  it("lists a session spread over two files once, at its newest", () => {
    const sessionsDir = makeTempDir("codex");
    writeRollout(sessionsDir, "2026/12/27", SESSION_A, DAY_MS, [metaOf(SESSION_A)]);
    writeRollout(sessionsDir, "2026/12/28", `${SESSION_A}_${SESSION_B}`, 60_000, [metaOf(SESSION_A)]);
    const sessions = listCodexSessions(sessionsDir, NOW_MS);
    expect(sessions.map((session) => [session.sessionId, session.lastActivityAtMs])).toEqual([[SESSION_A, NOW_MS - 60_000]]);
  });

  it("leaves out a helper run filed under its parent session", () => {
    const sessionsDir = makeTempDir("codex");
    writeRollout(sessionsDir, "2026/12/28", SESSION_B, 60_000, [metaOf(SESSION_B, SESSION_A)]);
    expect(listCodexSessions(sessionsDir, NOW_MS)).toEqual([]);
  });

  it("lists a quiet session, and one still written from a day dir weeks back", () => {
    const sessionsDir = makeTempDir("codex");
    writeRollout(sessionsDir, "2026/12/28", SESSION_A, 3 * DAY_MS, [metaOf(SESSION_A)]);
    for (let day = 10; day < 20; day++) mkdirSync(join(sessionsDir, "2026", "12", String(day)), { recursive: true });
    writeRollout(sessionsDir, "2026/12/04", SESSION_B, 60_000, [metaOf(SESSION_B)]);
    const sessions = listCodexSessions(sessionsDir, NOW_MS);
    expect(sessions.map((session) => session.sessionId).sort()).toEqual([SESSION_A, SESSION_B].sort());
    expect(activeCodexSessionsOf(sessions, NOW_MS).map((session) => session.sessionId)).toEqual([SESSION_B]);
  });

  it("tells a turn in flight from one that finished", () => {
    const sessionsDir = makeTempDir("codex");
    writeRollout(sessionsDir, "2026/12/28", SESSION_A, 60_000, [metaOf(SESSION_A), turnEvent("task_complete"), turnEvent("task_started"), turnEvent("token_count")]);
    writeRollout(sessionsDir, "2026/12/28", SESSION_B, 60_000, [metaOf(SESSION_B), turnEvent("task_started"), turnEvent("task_complete")]);
    const statusById = new Map(listCodexSessions(sessionsDir, NOW_MS).map((session) => [session.sessionId, session.turnStatus]));
    expect(statusById.get(SESSION_A)).toBe(ClaudeTurnStatus.Busy);
    expect(statusById.get(SESSION_B)).toBe(ClaudeTurnStatus.Idle);
  });

  it("reads the account usage the session last recorded", () => {
    const sessionsDir = makeTempDir("codex");
    const usageEvent = (usedPercent: number): unknown => ({
      type: "event_msg",
      payload: { type: "token_count", rate_limits: { limit_id: "codex", primary: { used_percent: usedPercent, window_minutes: 10080, resets_at: 1_799_199_495 }, secondary: null } },
    });
    writeRollout(sessionsDir, "2026/12/28", SESSION_A, 60_000, [metaOf(SESSION_A), usageEvent(12), usageEvent(49), turnEvent("task_complete")]);
    expect(listCodexSessions(sessionsDir, NOW_MS)[0].usageWindows).toEqual([{ name: "primary", usedPercent: 49, resetsAtMs: 1_799_199_495_000 }]);
  });
});
