import type {
  IHarnessCommandLine,
  IHarnessToolCall,
  IHeadlessSessionOutput,
  IHeadlessSessionReading,
  IHeadlessSessionRequest,
} from "../types.js";
import {
  CLAUDE_CODE_EXECUTABLE,
  CLAUDE_CODE_HEADLESS_FLAGS,
  CLAUDE_CODE_READ_TOOL,
  CLAUDE_CODE_SKILL_FILE_PATTERN,
  CLAUDE_CODE_SKILL_TOOL,
  CLAUDE_CODE_TURN_CAP_SUBTYPE,
} from "./session-constants.js";
import { ClaudeCodeContentBlockType, ClaudeCodeStreamEventType } from "./types.js";
import type { IClaudeCodeStreamEvent } from "./types.js";

/** `claude -p <prompt> --output-format stream-json --verbose [--max-turns n] [--model m]`. */
export function buildClaudeCodeHeadlessCommandLine (request: IHeadlessSessionRequest): IHarnessCommandLine {
  return {
    executable: CLAUDE_CODE_EXECUTABLE,
    args: [
      "-p",
      request.prompt,
      ...CLAUDE_CODE_HEADLESS_FLAGS,
      ...(request.maxTurns !== undefined ? ["--max-turns", String(request.maxTurns)] : []),
      ...(request.model ? ["--model", request.model] : []),
    ],
  };
}

interface IParsedStreamLine {
  outputLine: string;
  streamEvent: IClaudeCodeStreamEvent;
}

function parseStreamLines (stdout: string): IParsedStreamLine[] {
  return stdout.split(/\r?\n/).flatMap((rawLine): IParsedStreamLine[] => {
    const outputLine = rawLine.trim();
    if (!outputLine) return [];
    try {
      const parsedLine: unknown = JSON.parse(outputLine);
      return typeof parsedLine === "object" && parsedLine !== null
        ? [{ outputLine: outputLine, streamEvent: parsedLine as IClaudeCodeStreamEvent }]
        : [];
    } catch {
      return [];
    }
  });
}

function toolInputObject (toolInput: unknown): Record<string, unknown> {
  return typeof toolInput === "object" && toolInput !== null && !Array.isArray(toolInput) ? toolInput as Record<string, unknown> : {};
}

/**
 * The session's tool calls, final message and failure, from Claude Code's stream-json output. The final message is
 * the last text block any assistant message carried; a failure is a `result` event flagged `is_error`, kept whole.
 */
export function readClaudeCodeSession (sessionOutput: IHeadlessSessionOutput): IHeadlessSessionReading {
  const toolCalls: IHarnessToolCall[] = [];
  let finalMessage = "";
  let failureText = "";
  for (const parsedLine of parseStreamLines(sessionOutput.stdout)) {
    const streamEvent = parsedLine.streamEvent;
    if (streamEvent.type === ClaudeCodeStreamEventType.Result && streamEvent.is_error && !failureText) {
      failureText = parsedLine.outputLine;
    }
    if (streamEvent.type !== ClaudeCodeStreamEventType.Assistant) continue;
    for (const contentBlock of streamEvent.message?.content ?? []) {
      if (contentBlock.type === ClaudeCodeContentBlockType.ToolUse) {
        toolCalls.push({ tool: contentBlock.name ?? "", arguments: toolInputObject(contentBlock.input) });
      } else if (contentBlock.type === ClaudeCodeContentBlockType.Text && contentBlock.text) {
        finalMessage = contentBlock.text;
      }
    }
  }
  return {
    toolCalls: toolCalls,
    finalMessage: finalMessage,
    failureText: failureText,
    errorTexts: [],
    isTurnCapReached: sessionOutput.stdout.includes(CLAUDE_CODE_TURN_CAP_SUBTYPE),
  };
}

/**
 * The skill a Claude Code tool call opened: the `Skill` tool's `skill`, or the directory of a SKILL.md the `Read`
 * tool read.
 *
 * Output shape: `{ tool: "Read", arguments: { file_path: "C:\\x\\skills\\muggle-test\\SKILL.md" } }` → `"muggle-test"`
 */
export function claudeCodeSkillOpenedBy (toolCall: IHarnessToolCall): string | undefined {
  if (toolCall.tool === CLAUDE_CODE_SKILL_TOOL) {
    const requestedSkill = toolCall.arguments.skill;
    return typeof requestedSkill === "string" && requestedSkill ? requestedSkill : undefined;
  }
  if (toolCall.tool !== CLAUDE_CODE_READ_TOOL) return undefined;
  const readPath = toolCall.arguments.file_path;
  if (typeof readPath !== "string") return undefined;
  return CLAUDE_CODE_SKILL_FILE_PATTERN.exec(readPath.replace(/\\/g, "/"))?.[1];
}
