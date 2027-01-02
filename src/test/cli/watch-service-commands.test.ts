import { readFileSync, rmSync } from "fs";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeTempDir } from "../watch/fixtures.js";

vi.mock("../../watch/install-service.js", () => ({
  createDefaultWatchServiceInstallDeps: () => ({}),
  findInstalledScheduler: () => undefined,
}));

import { watchAuditCommand, watchHoldCommand, watchReleaseCommand } from "../../cli/watch-service-commands.js";

let homeDir: string;
let stdout: string;
let stderr: string;

beforeEach(() => {
  homeDir = makeTempDir("watch-cli-home");
  // The commands resolve every path from the home dir, so a temp home keeps them off the machine's own state.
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

describe("muggle watch hold / release", () => {
  it("keeps a session down and releases it, logging both as CLI events", () => {
    watchHoldCommand("6f573971");
    watchHoldCommand("6f573971");
    watchReleaseCommand("6f573971");
    watchReleaseCommand("6f573971");
    expect(stdout).toBe(
      "muggle watch: 6f573971 is kept down\nmuggle watch: 6f573971 was kept down already\nmuggle watch: 6f573971 released\nmuggle watch: 6f573971 was not kept down\n",
    );
    const events = readFileSync(join(homeDir, ".muggle-ai", "watch", "events.jsonl"), "utf-8").trim().split("\n").map((line) => JSON.parse(line));
    expect(events.map((event) => [event.kind, event.source])).toEqual([
      ["session-held", "cli"],
      ["session-released", "cli"],
    ]);
  });

  it("refuses a reference shorter than a short id", () => {
    watchHoldCommand("6f5");
    expect(stderr).toContain("8-character short id");
    expect(process.exitCode).toBe(1);
  });
});

describe("muggle watch audit", () => {
  it("prints the roots under the home dir, the programs and the confinement table", () => {
    watchAuditCommand({});
    expect(stdout).toContain(join(homeDir, ".claude"));
    expect(stdout).toContain(join(homeDir, ".codex"));
    expect(stdout).toContain(join(homeDir, ".muggle-ai"));
    expect(stdout).toContain("Programs: claude, codex, gh");
    expect(stdout).toContain("code-guard");
  });

  it("prints JSON on request", () => {
    watchAuditCommand({ json: true });
    expect(JSON.parse(stdout).roots).toHaveLength(5);
  });
});
