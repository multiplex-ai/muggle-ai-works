/** `--output-format stream-json` event types the driver reads. */
export enum ClaudeCodeStreamEventType {
  Assistant = "assistant",
  Result = "result",
}

/** Content block types inside an assistant event. */
export enum ClaudeCodeContentBlockType {
  Text = "text",
  ToolUse = "tool_use",
}

/** One content block of an assistant message, as far as the driver reads it. */
export interface IClaudeCodeContentBlock {
  type?: string;
  text?: string;
  name?: string;
  input?: unknown;
}

/** One stream-json line, as far as the driver reads it. */
export interface IClaudeCodeStreamEvent {
  type?: string;
  is_error?: boolean;
  message?: { content?: IClaudeCodeContentBlock[] };
}
