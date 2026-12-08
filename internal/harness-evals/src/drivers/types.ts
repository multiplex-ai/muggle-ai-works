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

/** Everything harness-specific an eval needs; eval logic never names a harness. */
export interface IHarnessDriver {
  hostId: HostId;
  /** The levels this harness supports, which place it in the eval matrix. */
  levels: readonly EvalLevel[];
  /** Present when CI can install the harness's CLI. */
  cliInstall?: IHarnessCliInstall;
  /** Present when the harness can list its configured servers itself; otherwise Install parses the config file. */
  configValidator?: IHarnessConfigValidator;
}

/** One harness's row of the eval matrix. */
export interface IHarnessMatrixRow {
  hostId: HostId;
  levels: readonly EvalLevel[];
}
