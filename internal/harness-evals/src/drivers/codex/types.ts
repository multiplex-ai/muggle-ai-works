/** What one `codex exec` turn printed, and how it exited. */
export interface CodexTurnOutput {
  status: number | null;
  stdout: string;
  stderr: string;
}

/** `codex exec --json` event types the drivers read. */
export enum CodexExecEventType {
  ThreadStarted = "thread.started",
  ItemCompleted = "item.completed",
  TurnFailed = "turn.failed",
  Error = "error",
}

/** The completed item that carries the agent's prose. */
export enum CodexItemType {
  AgentMessage = "agent_message",
}
