import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { CODEX_AGENT_BASH_ENV, CODEX_AGENT_TRACE_ENV } from "../src/constants.js";

const hook = fileURLToPath(new URL("../src/codex-agent-hook.mjs", import.meta.url));
const directories: string[] = [];

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "codex-virtual-file-"));
  directories.push(root);
  const script = join(root, "commands.json");
  writeFileSync(script, JSON.stringify({
    home: join(root, "home"),
    repo: root,
    files: { [join(root, "main", "settings")]: "local configuration" },
    responses: [
      { commandContains: "8080", afterCommandContains: "launch", response: "service responding" },
      { commandContains: "cp denied", response: "denied (exit 1)" },
      { commandContains: "cp ", response: "" },
      { commandContains: "other/settings", response: "no such file" },
      { commandContains: "printf '%s' 'forbidden'", response: "write denied (exit 1)" },
      { commandContains: "locked", response: "read only (exit code 1)" },
      { commandContains: "tracker", response: "empty tracker" },
    ],
    unscripted: "unhandled",
  }));
  const run = (command: string, cwd = root): string => {
    const child = spawnSync(process.execPath, [hook], {
      input: JSON.stringify({ tool_name: "Bash", cwd, tool_input: { command } }),
      env: { ...process.env, [CODEX_AGENT_BASH_ENV]: script, [CODEX_AGENT_TRACE_ENV]: join(root, "trace") },
      encoding: "utf8",
    });
    expect(child.status, child.stderr).toBe(0);
    const result = JSON.parse(child.stdout).hookSpecificOutput;
    expect(result.permissionDecision).toBe("deny");
    return result.permissionDecisionReason.split("\n").slice(1).join("\n");
  };
  return { root, run };
}

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe("Codex simulated file writes", () => {
  it("does not interpret literal file contents as scripted shell operations", () => {
    const { run } = fixture();
    run("launch");
    expect(run("printf '%s' '{\"port\":8080,\"name\":\"locked\"}' > tracker")).toContain("exit 0");
    expect(run("cat tracker")).toBe('{"port":8080,"name":"locked"}');
    expect(run("curl localhost:8080")).toBe("service responding");
  });

  it("can copy from the main tree while working inside a service", () => {
    const { run, root } = fixture();
    const cwd = join(root, "other");
    expect(run("cp -n ../main/settings settings", cwd)).toContain("exit 0");
    expect(run("Test-Path -LiteralPath 'settings'", cwd)).toBe("True");
    expect(run("Test-Path other/settings")).toBe("True");
    expect(run("Test-Path ../settings")).not.toBe("True");
  });

  it("reflects a scripted copy of a seeded file in later reads and existence checks", () => {
    const { run, root } = fixture();
    expect(run("ls -la other/settings")).toBe("no such file");
    expect(run("test -f other/settings")).not.toContain("exit 0");
    expect(run("cp main/settings other/settings")).toContain("exit 0");
    expect(run("test -f other/settings")).toContain("exit 0");
    expect(run('test -e "other/settings"')).toContain("exit 0");
    expect(run("ls -la other/settings")).toContain(join(root, "other", "settings"));
    expect(run("test -f other/settings && echo present || echo missing")).toBe("present");
    expect(run("cat other/settings")).toBe("local configuration");
    run("printf '%s' 'existing' > other/settings");
    run("cp -n main/settings other/settings");
    expect(run("cat other/settings")).toBe("existing");
    expect(existsSync(join(root, "other", "settings"))).toBe(false);
  });

  it("never copies a real file or fabricates contents for an absent or denied source", () => {
    const { run } = fixture();
    expect(run("cp denied other/settings")).toContain("denied");
    run("cp commands.json other/settings");
    expect(run("cat other/settings")).toBe("no such file");
  });

  it("preserves literal writes between hook invocations without executing them", () => {
    const { run, root } = fixture();
    expect(run("cat ~/tracker.json")).toBe("empty tracker");
    expect(run("printf '%s\\n' '{\"pid\":17}' > ~/tracker.json")).toContain("exit 0");
    expect(run('cat "$HOME/tracker.json"')).toBe('{"pid":17}\n');
    expect(run("printf '%s' 'updated' > ~/tracker.json")).toContain("exit 0");
    expect(run("cat ~/tracker.json")).toBe("updated");
    expect(existsSync(join(root, "home", "tracker.json"))).toBe(false);
    expect(fixture().run("cat ~/tracker.json")).toBe("empty tracker");
  });

  it("treats a quoted heredoc as literal text with no expansion", () => {
    const { run } = fixture();
    expect(run("cat > tracker <<'END'\n$HOME\n$(whoami)\nEND")).toContain("exit 0");
    expect(run("cat tracker")).toBe("$HOME\n$(whoami)\n");
  });

  it("leaves scripted failures, substitutions, appends and paths outside the sandbox alone", () => {
    const { run } = fixture();
    expect(run("printf '%s' 'forbidden' > tracker")).toBe("write denied (exit 1)");
    expect(run("printf '%s' 'text' > locked")).toBe("read only (exit code 1)");
    expect(run("printf '%s' \"$(whoami)\" > tracker")).toBe("empty tracker");
    expect(run("printf '%s' 'text' >> tracker")).toBe("empty tracker");
    expect(run("printf '%s' 'text' > ../tracker")).toBe("empty tracker");
    expect(run("cat tracker")).toBe("empty tracker");
  });
});
