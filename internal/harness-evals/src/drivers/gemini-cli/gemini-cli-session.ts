import { SKILL_GET_TOOL_NAME } from "../../../../../src/server/skill-resources/constants.js";
import { SKILL_GET_NAME_ARGUMENT_KEY } from "../../constants.js";
import type {
  IHarnessCommandLine,
  IHarnessToolCall,
  IHeadlessSessionOutput,
  IHeadlessSessionReading,
  IHeadlessSessionRequest,
} from "../types.js";
import { GEMINI_CLI_EXECUTABLE, GEMINI_HEADLESS_FLAGS } from "./session-constants.js";
import { GeminiFolderTrust, GeminiMessageRole, GeminiResultStatus, GeminiStreamEventType } from "./types.js";
import type { IGeminiStreamEvent } from "./types.js";

/** `gemini -p <prompt> -o stream-json --approval-mode=yolo [-m model]`. */
export function buildGeminiHeadlessCommandLine (request: IHeadlessSessionRequest): IHarnessCommandLine {
  return {
    executable: GEMINI_CLI_EXECUTABLE,
    args: ["-p", request.prompt, ...GEMINI_HEADLESS_FLAGS, ...(request.model ? ["-m", request.model] : [])],
  };
}

interface IParsedStreamLine {
  outputLine: string;
  streamEvent: IGeminiStreamEvent;
}

function parseStreamLines (sessionOutput: string): IParsedStreamLine[] {
  return sessionOutput.split(/\r?\n/).flatMap((rawLine): IParsedStreamLine[] => {
    const outputLine = rawLine.trim();
    try {
      const parsedLine: unknown = JSON.parse(outputLine);
      return typeof parsedLine === "object" && parsedLine !== null
        ? [{ outputLine: outputLine, streamEvent: parsedLine as IGeminiStreamEvent }]
        : [];
    } catch {
      return [];
    }
  });
}

/**
 * The agent's final message: the assistant text streamed after its last tool event.
 *
 * Output shape: `'{"type":"message","role":"assistant","content":"Which URL?","delta":true}'` → `"Which URL?"`
 */
export function extractGeminiFinalMessage (sessionOutput: string): string {
  let finalMessage = "";
  for (const { streamEvent } of parseStreamLines(sessionOutput)) {
    if (streamEvent.type === GeminiStreamEventType.ToolUse || streamEvent.type === GeminiStreamEventType.ToolResult) {
      finalMessage = "";
    } else if (streamEvent.type === GeminiStreamEventType.Message && streamEvent.role === GeminiMessageRole.Assistant) {
      finalMessage += streamEvent.content ?? "";
    }
  }
  return finalMessage.trim();
}

/** The session's tool calls, final message and failure, from Gemini CLI's stream-json output. */
export function readGeminiSession (sessionOutput: IHeadlessSessionOutput): IHeadlessSessionReading {
  const parsedLines = parseStreamLines(sessionOutput.stdout);
  const toolCalls = parsedLines.flatMap(({ streamEvent }): IHarnessToolCall[] => {
    if (streamEvent.type !== GeminiStreamEventType.ToolUse) return [];
    const toolParameters = streamEvent.parameters;
    const isParametersObject = typeof toolParameters === "object" && toolParameters !== null && !Array.isArray(toolParameters);
    return [{ tool: streamEvent.tool_name ?? "", arguments: isParametersObject ? toolParameters as Record<string, unknown> : {} }];
  });
  const failedResult = parsedLines.find(({ streamEvent }) =>
    streamEvent.type === GeminiStreamEventType.Result && streamEvent.status === GeminiResultStatus.Error);
  return {
    toolCalls: toolCalls,
    finalMessage: extractGeminiFinalMessage(sessionOutput.stdout),
    failureText: failedResult?.outputLine ?? "",
    errorTexts: parsedLines.flatMap(({ streamEvent }) =>
      streamEvent.type === GeminiStreamEventType.Error && streamEvent.message ? [streamEvent.message] : []),
    isTurnCapReached: false,
  };
}

/**
 * The skill a Gemini CLI tool call opened: Works' served skill lookup, whatever server prefix Gemini gave the tool.
 *
 * Output shape: `{ tool: "muggle-local-skill-get", arguments: { name: "muggle-test" } }` → `"muggle-test"`
 */
export function geminiSkillOpenedBy (toolCall: IHarnessToolCall): string | undefined {
  if (!toolCall.tool.endsWith(SKILL_GET_TOOL_NAME)) return undefined;
  const requestedSkill = toolCall.arguments[SKILL_GET_NAME_ARGUMENT_KEY];
  return typeof requestedSkill === "string" && requestedSkill ? requestedSkill : undefined;
}

/** A `trustedFolders.json` that trusts only the eval's workspace. */
export function renderGeminiTrustedFolders (workspaceDirectory: string): string {
  return `${JSON.stringify({ [workspaceDirectory]: GeminiFolderTrust.TrustFolder }, null, 2)}\n`;
}
