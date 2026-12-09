/**
 * Install the harness CLIs a plan's Install runs validate with, each at its driver's pinned version.
 *
 * Usage:
 *   tsx internal/harness-evals/src/install/install-harness-clis.ts --plan <plan.json>
 */

import { execSync } from "node:child_process";

import { harnessCliInstallsForPlan, readEvalPlan } from "./plan-hosts.js";

function main (): void {
  const planFlagIndex = process.argv.indexOf("--plan");
  const planPath = planFlagIndex === -1 ? undefined : process.argv[planFlagIndex + 1];
  if (!planPath) throw new Error("Usage: install-harness-clis.ts --plan <plan.json>");

  const cliInstalls = harnessCliInstallsForPlan(readEvalPlan(planPath));
  if (cliInstalls.length === 0) process.stdout.write("No harness CLI needed by this plan.\n");
  for (const cliInstall of cliInstalls) {
    process.stdout.write(`$ ${cliInstall.command}\n`);
    execSync(cliInstall.command, { stdio: "inherit" });
  }
}

main();
