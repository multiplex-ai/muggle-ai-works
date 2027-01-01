import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "fs";
import { spawnSync } from "child_process";
import { tmpdir } from "os";
import { dirname, join } from "path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { enforceHookChildProcessDeadline } from "../../hook-budget/childProcessBudget.js";
import { HOOK_CHILD_PROCESS_DEADLINE_MS } from "../../hook-budget/constants.js";
import { createDefaultLeakDeps } from "../../brain/leak/checkLeak.js";
import { findBrainLeak } from "../../guardrails/brainLeak.js";
import { connectFixtureBrain, createLeakingRepository, LEAKING_COMMANDS } from "./brain-leak-fixture.js";
import { commandsForSlot, loadHooksManifest } from "./footprint/footprint.js";
import { HookEvent } from "./footprint/types.js";
import { createHookHome, createStubProgramDirectory, pathWithDirectoryFirst, runGuardrailCli, writeGuardrailState, writeSessionSlotFiles } from "./hook-harness/hookHarness.js";
import { PLUGIN_SCRIPTS_DIR } from "./support/constants.js";
import { wrapperPayloadPrefilter } from "./support/wrapperPrefilter.js";

vi.setConfig({ testTimeout: 60_000 });

const GATE = "guardrail-brain-leak-gate.sh";
const payloadOf = (command: string, cwd = "/repo"): string =>
  JSON.stringify({ session_id: "s", cwd: cwd, tool_name: "Bash", tool_input: { command: command } });

describe("the brain gate reaches every command it refuses", () => {
  const manifest = loadHooksManifest();
  const prefilter = wrapperPayloadPrefilter(GATE);

  it.each(LEAKING_COMMANDS)("%s", (_label, command) => {
    expect(prefilter.test(payloadOf(command))).toBe(true);
    for (const toolName of ["Bash", "PowerShell"]) {
      const launched = commandsForSlot(manifest, { event: HookEvent.PreToolUse, toolName: toolName }, { tool_input: { command: command } });
      expect(launched.some((hook) => hook.command.includes(GATE))).toBe(true);
    }
  });

  it.each(["git status", "gh pr view 1", "git log -5 --oneline"])("stays in-shell for %s", (command) => {
    expect(prefilter.test(payloadOf(command))).toBe(false);
  });
});

describe.skipIf(process.platform === "win32")("the wrapper starts Node only with a knowledge base", () => {
  const NODE_RAN = "__STUB_NODE_RAN__";
  const binDir = createStubProgramDirectory("node", `printf '%s' '${NODE_RAN}'\n`);

  const fire = (seed: (dataDir: string) => void): string => {
    const home = createHookHome("gr-brain-");
    const dataDir = join(home, ".muggle-ai");
    mkdirSync(dataDir, { recursive: true });
    seed(dataDir);
    const run = spawnSync("bash", [join(PLUGIN_SCRIPTS_DIR, GATE)], {
      input: payloadOf("git push origin main"),
      encoding: "utf-8",
      env: { ...process.env, PATH: pathWithDirectoryFirst(binDir), CLAUDE_PLUGIN_ROOT: dirname(PLUGIN_SCRIPTS_DIR), HOME: home, USERPROFILE: home },
    });
    return run.stdout.trim();
  };
  const writeSetting = (text: string) => (dataDir: string): void => writeFileSync(join(dataDir, "brain.json"), text);

  it.each([
    ["nothing connected", (): void => undefined],
    ["skip for now", writeSetting('{\n  "version": 1,\n  "default": { "kind": "none" },\n  "repositories": {}\n}\n')],
  ])("not with %s", (_label, seed) => {
    expect(fire(seed)).toBe("{}");
  });

  it.each([
    ["a saved one", (dataDir: string): void => connectFixtureBrain(dirname(dataDir))],
    ["one remembered by its wording", (dataDir: string): void => void mkdirSync(join(dataDir, "brain-quotes"))],
    ["a damaged setting", writeSetting('{ "default": { "ki')],
  ])("with %s", (_label, seed) => {
    expect(fire(seed)).toContain(NODE_RAN);
  });
});

describe.skipIf(process.platform === "win32")("the brain gate as the host runs it", () => {
  let cwd: string;
  let home: string;
  let environment: NodeJS.ProcessEnv;

  beforeAll(() => {
    cwd = createLeakingRepository();
    home = createHookHome("gr-brain-");
    connectFixtureBrain(home);
    const binDir = mkdtempSync(join(tmpdir(), "gr-brain-hosts-"));
    writeFileSync(join(binDir, "gh"), '#!/usr/bin/env bash\ncase "$*" in *handbook*|*api/*|*acme/api*) echo private;; *) echo public;; esac\n');
    writeFileSync(join(binDir, "glab"), "#!/usr/bin/env bash\necho '{\"visibility\":\"public\"}'\n");
    for (const program of ["gh", "glab"]) chmodSync(join(binDir, program), 0o755);
    environment = { ...process.env, PATH: pathWithDirectoryFirst(binDir) };
  });

  const fire = (command: string): string =>
    runGuardrailCli({ home: home, env: environment, cliArgs: ["brain-leak-gate"], stdin: payloadOf(command, cwd) }).stdout;

  it.each(LEAKING_COMMANDS)("denies %s", (_label, command) => {
    const answer = JSON.parse(fire(command)) as { hookSpecificOutput: { permissionDecision: string; permissionDecisionReason: string } };
    expect(answer.hookSpecificOutput.permissionDecision).toBe("deny");
    expect(answer.hookSpecificOutput.permissionDecisionReason).toContain("acme/handbook");
  });

  it("says nothing about ordinary text", () => {
    expect(fire("gh pr create --title Export --body-file safe.md")).toBe("{}");
  });
});

describe("a hook out of time", () => {
  it("refuses a push and names the check without a limit", () => {
    const home = createHookHome("gr-brain-");
    connectFixtureBrain(home);
    // Last in the file: the deadline holds for the rest of this process.
    enforceHookChildProcessDeadline(Date.now() - HOOK_CHILD_PROCESS_DEADLINE_MS);
    const refusal = findBrainLeak(
      { cwd: createLeakingRepository(), tool_name: "Bash", tool_input: { command: "git push origin main" } },
      { ...createDefaultLeakDeps(), dataDir: join(home, ".muggle-ai"), homeDirectory: home },
    );
    expect(refusal).toContain("muggle brain check --push");
  });
});

describe("the build gate around a design waiting in a folder", () => {
  it("is quiet while it waits, and back once it is approved", () => {
    const home = createHookHome("gr-brain-");
    writeGuardrailState(home, { sessionId: "s", prsHandled: [], muggleBuildEntered: true });
    const turnEnd = (designValue: string): string => {
      writeSessionSlotFiles(home, "refunds", {
        "owner.json": JSON.stringify({ session_id: "s" }),
        "state.md": `# Refunds\n\nDesign: ${designValue}\n`,
      });
      return runGuardrailCli({ home: home, cliArgs: ["build-followthrough-gate"], stdin: JSON.stringify({ session_id: "s", cwd: "/repo" }) }).stdout;
    };
    expect(turnEnd("pending — brain approval")).toBe("{}");
    expect((JSON.parse(turnEnd("finalized — approved in the brain")) as { decision: string }).decision).toBe("block");
  });
});
