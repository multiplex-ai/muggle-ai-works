import type { HostId } from "../../../../packages/mcps/src/shared/hosts/types.js";
import type { IHeadlessSessionRequest } from "../drivers/types.js";

/** The kinds of line `harness-run` prints. */
export enum HarnessSessionEventType {
  ToolCall = "tool_call",
  SkillOpened = "skill_opened",
  Message = "message",
  SessionEnd = "session_end",
}

/** How a supervised session ended. */
export enum HarnessSessionOutcome {
  /** The harness exited by itself. */
  Completed = "completed",
  /** `harness-run` ended it at its first skill open or its tool-call cap. */
  Stopped = "stopped",
  TimedOut = "timed-out",
  /** The harness could not be launched. */
  FailedToStart = "failed-to-start",
}

/** A tool call the session made, in the harness's own vocabulary. */
export interface IToolCallEvent {
  type: HarnessSessionEventType.ToolCall;
  tool: string;
  arguments: Record<string, unknown>;
}

/** The skill the tool call just before it opened, named as the harness named it. */
export interface ISkillOpenedEvent {
  type: HarnessSessionEventType.SkillOpened;
  skill: string;
}

/** The agent's final message. */
export interface IMessageEvent {
  type: HarnessSessionEventType.Message;
  text: string;
}

/** The last line: how the session ended and what the harness said about it. */
export interface ISessionEndEvent {
  type: HarnessSessionEventType.SessionEnd;
  outcome: HarnessSessionOutcome;
  /** Null when the session was killed or never started. */
  exitCode: number | null;
  /** Why the harness says the session failed, or why it could not start; "" otherwise. */
  failureText: string;
  /** Errors the harness reported and retried past. */
  errorTexts: string[];
  /** The tail of the harness's stderr. */
  stderr: string;
  isTurnCapReached: boolean;
}

/** One NDJSON line `harness-run` prints. */
export type HarnessSessionEvent = IToolCallEvent | ISkillOpenedEvent | IMessageEvent | ISessionEndEvent;

/** When `harness-run` ends a live session early. */
export interface ISessionStopRule {
  /** End the session at the first tool call that opens a skill. */
  isStoppedAtSkillOpen: boolean;
  /** End the session once it has made this many tool calls. */
  maxToolCalls?: number;
}

/** One `harness-run` invocation. */
export interface IHeadlessRunArguments {
  hostId: HostId;
  request: IHeadlessSessionRequest;
  /** Directory the session runs in. */
  workingDirectory: string;
  timeoutMs: number;
  stopRule: ISessionStopRule;
}

/** What supervising the session's process produced. */
export interface ISessionProcessEnd {
  outcome: HarnessSessionOutcome;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  toolCallTrace: string;
  /** Present when the harness could not be launched. */
  launchErrorText?: string;
}
