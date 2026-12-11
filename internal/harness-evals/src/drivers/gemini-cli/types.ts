/** Event types Gemini CLI prints with `-o stream-json` that the eval reads. */
export enum GeminiStreamEventType {
  Message = "message",
  ToolUse = "tool_use",
  ToolResult = "tool_result",
}

/** Author of a `message` event. */
export enum GeminiMessageRole {
  Assistant = "assistant",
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
}
