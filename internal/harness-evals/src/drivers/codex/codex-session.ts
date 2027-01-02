import { SKILL_GET_TOOL_NAME } from "../../../../../src/server/skill-resources/constants.js";
import { listServedSkills } from "../../../../../src/server/skill-resources/skill-resources.js";
import type {
  IHarnessCommandLine,
  IHarnessToolCall,
  IHeadlessSessionOutput,
  IHeadlessSessionReading,
  IHeadlessSessionRequest,
} from "../types.js";
import { buildCodexCommandLine, closingMessageOf, codexEvents, reportedErrorsOf, turnFailureOf } from "./codex-cli.js";
import {
  CODEX_DEFAULT_SANDBOX,
  CODEX_HEADLESS_EXEC_FLAGS,
  CODEX_PATH_BEARING_INPUT_KEYS,
  CODEX_SANDBOX_ENV_VAR,
  CODEX_SKILL_FILE_PATTERN,
  CODEX_TOOL_CALL_TRACE_EVENT_TYPE,
} from "./session-constants.js";

/** `codex exec --json … --sandbox <sandbox> [--model m] <prompt>`; the sandbox is read-only unless the environment overrides it. */
export function buildCodexHeadlessCommandLine (request: IHeadlessSessionRequest, env: NodeJS.ProcessEnv): IHarnessCommandLine {
  return buildCodexCommandLine([
    ...CODEX_HEADLESS_EXEC_FLAGS,
    "--sandbox",
    env[CODEX_SANDBOX_ENV_VAR] ?? CODEX_DEFAULT_SANDBOX,
    ...(request.model ? ["--model", request.model] : []),
    request.prompt,
  ], env);
}

/**
 * Every call the tool-call tracer hook recorded, in the order Codex made them. A tool whose arguments were not JSON
 * reaches the hook as a bare string, carrying no path or command to read, so it comes through with `{}`.
 */
export function readCodexToolCallTrace (toolCallTrace: string): IHarnessToolCall[] {
  return codexEvents(toolCallTrace).flatMap((traceEvent): IHarnessToolCall[] => {
    if (traceEvent.type !== CODEX_TOOL_CALL_TRACE_EVENT_TYPE) return [];
    const toolInput = traceEvent.tool_input;
    const isInputObject = typeof toolInput === "object" && toolInput !== null && !Array.isArray(toolInput);
    return [{
      tool: typeof traceEvent.tool_name === "string" ? traceEvent.tool_name : "",
      arguments: isInputObject ? toolInput as Record<string, unknown> : {},
    }];
  });
}

/**
 * The session's tool calls from the tracer hook, since `codex exec --json` misses calls made inside Codex's code mode;
 * its final message and failure from Codex's own events.
 */
export function readCodexSession (sessionOutput: IHeadlessSessionOutput): IHeadlessSessionReading {
  return {
    toolCalls: readCodexToolCallTrace(sessionOutput.toolCallTrace),
    finalMessage: closingMessageOf(sessionOutput.stdout),
    failureText: turnFailureOf(sessionOutput.stdout),
    errorTexts: reportedErrorsOf(sessionOutput.stdout),
    isTurnCapReached: false,
  };
}

const skillGetTool = `mcp__muggle__${SKILL_GET_TOOL_NAME.replaceAll("-", "_")}`;
let servedSkillNames: Set<string> | undefined;

/**
 * Codex can open a SKILL.md directly or request it by name from the Works server.
 * Only count names the server actually serves. A listing or a support file is not a route.
 *
 * Output shape: `{ tool: "Bash", arguments: { command: "sed -n '1,200p' /x/skills/muggle-test/SKILL.md" } }` → `"muggle-test"`
 */
export function codexSkillOpenedBy (toolCall: IHarnessToolCall): string | undefined {
  if (toolCall.tool === skillGetTool) {
    const name = toolCall.arguments.name;
    servedSkillNames ??= new Set(listServedSkills().map((skill) => skill.name));
    return typeof name === "string" && servedSkillNames.has(name) ? name : undefined;
  }
  for (const inputKey of CODEX_PATH_BEARING_INPUT_KEYS) {
    const skillFileMatch = CODEX_SKILL_FILE_PATTERN.exec(String(toolCall.arguments[inputKey] ?? ""));
    if (skillFileMatch) return skillFileMatch[1];
  }
  return undefined;
}
