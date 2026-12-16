import type { HostId } from "../../../../packages/mcps/src/shared/hosts/types.js";
import type { EvalLevel } from "../types.js";

/** How CI installs a harness's CLI at its pinned version. */
export interface IHarnessCliInstall {
  /** Shell command that installs the CLI at `version`. */
  command: string;
  version: string;
}

/** A harness command that reads the config Works wrote and prints the configured servers. */
export interface IHarnessConfigValidator {
  /** Executable on PATH. */
  executable: string;
  args: readonly string[];
  /**
   * Regular expression source matching one listed server, with `{server}` standing for its escaped name.
   * A server counts as configured when any output line matches.
   */
  listedServerPattern: string;
}

/** Load capability: a harness command that starts each configured server and reports whether it connected. */
export interface IHarnessLoadProbe {
  /** Executable on PATH. */
  executable: string;
  args: readonly string[];
  /** Regular expression source matching a connected server's line, with `{server}` standing for its escaped name. */
  connectedServerPattern: string;
}

/** A harness command line: the executable on PATH and its arguments. */
export interface IHarnessCommandLine {
  executable: string;
  args: string[];
}

/** What one headless one-shot session is asked to run. */
export interface IHeadlessSessionRequest {
  prompt: string;
  /** Unset: the harness's default model. */
  model?: string;
  /** Agent turns the harness may take, for a harness with a turn cap. */
  maxTurns?: number;
}

/** One tool call a session made, in the harness's own vocabulary. */
export interface IHarnessToolCall {
  tool: string;
  arguments: Record<string, unknown>;
}

/** What a headless session left behind: what it printed, and the tool-call trace its hook wrote, if any. */
export interface IHeadlessSessionOutput {
  stdout: string;
  toolCallTrace: string;
}

/** A session's output read into harness-neutral facts. */
export interface IHeadlessSessionReading {
  /** In the order the session made them. */
  toolCalls: IHarnessToolCall[];
  /** The agent's final message, "" when it ended on a tool call or said nothing. */
  finalMessage: string;
  /** Why the harness says the session failed; "" when it does not. */
  failureText: string;
  /** Errors the harness reported and retried past: context for a failure, not a failure alone. */
  errorTexts: string[];
  /** The session ended because it spent its turn cap. */
  isTurnCapReached: boolean;
}

/** How to run a harness headless for one prompt, every tool auto-approved, and read the session back. */
export interface IHarnessHeadlessSession {
  /** The command that runs the request as a one-shot session in the current directory. */
  buildCommandLine: (request: IHeadlessSessionRequest, env: NodeJS.ProcessEnv) => IHarnessCommandLine;
  /** Present when tool calls reach the eval only through a hook that appends them to the file this variable names. */
  toolCallTraceEnvVar?: string;
  readSession: (sessionOutput: IHeadlessSessionOutput) => IHeadlessSessionReading;
  /** The skill a tool call opened, named as the harness named it; undefined when the call opened none. */
  skillOpenedBy: (toolCall: IHarnessToolCall) => string | undefined;
}

/** Use capability: the harness's headless sessions run on a credential the eval can supply. */
export interface IHarnessHeadlessUse {
  /** Environment variable holding the model credential; a run without it is skipped. */
  credentialEnvVar: string;
}

/** A file the harness reads from its home that marks the eval's workspace trusted, so its servers load headless. */
export interface IHarnessWorkspaceTrust {
  /** Path below the harness's home directory. */
  homeRelativeSegments: readonly string[];
  renderFileText: (workspaceDirectory: string) => string;
}

/**
 * Everything harness-specific an eval needs; eval logic never names a harness. The levels a harness runs are
 * derived from which capabilities its driver declares.
 */
export interface IHarnessDriver {
  hostId: HostId;
  /** Present when CI can install the harness's CLI. */
  cliInstall?: IHarnessCliInstall;
  /** Present when the harness can list its configured servers itself; otherwise Install parses the config file. */
  configValidator?: IHarnessConfigValidator;
  /** Present when the harness can report a server connected without a model call: the Load level. */
  load?: IHarnessLoadProbe;
  /** Present when the harness runs headless one-shot sessions, which `harness-run` drives. */
  headlessSession?: IHarnessHeadlessSession;
  /** Present when the Use eval runs the harness's headless sessions against Works' config: the Use level. */
  use?: IHarnessHeadlessUse;
  /** Present when the harness refuses to start servers in an untrusted workspace. */
  workspaceTrust?: IHarnessWorkspaceTrust;
}

/** One harness's row of the eval matrix. */
export interface IHarnessMatrixRow {
  hostId: HostId;
  levels: readonly EvalLevel[];
}
