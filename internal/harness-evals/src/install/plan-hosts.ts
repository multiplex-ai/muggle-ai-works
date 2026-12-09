import { readFileSync } from "node:fs";

import { findHarnessDriver } from "../drivers/registry.js";
import type { IHarnessCliInstall } from "../drivers/types.js";
import { EvalLevel } from "../types.js";
import type { IEvalPlan } from "../types.js";

/** A plan file the scope CLI wrote. */
export function readEvalPlan (planPath: string): IEvalPlan {
  return JSON.parse(readFileSync(planPath, "utf-8")) as IEvalPlan;
}

/** The harnesses a plan's Install entries name, once each, in plan order. */
export function installHostsOfPlan (plan: IEvalPlan): string[] {
  return [...new Set(plan.entries.filter((entry) => entry.level === EvalLevel.Install).map((entry) => entry.hostId))];
}

/** The CLI installs the plan's Install runs need: one per harness whose driver validates through its own CLI. */
export function harnessCliInstallsForPlan (plan: IEvalPlan): IHarnessCliInstall[] {
  return installHostsOfPlan(plan).flatMap((hostId) => {
    const driver = findHarnessDriver(hostId);
    return driver?.configValidator && driver.cliInstall ? [driver.cliInstall] : [];
  });
}
