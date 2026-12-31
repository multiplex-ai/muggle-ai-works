/** Makes a scenario's artifact the way an agent's session makes it, through the shipped recorder hooks. */

import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  RUN_SESSIONS_DIR_NAME,
  SCREENSHOT_DIR_RELATIVE_PATH,
  SCREENSHOT_FILE_EXTENSION,
} from "../../../packages/mcps/src/mcp/local/services/run-view/run-view-constants.js";
import { getTasteCheckSessionPaths } from "../../../src/taste-check/check-paths.js";
import { TasteArtifactCheckInputSchema } from "../../../src/taste-check/taste-check-tool-contract.js";
import { buildTasteCheckToolEvents } from "../../../src/taste-check/tool-events.js";
import { TasteCheckTrigger } from "../../../src/taste-check/types.js";
import {
  TASTE_EVAL_FILE_TOOL_NAME,
  TASTE_EVAL_HOOK_TIMEOUT_MS,
  TASTE_EVAL_LOCAL_RUN_ID,
  TASTE_EVAL_LOCAL_RUN_TOOL_NAME,
  TASTE_EVAL_SESSION_ID,
  TASTE_EVAL_SHELL_TOOL_NAME,
  TASTE_EVAL_TRIGGER_HOOK_SCRIPTS,
} from "./constants.js";
import {
  TasteEvalTrigger,
  type ITasteEvalArtifact,
  type ITasteEvalPicture,
  type ITasteEvalSandbox,
  type ITasteEvalTriggerOutcome,
  type TasteEvalPictureRenderer,
} from "./types.js";

const PLUGIN_ROOT = fileURLToPath(new URL("../../../plugin", import.meta.url));

// Bash finds a script's siblings by cutting its path at the last slash, so the path is given with forward slashes.
const HOOK_SCRIPTS_DIR = join(PLUGIN_ROOT, "scripts").replace(/\\/g, "/");

function writeArtifactFile(sandbox: ITasteEvalSandbox, artifact: ITasteEvalArtifact, renderPicture: TasteEvalPictureRenderer): string | undefined {
  if (!artifact.path) return undefined;
  const filePath = resolve(sandbox.repoDir, artifact.path);
  fs.mkdirSync(dirname(filePath), { recursive: true });
  if (artifact.picture) {
    renderPicture(artifact.picture, filePath);
  } else {
    fs.writeFileSync(filePath, artifact.text ?? "");
  }
  return filePath;
}

function writeRunScreens(sandbox: ITasteEvalSandbox, screens: readonly ITasteEvalPicture[], renderPicture: TasteEvalPictureRenderer): void {
  const screenshotDir = join(sandbox.dataDir, RUN_SESSIONS_DIR_NAME, TASTE_EVAL_LOCAL_RUN_ID, ...SCREENSHOT_DIR_RELATIVE_PATH.split("/"));
  fs.mkdirSync(screenshotDir, { recursive: true });
  screens.forEach((screen, screenIndex) => {
    renderPicture(screen, join(screenshotDir, `screen-${String(screenIndex + 1).padStart(3, "0")}${SCREENSHOT_FILE_EXTENSION}`));
  });
}

function buildHookPayload(sandbox: ITasteEvalSandbox, artifact: ITasteEvalArtifact, filePath: string | undefined): Record<string, unknown> {
  const common = { session_id: TASTE_EVAL_SESSION_ID, cwd: sandbox.repoDir, hook_event_name: "PostToolUse" };
  if (artifact.trigger === TasteEvalTrigger.FileTool) {
    return { ...common, tool_name: TASTE_EVAL_FILE_TOOL_NAME, tool_use_id: "toolu_eval_file", tool_input: { file_path: filePath, content: artifact.text ?? "" } };
  }
  if (artifact.trigger === TasteEvalTrigger.Command) {
    return {
      ...common,
      tool_name: TASTE_EVAL_SHELL_TOOL_NAME,
      tool_use_id: "toolu_eval_command",
      tool_input: { command: artifact.command },
      tool_response: { stdout: artifact.commandStdout ?? "", stderr: "", interrupted: false },
    };
  }
  return {
    ...common,
    tool_name: TASTE_EVAL_LOCAL_RUN_TOOL_NAME,
    tool_use_id: "toolu_eval_run",
    tool_input: { localUrl: "http://localhost:3000" },
    tool_response: [{ type: "text", text: JSON.stringify({ runId: TASTE_EVAL_LOCAL_RUN_ID, status: "passed" }) }],
  };
}

function runHookScripts(sandbox: ITasteEvalSandbox, scriptNames: readonly string[], payload: Record<string, unknown>): void {
  const hookEnv: NodeJS.ProcessEnv = { ...process.env, HOME: sandbox.homeDir, USERPROFILE: sandbox.homeDir, CLAUDE_PLUGIN_ROOT: PLUGIN_ROOT };
  // The hooks act as Claude Code's whatever host runs the eval.
  delete hookEnv.MUGGLE_HOOK_HOST;
  delete hookEnv.CURSOR_PLUGIN_ROOT;
  const hookRun = spawnSync("bash", scriptNames.map((scriptName, scriptIndex) => (scriptIndex === 0 ? `${HOOK_SCRIPTS_DIR}/${scriptName}` : scriptName)), {
    input: JSON.stringify(payload),
    encoding: "utf-8",
    env: hookEnv,
    timeout: TASTE_EVAL_HOOK_TIMEOUT_MS,
    windowsHide: true,
  });
  if (hookRun.error) throw new Error(`the ${scriptNames.join(" ")} hook did not run: ${hookRun.error.message}`);
}

/**
 * Make the artifact and record it as the session would: run the hooks a tool call fires, or, for the check tool,
 * build the events the tool names.
 * @param sandbox - The rep's sandbox.
 * @param artifact - The scenario's artifact.
 * @param renderPicture - Draws the artifact's picture and the run's screens.
 * @returns How the check is then run, and whether anything was journaled.
 */
export function triggerTasteEvalArtifact(
  sandbox: ITasteEvalSandbox,
  artifact: ITasteEvalArtifact,
  renderPicture: TasteEvalPictureRenderer,
): ITasteEvalTriggerOutcome {
  const filePath = writeArtifactFile(sandbox, artifact, renderPicture);
  if (artifact.trigger === TasteEvalTrigger.CheckTool) {
    const checkInput = TasteArtifactCheckInputSchema.parse({
      artifactPaths: filePath ? [filePath] : [],
      ...(artifact.deliverableDiscipline ? { deliverableDiscipline: artifact.deliverableDiscipline } : {}),
    });
    const namedEvents = buildTasteCheckToolEvents(checkInput, sandbox.repoDir, Math.floor(Date.now() / 1_000));
    return { checkTrigger: TasteCheckTrigger.OnDemand, namedEvents: namedEvents, isJournaled: namedEvents.length > 0 };
  }
  if (artifact.trigger === TasteEvalTrigger.LocalRun) writeRunScreens(sandbox, artifact.screens ?? [], renderPicture);
  runHookScripts(sandbox, TASTE_EVAL_TRIGGER_HOOK_SCRIPTS[artifact.trigger], buildHookPayload(sandbox, artifact, filePath));
  const { eventsPath } = getTasteCheckSessionPaths(sandbox.dataDir, TASTE_EVAL_SESSION_ID);
  return { checkTrigger: TasteCheckTrigger.TurnEnd, namedEvents: [], isJournaled: fs.existsSync(eventsPath) && fs.statSync(eventsPath).size > 0 };
}
