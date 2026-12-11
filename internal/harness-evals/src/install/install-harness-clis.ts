/**
 * Install the harness CLIs a plan's runs at one level drive, each at its driver's pinned version.
 *
 * Usage:
 *   tsx internal/harness-evals/src/install/install-harness-clis.ts --plan <plan.json> [--level install|load|use]
 */

import { execSync } from "node:child_process";

import { harnessCliInstallsForPlan, readEvalPlan } from "../runner/plan-hosts.js";
import { EvalLevel } from "../types.js";
import { INSTALL_HARNESS_CLIS_USAGE } from "./constants.js";

function readFlagValue (flag: string): string | undefined {
  const flagIndex = process.argv.indexOf(flag);
  return flagIndex === -1 ? undefined : process.argv[flagIndex + 1];
}

function main (): void {
  const planPath = readFlagValue("--plan");
  const levelName = readFlagValue("--level") ?? EvalLevel.Install;
  const level = Object.values(EvalLevel).find((candidate) => candidate === levelName);
  if (!planPath || !level) throw new Error(INSTALL_HARNESS_CLIS_USAGE);

  const cliInstalls = harnessCliInstallsForPlan(readEvalPlan(planPath), level);
  if (cliInstalls.length === 0) process.stdout.write(`No harness CLI needed by this plan's ${level} runs.\n`);
  for (const cliInstall of cliInstalls) {
    process.stdout.write(`$ ${cliInstall.command}\n`);
    execSync(cliInstall.command, { stdio: "inherit" });
  }
}

main();
