import { spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { fileURLToPath } from "url";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { getTasteProfilePath } from "../../../packages/mcps/src/shared/taste-profile/taste-paths.js";
import { TASTE_CHECK_CODEX_RUN_INSTRUCTION, TASTE_LAST_ARGUMENT_OUTPUT_PROGRAMS } from "../../taste-check/constants.js";
import { TasteArtifactSource } from "../../taste-check/types.js";
import { createSpawnShimDirectory, toBashPathArg } from "../guardrails/footprint/footprint.js";
import { writeFixtureTasteProfile } from "./taste-check-fixture.js";

// Each case spawns bash, and some a Node child of it.
vi.setConfig({ testTimeout: 120_000 });

const PLUGIN_ROOT = fileURLToPath(new URL("../../../plugin", import.meta.url));
// Bash finds a script's siblings by cutting its path at the last slash, so the path is given with forward slashes.
const SCRIPTS = path.join(PLUGIN_ROOT, "scripts").replace(/\\/g, "/");
const SESSION_ID = "recorder-session";

function createHome(isTasteStored = true): { home: string; checkDir: string; repoDir: string } {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "taste-recorder-"));
  const repoDir = path.join(home, "repo");
  fs.mkdirSync(path.join(home, ".muggle-ai"), { recursive: true });
  fs.mkdirSync(repoDir, { recursive: true });
  if (isTasteStored) writeFixtureTasteProfile(path.join(home, ".muggle-ai"));
  return { home: home, checkDir: path.join(home, ".muggle-ai", "taste-check"), repoDir: repoDir };
}

function runHook(home: string, scriptArgs: string[], payload: Record<string, unknown>, env: Record<string, string> = {}): string {
  const hookRun = spawnSync("bash", scriptArgs.map((scriptArg, argIndex) => (argIndex === 0 ? `${SCRIPTS}/${scriptArg}` : scriptArg)), {
    input: JSON.stringify(payload),
    encoding: "utf-8",
    env: { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_PLUGIN_ROOT: PLUGIN_ROOT, ...env },
    windowsHide: true,
  });
  return (hookRun.stdout ?? "").trim();
}

// PATH holds only the footprint harness's logging shims, so every program the hook starts lands in the log; the bash
// that runs the script is the hook's own launch and is left out.
function listHookSpawns(home: string, shimDirectory: string, scriptArgs: string[], payload: Record<string, unknown>, env: Record<string, string> = {}): string[] {
  const spawnLog = path.join(home, `spawns-${scriptArgs.join("-")}.log`);
  fs.rmSync(spawnLog, { force: true });
  spawnSync("bash", ["-c", `PATH='${toBashPathArg(shimDirectory)}'; exec bash "$0" "$@"`, `${SCRIPTS}/${scriptArgs[0]}`, ...scriptArgs.slice(1)], {
    input: JSON.stringify(payload),
    encoding: "utf-8",
    env: { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_PLUGIN_ROOT: PLUGIN_ROOT, FOOTPRINT_SPAWN_LOG: toBashPathArg(spawnLog), ...env },
    windowsHide: true,
  });
  const spawnedPrograms = fs.existsSync(spawnLog) ? fs.readFileSync(spawnLog, "utf-8").split("\n").filter((program) => program) : [];
  return spawnedPrograms[0] === "bash" ? spawnedPrograms.slice(1) : spawnedPrograms;
}

function readJournal(checkDir: string): Record<string, unknown>[] {
  const journalPath = path.join(checkDir, `${SESSION_ID}.events.jsonl`);
  if (!fs.existsSync(journalPath)) return [];
  return fs
    .readFileSync(journalPath, "utf-8")
    .split("\n")
    .filter((journalLine) => journalLine)
    .map((journalLine) => JSON.parse(journalLine) as Record<string, unknown>);
}

const shellResult = (repoDir: string, command: string, stdout = ""): Record<string, unknown> => ({
  session_id: SESSION_ID,
  cwd: repoDir,
  hook_event_name: "PostToolUse",
  tool_name: "Bash",
  tool_use_id: `toolu_${command.length}`,
  tool_input: { command: command },
  tool_response: { stdout: stdout, stderr: "", interrupted: false },
});

const stopPayload = (repoDir: string): Record<string, unknown> => ({
  session_id: SESSION_ID,
  cwd: repoDir,
  hook_event_name: "Stop",
  stop_hook_active: false,
  last_assistant_message: "Done.",
});

const writePayload = (repoDir: string): Record<string, unknown> => ({
  session_id: SESSION_ID,
  cwd: repoDir,
  hook_event_name: "PostToolUse",
  tool_name: "Write",
  tool_use_id: "toolu_write",
  tool_input: { file_path: path.join(repoDir, "src", "export.ts"), content: "export const rows = [];" },
});

describe("the artifact recorder hook", () => {
  it("journals a file tool's touch as valid JSON and marks a check due", () => {
    const { home, checkDir, repoDir } = createHome();
    const filePath = path.join(repoDir, "docs", "design.md");

    const hookOutput = runHook(home, ["guardrail-taste-artifact.sh"], {
      session_id: SESSION_ID,
      cwd: repoDir,
      tool_name: "Write",
      tool_use_id: "toolu_write",
      tool_input: { file_path: filePath, content: "# Design" },
    });

    expect(JSON.parse(hookOutput)).toEqual({});
    expect(readJournal(checkDir)).toEqual([
      expect.objectContaining({ source: TasteArtifactSource.FileTool, path: filePath, cwd: repoDir, toolUseId: "toolu_write" }),
    ]);
    expect(fs.existsSync(path.join(checkDir, `${SESSION_ID}.pending`))).toBe(true);
    expect(fs.existsSync(path.join(checkDir, `${SESSION_ID}.touched`, "md"))).toBe(true);
  });

  it("journals a command that writes a file or publishes text, and nothing for one that does neither", () => {
    const { home, checkDir, repoDir } = createHome();
    const writeCommand = "cat > docs/plan.md <<'EOF'\n# Plan \"quoted\"\nEOF";
    const publishCommand = 'gh pr create --title "Add export" --body "Exports rows."';

    runHook(home, ["guardrail-dispatch.sh", "guardrail-taste-artifact.sh"], shellResult(repoDir, "ls 2>/dev/null"));
    expect(readJournal(checkDir)).toEqual([]);

    runHook(home, ["guardrail-dispatch.sh", "guardrail-taste-artifact.sh"], shellResult(repoDir, writeCommand));
    runHook(home, ["guardrail-dispatch.sh", "guardrail-taste-artifact.sh"], shellResult(repoDir, publishCommand, "https://github.com/o/r/pull/7\n"));

    expect(readJournal(checkDir)).toEqual([
      expect.objectContaining({ source: TasteArtifactSource.Command, command: writeCommand }),
      expect.objectContaining({ source: TasteArtifactSource.Command, command: publishCommand, url: "https://github.com/o/r/pull/7" }),
    ]);
  });

  it("journals every renderer's command, whose output is its last argument", () => {
    const { home, checkDir, repoDir } = createHome();
    const renderCommands = TASTE_LAST_ARGUMENT_OUTPUT_PROGRAMS.map((program) => `${program} input.mov output/clip.mp4`);

    for (const renderCommand of renderCommands) {
      runHook(home, ["guardrail-dispatch.sh", "guardrail-taste-artifact.sh"], shellResult(repoDir, renderCommand));
    }

    expect(readJournal(checkDir).map((event) => event.command)).toEqual(renderCommands);
  });

  it("joins the findings a background check left to the next shell result", () => {
    const { home, checkDir, repoDir } = createHome();
    fs.mkdirSync(checkDir, { recursive: true });
    fs.writeFileSync(path.join(checkDir, `${SESSION_ID}.undelivered`), "Muggle artifact check: 1 taste violation stands");

    const hookOutput = runHook(home, ["guardrail-dispatch.sh", "guardrail-taste-artifact.sh"], shellResult(repoDir, "ls"));

    expect((JSON.parse(hookOutput) as { hookSpecificOutput: { additionalContext: string } }).hookSpecificOutput.additionalContext).toBe(
      "Muggle artifact check: 1 taste violation stands",
    );
    expect(fs.existsSync(path.join(checkDir, `${SESSION_ID}.undelivered`))).toBe(false);
  });
});

describe("the artifact check's turn-end gate", () => {
  it("leaves Claude Code's synchronous turn end to the companion", () => {
    const { home, checkDir, repoDir } = createHome();
    fs.mkdirSync(checkDir, { recursive: true });
    fs.writeFileSync(path.join(checkDir, `${SESSION_ID}.pending`), "");

    expect(runHook(home, ["guardrail-dispatch.sh", "guardrail-taste-check.sh"], stopPayload(repoDir))).toBe("{}");
  });

  it("asks Codex's agent to run the check while artifacts wait", () => {
    const { home, checkDir, repoDir } = createHome();
    fs.mkdirSync(checkDir, { recursive: true });
    fs.writeFileSync(path.join(checkDir, `${SESSION_ID}.pending`), "");

    const gateOutput = JSON.parse(
      runHook(home, ["guardrail-dispatch.sh", "guardrail-taste-check.sh"], stopPayload(repoDir), { MUGGLE_HOOK_HOST: "codex" }),
    ) as { decision?: string; reason?: string };

    expect(gateOutput.decision).toBe("block");
    expect(gateOutput.reason).toContain(TASTE_CHECK_CODEX_RUN_INSTRUCTION);
  });
});

describe("the artifact check with no taste stored", () => {
  let shimDirectory: string;
  beforeAll(() => {
    shimDirectory = createSpawnShimDirectory();
  });

  it("reads the profile where the taste store keeps it", () => {
    const profilePathFromHome = path.relative(os.homedir(), getTasteProfilePath()).split(path.sep).join("/");

    expect(fs.readFileSync(path.join(SCRIPTS, "guardrail-lib.sh"), "utf-8")).toContain(`$GUARDRAIL_HOME/${profilePathFromHome}`);
  });

  it("starts Node for a session's first file of a kind only while taste is stored", () => {
    const stored = createHome();
    const unstored = createHome(false);

    expect(listHookSpawns(stored.home, shimDirectory, ["guardrail-taste-artifact.sh"], writePayload(stored.repoDir))).toContain("node");
    expect(listHookSpawns(unstored.home, shimDirectory, ["guardrail-taste-artifact.sh"], writePayload(unstored.repoDir))).toEqual([]);
    expect(runHook(unstored.home, ["guardrail-taste-artifact.sh"], writePayload(unstored.repoDir))).toBe("{}");
    expect(readJournal(unstored.checkDir)).toEqual([]);
  });

  it("journals no shell command and starts nothing", () => {
    const { home, checkDir, repoDir } = createHome(false);
    const renderPayload = shellResult(repoDir, "ffmpeg -i input.mov output/clip.mp4");

    expect(listHookSpawns(home, shimDirectory, ["guardrail-dispatch.sh", "guardrail-taste-artifact.sh"], renderPayload)).toEqual([]);
    expect(readJournal(checkDir)).toEqual([]);
  });

  it("ends either host's turn in shell, with artifacts waiting", () => {
    const { home, checkDir, repoDir } = createHome(false);
    fs.mkdirSync(checkDir, { recursive: true });
    fs.writeFileSync(path.join(checkDir, `${SESSION_ID}.pending`), "");

    expect(listHookSpawns(home, shimDirectory, ["guardrail-rewake.sh", "guardrail-taste-check.sh"], stopPayload(repoDir))).toEqual([]);
    expect(
      listHookSpawns(home, shimDirectory, ["guardrail-dispatch.sh", "guardrail-taste-check.sh"], stopPayload(repoDir), { MUGGLE_HOOK_HOST: "codex" }),
    ).toEqual([]);
    expect(runHook(home, ["guardrail-dispatch.sh", "guardrail-taste-check.sh"], stopPayload(repoDir), { MUGGLE_HOOK_HOST: "codex" })).toBe("{}");
  });
});
