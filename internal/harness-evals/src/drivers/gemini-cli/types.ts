/** Event types Gemini CLI prints with `-o stream-json` that the eval reads. */
export enum GeminiStreamEventType {
  Message = "message",
  ToolUse = "tool_use",
  ToolResult = "tool_result",
  Error = "error",
  Result = "result",
}

/** Author of a `message` event. */
export enum GeminiMessageRole {
  Assistant = "assistant",
}

/** How a `result` event says the session ended. */
export enum GeminiResultStatus {
  Error = "error",
}

/** A folder's trust decision in Gemini CLI's `trustedFolders.json`. */
export enum GeminiFolderTrust {
  TrustFolder = "TRUST_FOLDER",
}

/** One `-o stream-json` line, as far as the eval reads it. */
export interface IGeminiStreamEvent {
  type?: string;
  role?: string;
  content?: string;
  tool_name?: string;
  parameters?: unknown;
  status?: string;
  message?: string;
}
