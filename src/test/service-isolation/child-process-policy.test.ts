import { readFileSync, rmSync } from "fs";
import { join } from "path";
import { afterEach, describe, expect, it } from "vitest";
import { isExecutableAllowed, normalizedExecutableName, scrubChildEnvironment } from "../../service-isolation/child-process-policy.js";
import { SERVICE_EXECUTABLE_ALLOWLIST } from "../../service-isolation/constants.js";
import { ExecutableNotAllowedError } from "../../service-isolation/executable-not-allowed-error.js";
import { createServiceCommandRunner } from "../../watch/isolation/isolation-runtime.js";
import { WatchEventKind } from "../../watch/types.js";
import { makeTempDir, makeWatchPaths, scriptedRunner, succeeded } from "../watch/fixtures.js";

const createdDirs: string[] = [];

afterEach(() => {
  for (const dir of createdDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("program allowlist", () => {
  it("names the programs the service starts and nothing else", () => {
    expect([...SERVICE_EXECUTABLE_ALLOWLIST]).toEqual(["claude", "codex", "gh", "bash", "powershell.exe", "where", "ps", "osascript", "notify-send"]);
  });

  it("compares a program by base name, case and Windows suffix aside", () => {
    expect(normalizedExecutableName("C:\\Program Files\\GitHub CLI\\GH.EXE")).toBe("gh");
    expect(isExecutableAllowed("C:\\Program Files\\Git\\bin\\bash.exe")).toBe(true);
    expect(isExecutableAllowed("/usr/local/bin/claude")).toBe(true);
    expect(isExecutableAllowed("claude.cmd")).toBe(true);
    expect(isExecutableAllowed("C:\\Program Files\\OpenAI\\codex.exe")).toBe(true);
    expect(isExecutableAllowed("codex-helper.exe")).toBe(false);
    for (const refused of ["schtasks.exe", "cmd.exe", "curl", "npm", "node", "rundll32.exe", "runas"]) {
      expect(isExecutableAllowed(refused)).toBe(false);
    }
  });
});

describe("scrubChildEnvironment", () => {
  it("keeps the search path, homes and agents' own variables and drops every other secret", () => {
    const scrubbed = scrubChildEnvironment({
      PATH: "/bin",
      HOME: "/home/me",
      USERPROFILE: "C:\\Users\\me",
      CLAUDE_CONFIG_DIR: "/alt/claude",
      ANTHROPIC_API_KEY: "sk-ant",
      GH_TOKEN: "gho_x",
      CODEX_HOME: "/alt/codex",
      MUGGLE_RUNTIME_TARGET: "production",
      AWS_SECRET_ACCESS_KEY: "aws",
      AZURE_CLIENT_SECRET: "azure",
      SSH_AUTH_SOCK: "/tmp/agent.sock",
      NPM_TOKEN: "npm",
      OPENAI_API_KEY: "openai",
    });
    expect(Object.keys(scrubbed).sort()).toEqual(
      ["ANTHROPIC_API_KEY", "CLAUDE_CONFIG_DIR", "CODEX_HOME", "GH_TOKEN", "HOME", "MUGGLE_RUNTIME_TARGET", "PATH", "USERPROFILE"].sort(),
    );
  });
});

describe("createServiceCommandRunner", () => {
  it("runs an allowed program from the Muggle data dir with the trimmed environment", () => {
    const root = makeTempDir("child-policy");
    createdDirs.push(root);
    const paths = makeWatchPaths(root);
    const base = scriptedRunner(() => succeeded("[]"));
    const runCommand = createServiceCommandRunner(base.runCommand, paths, { PATH: "/bin", AWS_SECRET_ACCESS_KEY: "aws" });
    runCommand("claude", ["agents", "--json"]);
    runCommand("gh", ["pr", "view"], { cwd: join(root, "repo") });
    expect(base.calls[0].options?.cwd).toBe(paths.muggleDataDir);
    expect(base.calls[0].options?.env).toEqual({ PATH: "/bin" });
    expect(base.calls[1].options?.cwd).toBe(join(root, "repo"));
  });

  it("refuses a program off the allowlist with a typed error and logs it to the ledger", () => {
    const root = makeTempDir("child-policy");
    createdDirs.push(root);
    const paths = makeWatchPaths(root);
    const base = scriptedRunner(() => succeeded(""));
    const runCommand = createServiceCommandRunner(base.runCommand, paths, {});
    expect(() => runCommand("curl", ["https://example.com"])).toThrow(ExecutableNotAllowedError);
    expect(base.calls).toEqual([]);
    const events = readFileSync(join(paths.watchDir, "events.jsonl"), "utf-8").trim().split("\n").map((line) => JSON.parse(line));
    expect(events).toEqual([expect.objectContaining({ kind: WatchEventKind.ExecutableRefused, subject: "curl", source: "tick" })]);
  });
});
