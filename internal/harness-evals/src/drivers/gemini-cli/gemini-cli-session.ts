import type { IHarnessCommandLine } from "../types.js";
import { GEMINI_CLI_EXECUTABLE, GEMINI_HEADLESS_FLAGS } from "./session-constants.js";
import { GeminiFolderTrust, GeminiMessageRole, GeminiStreamEventType } from "./types.js";
import type { IGeminiStreamEvent } from "./types.js";

/** `gemini -p <prompt> -o stream-json --approval-mode=yolo`. */
export function buildGeminiHeadlessCommandLine (prompt: string): IHarnessCommandLine {
  return { executable: GEMINI_CLI_EXECUTABLE, args: ["-p", prompt, ...GEMINI_HEADLESS_FLAGS] };
}

function parseStreamEvent (outputLine: string): IGeminiStreamEvent | undefined {
  try {
    const parsedLine: unknown = JSON.parse(outputLine);
    return typeof parsedLine === "object" && parsedLine !== null ? parsedLine as IGeminiStreamEvent : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The agent's final message: the assistant text streamed after its last tool event.
 *
 * Output shape: `'{"type":"message","role":"assistant","content":"Which URL?","delta":true}'` → `"Which URL?"`
 */
export function extractGeminiFinalMessage (sessionOutput: string): string {
  let finalMessage = "";
  for (const streamEvent of sessionOutput.split(/\r?\n/).map(parseStreamEvent)) {
    if (streamEvent?.type === GeminiStreamEventType.ToolUse || streamEvent?.type === GeminiStreamEventType.ToolResult) {
      finalMessage = "";
    } else if (streamEvent?.type === GeminiStreamEventType.Message && streamEvent.role === GeminiMessageRole.Assistant) {
      finalMessage += streamEvent.content ?? "";
    }
  }
  return finalMessage.trim();
}

/** A `trustedFolders.json` that trusts only the eval's workspace. */
export function renderGeminiTrustedFolders (workspaceDirectory: string): string {
  return `${JSON.stringify({ [workspaceDirectory]: GeminiFolderTrust.TrustFolder }, null, 2)}\n`;
}
