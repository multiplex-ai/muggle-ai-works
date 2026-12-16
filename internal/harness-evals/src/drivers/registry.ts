import { findHostEntry } from "../../../../packages/mcps/src/shared/hosts/host-catalog.js";
import { ToolsDelivery } from "../../../../packages/mcps/src/shared/hosts/types.js";
import type { HostId } from "../../../../packages/mcps/src/shared/hosts/types.js";
import { EvalLevel } from "../types.js";
import { HARNESS_DRIVERS } from "./constants.js";
import type { IHarnessDriver, IHarnessMatrixRow } from "./types.js";

/** The driver for a host id, or undefined when the evals do not exercise that harness. */
export function findHarnessDriver (hostId: string): IHarnessDriver | undefined {
  return HARNESS_DRIVERS.find((driver) => driver.hostId === hostId);
}

/**
 * The levels a harness runs, derived from its driver: Install when the catalog has Works write the harness's config
 * file (plugin installs have their own evals), Load when the driver can probe a connection, Use when it runs headless.
 */
export function resolveHarnessLevels (driver: IHarnessDriver): EvalLevel[] {
  const isConfigFileDelivered = findHostEntry(driver.hostId)?.toolsDelivery === ToolsDelivery.ConfigFile;
  return [
    ...(isConfigFileDelivered ? [EvalLevel.Install] : []),
    ...(driver.load ? [EvalLevel.Load] : []),
    ...(driver.use ? [EvalLevel.Use] : []),
  ];
}

/**
 * Which harness runs which level, derived from the drivers and the host catalog.
 *
 * Output shape: `[{ hostId: "gemini-cli", levels: ["install", "load", "use"] }, { hostId: "cursor", levels: ["install"] }]`
 */
export function resolveHarnessMatrix (): IHarnessMatrixRow[] {
  return HARNESS_DRIVERS.map((driver) => ({ hostId: driver.hostId, levels: resolveHarnessLevels(driver) }));
}

/** Why a run cannot drive the harness: its CLI is missing, with the driver's pinned install command when it has one. */
export function describeMissingHarnessCli (driver: IHarnessDriver, executable: string): string {
  return `${executable} is not installed${driver.cliInstall ? ` (install: ${driver.cliInstall.command})` : ""}`;
}

/**
 * The catalog host id a `--host` argument names, among the harnesses an eval family runs.
 * @throws When the argument names a harness the family does not run.
 */
export function resolveEvalHostId (hostArgument: string | undefined, supportedHostIds: readonly HostId[], defaultHostId: HostId): HostId {
  if (hostArgument === undefined) return defaultHostId;
  const namedHostId = supportedHostIds.find((supportedHostId) => supportedHostId === hostArgument);
  if (!namedHostId) throw new Error(`--host must be one of ${supportedHostIds.join(", ")}, got "${hostArgument}"`);
  return namedHostId;
}

/** Every harness that runs a level, in driver order. */
export function hostsRunningLevel (level: EvalLevel): HostId[] {
  return resolveHarnessMatrix().filter((matrixRow) => matrixRow.levels.includes(level)).map((matrixRow) => matrixRow.hostId);
}
