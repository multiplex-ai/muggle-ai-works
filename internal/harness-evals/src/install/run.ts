/**
 * Install eval entry point: prove each named harness accepts the config Works writes.
 *
 * Usage:
 *   tsx internal/harness-evals/src/install/run.ts (--hosts <id...> | --plan <plan.json>)
 *     [--report <report.json>] [--require-harness-cli]
 *
 * Needs a built CLI (`npm run build`). Exits non-zero when any harness fails.
 */

import { writeFileSync } from "node:fs";

import { hostsOfPlanAtLevel, readEvalPlan } from "../runner/plan-hosts.js";
import { parseHarnessRunArgs, resolveBuiltMuggleCliPath } from "../runner/run-args.js";
import { EvalLevel, EvalOutcome } from "../types.js";
import { DEFAULT_INSTALL_REPORT_PATH, INSTALL_RUN_USAGE } from "./constants.js";
import { runInstallEval } from "./install-eval.js";
import { createNodeInstallEvalRuntime } from "./node-runtime.js";
import { renderInstallSummary } from "./report.js";
import type { IInstallEvalReport } from "./types.js";

function main (): void {
  const installRunArgs = parseHarnessRunArgs(process.argv.slice(2), { usage: INSTALL_RUN_USAGE, defaultReportPath: DEFAULT_INSTALL_REPORT_PATH });
  const plan = installRunArgs.planPath ? readEvalPlan(installRunArgs.planPath) : undefined;
  const hostIds = plan ? hostsOfPlanAtLevel(plan, EvalLevel.Install) : installRunArgs.hostIds;
  if (hostIds.length === 0) {
    process.stdout.write(`No Install runs in the plan${plan?.scopedOutReason ? ` (${plan.scopedOutReason})` : ""}; nothing to do.\n`);
    return;
  }

  const options = { muggleCliPath: resolveBuiltMuggleCliPath(), isHarnessCliRequired: installRunArgs.isHarnessCliRequired };
  const runtime = createNodeInstallEvalRuntime();
  const results = hostIds.map((hostId) => {
    process.stdout.write(`Install eval: ${hostId}\n`);
    return runInstallEval(hostId, options, runtime);
  });

  const report: IInstallEvalReport = { generatedAt: new Date().toISOString(), results: results };
  writeFileSync(installRunArgs.reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf-8");
  process.stdout.write(`\n${renderInstallSummary(results)}\n\nReport: ${installRunArgs.reportPath}\n`);
  if (results.some((result) => result.outcome === EvalOutcome.Failed)) process.exitCode = 1;
}

main();
