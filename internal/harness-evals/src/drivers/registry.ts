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
 * The levels a harness runs: its driver's declared levels, minus Install when the catalog delivers Works through
 * the harness's plugin system (those installs have their own evals).
 */
export function resolveHarnessLevels (driver: IHarnessDriver): EvalLevel[] {
  const isConfigFileDelivered = findHostEntry(driver.hostId)?.toolsDelivery === ToolsDelivery.ConfigFile;
  return driver.levels.filter((level) => level !== EvalLevel.Install || isConfigFileDelivered);
}

/**
 * Which harness runs which level, derived from the drivers and the host catalog.
 *
 * Output shape: `[{ hostId: "gemini-cli", levels: ["install", "load", "use"] }, { hostId: "cursor", levels: ["install"] }]`
 */
export function resolveHarnessMatrix (): IHarnessMatrixRow[] {
  return HARNESS_DRIVERS.map((driver) => ({ hostId: driver.hostId, levels: resolveHarnessLevels(driver) }));
}

/** Every harness that runs a level, in driver order. */
export function hostsRunningLevel (level: EvalLevel): HostId[] {
  return resolveHarnessMatrix().filter((matrixRow) => matrixRow.levels.includes(level)).map((matrixRow) => matrixRow.hostId);
}
