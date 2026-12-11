/** The MCP requests an eval recording traces: a prompt fetch, a resource read, or a tool call. */
export enum RecordedRequestKind {
  PromptGet = "prompts/get",
  ResourceRead = "resources/read",
  ToolCall = "tools/call",
}

/** One request the server received, before it is stamped with when it arrived. */
export interface IServedRequest {
  kind: RecordedRequestKind;
  /** Prompt or tool name; absent for a resource read. */
  name?: string;
  /** Resource URI; present only for a resource read. */
  uri?: string;
  arguments: Record<string, unknown>;
}

/** One NDJSON line of an eval trace file. */
export interface IRecordedRequest extends IServedRequest {
  /** ISO timestamp of when the server received the request. */
  at: string;
}

/** Receives each prompts/get, resources/read and tools/call request the server handles. */
export type ServedRequestRecorder = (servedRequest: IServedRequest) => void;

/** Server options an eval recording sets: where requests are traced, and that no tool call authenticates. */
export interface IEvalRecordingServerOptions {
  recordServedRequest?: ServedRequestRecorder;
  /** Skip just-in-time auth: every tool but the skill lookup is a stub that never reaches the cloud. */
  isJitAuthSkipped?: boolean;
}
