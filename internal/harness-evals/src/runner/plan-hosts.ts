import { readFileSync } from "node:fs";

import { findHarnessDriver } from "../drivers/registry.js";
import type { IHarnessCliInstall, IHarnessDriver } from "../drivers/types.js";
import { EvalLevel } from "../types.js";
import type { IEvalPlan, IEvalPlanEntry } from "../types.js";

/** A plan file the scope CLI wrote. */
export function readEvalPlan (planPath: string): IEvalPlan {
  return JSON.parse(readFileSync(planPath, "utf-8")) as IEvalPlan;
}

/** The plan's entries at one level, in plan order. */
export function entriesOfPlanAtLevel (plan: IEvalPlan, level: EvalLevel): IEvalPlanEntry[] {
  return plan.entries.filter((entry) => entry.level === level);
}

/** The harnesses a plan's entries at one level name, once each, in plan order. */
export function hostsOfPlanAtLevel (plan: IEvalPlan, level: EvalLevel): string[] {
  return [...new Set(entriesOfPlanAtLevel(plan, level).map((entry) => entry.hostId))];
}

/** Whether a level's run drives the harness's own CLI: Install only when the driver validates through it. */
function isCliDrivenAtLevel (driver: IHarnessDriver, level: EvalLevel): boolean {
  switch (level) {
    case EvalLevel.Install:
      return driver.configValidator !== undefined;
    case EvalLevel.Load:
      return driver.load !== undefined;
    case EvalLevel.Use:
      return driver.use !== undefined;
  }
}

/** The CLI installs a plan's runs at one level need, each at its driver's pin. */
export function harnessCliInstallsForPlan (plan: IEvalPlan, level: EvalLevel): IHarnessCliInstall[] {
  return hostsOfPlanAtLevel(plan, level).flatMap((hostId) => {
    const driver = findHarnessDriver(hostId);
    return driver?.cliInstall && isCliDrivenAtLevel(driver, level) ? [driver.cliInstall] : [];
  });
}
