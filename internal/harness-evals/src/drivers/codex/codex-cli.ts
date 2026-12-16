/**
 * What every eval's Codex harness needs from the Codex CLI: running a `codex exec` turn, reading its `--json`
 * events, and the Codex home they write.
 */

import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

import type { IHarnessCommandLine } from "../types.js";
import {
  CODEX_BIN_ENV_VAR,
  CODEX_DEFAULT_EXECUTABLE,
  CODEX_EVAL_HOME_MARKER,
  CODEX_TURN_TIMEOUT_MS,
} from "./session-constants.js";
import { CodexExecEventType, CodexItemType } from "./types.js";
import type { CodexTurnOutput } from "./types.js";

/** A string as a TOML basic string. JSON's escapes are TOML's, bar DEL, which TOML also wants escaped. */
export function tomlString(value: string): string {
  return JSON.stringify(value).replace(/\x7f/g, "\\u007f");
}

/**
 * Make `codexHome` a Codex home the eval owns and write its config.toml.
 *
 * @throws when `codexHome` holds a config.toml the eval did not write — it is
 * someone's Codex setup, and the eval would overwrite it.
 */
export function writeEvalCodexConfig(codexHome: string, lines: string[]): void {
  fs.mkdirSync(codexHome, { recursive: true });
  const configPath = path.join(codexHome, "config.toml");
  if (fs.existsSync(configPath) && !fs.readFileSync(configPath, "utf8").startsWith(CODEX_EVAL_HOME_MARKER)) {
    throw new Error(`refusing to overwrite ${configPath}: point --codex-home at a directory the eval owns`);
  }
  fs.writeFileSync(configPath, [CODEX_EVAL_HOME_MARKER, ...lines, ""].join("\n"));
}

/** Install `hookScript` as a PreToolUse hook on every tool — no matcher — in `codexHome`. */
export function writeEvalPreToolUseHook(codexHome: string, hookScript: string, description: string): void {
  const hooks = {
    description: description,
    hooks: { PreToolUse: [{ hooks: [{ type: "command", command: `node "${hookScript}"`, timeout: 30 }] }] },
  };
  fs.writeFileSync(path.join(codexHome, "hooks.json"), `${JSON.stringify(hooks, null, 2)}\n`);
}

/**
 * The command that runs Codex with `args`: the native binary, or the npm package's `bin/codex.js` under node.
 *
 * Output shape: `{ executable: "/usr/bin/node", args: ["/x/bin/codex.js", "exec", "--json"] }`
 */
export function buildCodexCommandLine(args: readonly string[], env: NodeJS.ProcessEnv = process.env): IHarnessCommandLine {
  const codexExecutable = env[CODEX_BIN_ENV_VAR] ?? CODEX_DEFAULT_EXECUTABLE;
  return /\.m?js$/.test(codexExecutable)
    ? { executable: process.execPath, args: [codexExecutable, ...args] }
    : { executable: codexExecutable, args: [...args] };
}

/** Run one `codex exec` turn to its end, or kill it at the turn ceiling. */
export function runCodexTurn(args: string[], cwd: string, env: NodeJS.ProcessEnv): Promise<CodexTurnOutput> {
  const commandLine = buildCodexCommandLine(args);
  return new Promise((resolve, reject) => {
    const child = spawn(commandLine.executable, commandLine.args, { cwd: cwd, env: env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString("utf8")));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString("utf8")));
    const timer = setTimeout(() => child.kill("SIGKILL"), CODEX_TURN_TIMEOUT_MS);
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (status) => {
      clearTimeout(timer);
      resolve({ status: status, stdout: stdout, stderr: stderr });
    });
  });
}

/** Every event a `codex exec --json` turn printed, in order. */
export function codexEvents(stream: string): Array<Record<string, unknown>> {
  return stream.split(/\r?\n/).flatMap((line) => {
    if (!line.trim()) return [];
    try {
      return [JSON.parse(line) as Record<string, unknown>];
    } catch {
      return [];
    }
  });
}

/** The thread a `codex exec --json` turn ran in, from its `thread.started` event. */
export function threadIdOf(stream: string): string {
  const started = codexEvents(stream).find((event) => event.type === CodexExecEventType.ThreadStarted);
  return typeof started?.thread_id === "string" ? started.thread_id : "";
}

/** Every `agent_message` the turn completed, in order. */
export function agentMessagesOf(stream: string): string[] {
  return codexEvents(stream).flatMap((event) => {
    const completedItem = event.item as { type?: unknown; text?: unknown } | undefined;
    const isAgentMessage = event.type === CodexExecEventType.ItemCompleted && completedItem?.type === CodexItemType.AgentMessage;
    return isAgentMessage && typeof completedItem.text === "string" ? [completedItem.text] : [];
  });
}

/** The turn's closing message: the last `agent_message` it completed, or "". */
export function closingMessageOf(stream: string): string {
  return agentMessagesOf(stream).at(-1) ?? "";
}

/** Why a turn failed — the `turn.failed` message, or "" for a turn that completed. Codex also reports errors it retried past, which are not failures. */
export function turnFailureOf(stream: string): string {
  const failed = codexEvents(stream).find((event) => event.type === CodexExecEventType.TurnFailed);
  if (!failed) return "";
  const message = (failed.error as { message?: unknown } | undefined)?.message;
  return typeof message === "string" && message ? message : "turn failed";
}

/** Every `error` event's message: errors Codex reported, those it retried past included. */
export function reportedErrorsOf(stream: string): string[] {
  return codexEvents(stream).flatMap((event) =>
    event.type === CodexExecEventType.Error && typeof event.message === "string" ? [event.message] : []);
}

/**
 * Throw for a turn that failed, with Codex's own message — so a rate limit is
 * retried by the caller's throttle backoff, as an agent SDK rate limit is.
 */
export function throwIfTurnFailed(turn: CodexTurnOutput): void {
  const failure = turnFailureOf(turn.stdout);
  if (turn.status !== 0 || failure) {
    throw new Error(`codex exec exited ${turn.status}: ${failure || turn.stderr.trim().slice(-1500)}`);
  }
}
