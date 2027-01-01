import { rmSync } from "fs";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { watchParkCommand, watchSessionsCommand } from "../../cli/watch-session-commands.js";
import { readRegister, writeRegister } from "../../watch/register/register-store.js";
import { SessionHealth, type SessionRegisterEntry } from "../../watch/register/types.js";
import { WorkSessionAgent } from "../../watch/types.js";
import { makeTempDir } from "../watch/fixtures.js";

let homeDir: string;
let watchDir: string;
let stdout: string;
let stderr: string;

const entry: SessionRegisterEntry = {
  agent: WorkSessionAgent.Claude,
  sessionId: "6f573971-0000-4000-8000-000000000001",
  shortId: "6f573971",
  name: "csv export",
  lastTurnAtMs: 1_000,
  watchers: [],
  isParked: false,
  health: SessionHealth.Slacking,
  healthReason: "work left",
};

beforeEach(() => {
  homeDir = makeTempDir("watch-sessions-home");
  watchDir = join(homeDir, ".muggle-ai", "watch");
  vi.stubEnv("HOME", homeDir);
  vi.stubEnv("USERPROFILE", homeDir);
  vi.stubEnv("CLAUDE_CONFIG_DIR", "");
  vi.stubEnv("CODEX_HOME", "");
  stdout = "";
  stderr = "";
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout += String(chunk);
    return true;
  });
  vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr += String(chunk);
    return true;
  });
  process.exitCode = undefined;
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  process.exitCode = undefined;
  rmSync(homeDir, { recursive: true, force: true });
});

describe("muggle watch park", () => {
  it("asks for a session or --finished, never both", () => {
    watchParkCommand([], {});
    expect(stderr).toContain("name a session or pass --finished");
    stderr = "";
    watchParkCommand(["6f573971"], { finished: true });
    expect(stderr).toContain("name a session or pass --finished");
    expect(process.exitCode).toBe(1);
  });

  it("says so when no finished session has sat idle for a day", () => {
    writeRegister(watchDir, { entries: [entry], dismissedAtTurnMs: {}, accountUsage: [] });
    watchParkCommand([], { finished: true });
    expect(stdout).toContain("no finished session has been idle for a day");
  });
});

describe("muggle watch sessions", () => {
  it("says so when no pass has recorded a session", () => {
    watchSessionsCommand({});
    expect(stdout).toContain("no sessions recorded yet");
  });

  it("prints the register as text and as JSON", () => {
    writeRegister(watchDir, { entries: [entry], dismissedAtTurnMs: {}, accountUsage: [] });
    watchSessionsCommand({});
    expect(stdout).toContain("1 slacking");
    expect(stdout).toContain("csv export");
    stdout = "";
    watchSessionsCommand({ json: true });
    expect(JSON.parse(stdout).entries[0]).toMatchObject({ sessionId: entry.sessionId, health: "slacking" });
  });

  it("dismisses one session and refuses an unknown one", () => {
    writeRegister(watchDir, { entries: [entry], dismissedAtTurnMs: {}, accountUsage: [] });
    watchSessionsCommand({ dismiss: "6f573971" });
    expect(readRegister(watchDir).entries).toEqual([]);
    expect(stdout).toContain("until its next turn");
    watchSessionsCommand({ dismiss: "deadbeef" });
    expect(stderr).toContain("no session deadbeef");
    expect(process.exitCode).toBe(1);
  });
});
