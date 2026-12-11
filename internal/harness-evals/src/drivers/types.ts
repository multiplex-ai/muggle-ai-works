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

/** Use capability: one headless prompt with every tool auto-approved, and how to read the session back. */
export interface IHarnessHeadlessUse {
  /** The command that runs `prompt` as a one-shot session in the current directory. */
  buildCommandLine: (prompt: string) => IHarnessCommandLine;
  /** Environment variable holding the model credential; a run without it is skipped. */
  credentialEnvVar: string;
  /** The agent's final message, read from what the session printed. */
  extractFinalMessage: (sessionOutput: string) => string;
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
  /** Present when the harness runs headless one-shot sessions: the Use level. */
  use?: IHarnessHeadlessUse;
  /** Present when the harness refuses to start servers in an untrusted workspace. */
  workspaceTrust?: IHarnessWorkspaceTrust;
}

/** One harness's row of the eval matrix. */
export interface IHarnessMatrixRow {
  hostId: HostId;
  levels: readonly EvalLevel[];
}
