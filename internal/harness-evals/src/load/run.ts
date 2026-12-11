/**
 * Load eval entry point: prove each named harness starts Works' server and reports it connected.
 *
 * Usage:
 *   tsx internal/harness-evals/src/load/run.ts (--hosts <id...> | --plan <plan.json>)
 *     [--report <report.json>] [--require-harness-cli]
 *
 * Needs a built CLI (`npm run build`). Exits non-zero when any harness fails.
 */

import { writeFileSync } from "node:fs";

import { hostsOfPlanAtLevel, readEvalPlan } from "../runner/plan-hosts.js";
import { parseHarnessRunArgs, resolveBuiltMuggleCliPath } from "../runner/run-args.js";
import { createNodeHarnessEvalRuntime } from "../session/node-runtime.js";
import { EvalLevel, EvalOutcome } from "../types.js";
import { DEFAULT_LOAD_REPORT_PATH, LOAD_RUN_USAGE } from "./constants.js";
import { runLoadEval } from "./load-eval.js";
import { renderLoadSummary } from "./report.js";
import type { ILoadEvalReport } from "./types.js";

function main (): void {
  const loadRunArgs = parseHarnessRunArgs(process.argv.slice(2), { usage: LOAD_RUN_USAGE, defaultReportPath: DEFAULT_LOAD_REPORT_PATH });
  const plan = loadRunArgs.planPath ? readEvalPlan(loadRunArgs.planPath) : undefined;
  const hostIds = plan ? hostsOfPlanAtLevel(plan, EvalLevel.Load) : loadRunArgs.hostIds;
  if (hostIds.length === 0) {
    process.stdout.write(`No Load runs in the plan${plan?.scopedOutReason ? ` (${plan.scopedOutReason})` : ""}; nothing to do.\n`);
    return;
  }

  const options = { muggleCliPath: resolveBuiltMuggleCliPath(), isHarnessCliRequired: loadRunArgs.isHarnessCliRequired };
  const runtime = createNodeHarnessEvalRuntime();
  const results = hostIds.map((hostId) => {
    process.stdout.write(`Load eval: ${hostId}\n`);
    return runLoadEval(hostId, options, runtime);
  });

  const report: ILoadEvalReport = { generatedAt: new Date().toISOString(), results: results };
  writeFileSync(loadRunArgs.reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf-8");
  process.stdout.write(`\n${renderLoadSummary(results)}\n\nReport: ${loadRunArgs.reportPath}\n`);
  if (results.some((result) => result.outcome === EvalOutcome.Failed)) process.exitCode = 1;
}

main();
