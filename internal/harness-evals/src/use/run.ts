/**
 * Use eval entry point: prove an agent in each named harness opens the right Works skill and makes its first
 * required tool call, judged from the recording server's trace.
 *
 * Usage:
 *   tsx internal/harness-evals/src/use/run.ts (--hosts <id...> | --plan <plan.json>)
 *     [--reps <n>] [--report <report.json>] [--require-harness-cli]
 *
 * Needs a built CLI (`npm run build`) and each harness's credential; a harness without one is skipped.
 * Exits non-zero when any harness fails.
 */

import { writeFileSync } from "node:fs";

import { entriesOfPlanAtLevel, readEvalPlan } from "../runner/plan-hosts.js";
import { parseHarnessRunArgs, resolveBuiltMuggleCliPath } from "../runner/run-args.js";
import { createNodeHarnessEvalRuntime } from "../session/node-runtime.js";
import { EvalLevel, EvalOutcome } from "../types.js";
import { DEFAULT_USE_REPORT_PATH, USE_REPS_PER_SCENARIO, USE_RUN_USAGE } from "./constants.js";
import { renderUseSummary } from "./report.js";
import { loadUseScenarios } from "./scenarios.js";
import type { IUseEvalReport, IUseRunTarget } from "./types.js";
import { runUseEval } from "./use-eval.js";

function main (): void {
  const useRunArgs = parseHarnessRunArgs(process.argv.slice(2), {
    usage: USE_RUN_USAGE,
    defaultReportPath: DEFAULT_USE_REPORT_PATH,
    defaultReps: USE_REPS_PER_SCENARIO,
  });
  const plan = useRunArgs.planPath ? readEvalPlan(useRunArgs.planPath) : undefined;
  const targets: IUseRunTarget[] = plan
    ? entriesOfPlanAtLevel(plan, EvalLevel.Use).map((entry) => ({ hostId: entry.hostId, targetSkills: entry.targetSkills }))
    : useRunArgs.hostIds.map((hostId) => ({ hostId: hostId }));
  if (targets.length === 0) {
    process.stdout.write(`No Use runs in the plan${plan?.scopedOutReason ? ` (${plan.scopedOutReason})` : ""}; nothing to do.\n`);
    return;
  }

  const scenarios = loadUseScenarios();
  const options = {
    muggleCliPath: resolveBuiltMuggleCliPath(),
    reps: useRunArgs.reps ?? USE_REPS_PER_SCENARIO,
    isHarnessCliRequired: useRunArgs.isHarnessCliRequired,
    reportProgress: (progressLine: string) => process.stdout.write(`${progressLine}\n`),
  };
  const runtime = createNodeHarnessEvalRuntime();
  const results = targets.map((target) => {
    process.stdout.write(`Use eval: ${target.hostId}${target.targetSkills ? ` (skills: ${target.targetSkills.join(", ")})` : ""}\n`);
    const useEvalResult = runUseEval(target, scenarios, options, runtime);
    if (useEvalResult.outcome === EvalOutcome.Skipped) process.stdout.write(`  skipped: ${useEvalResult.detail ?? ""}\n`);
    return useEvalResult;
  });

  const report: IUseEvalReport = { generatedAt: new Date().toISOString(), results: results };
  writeFileSync(useRunArgs.reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf-8");
  process.stdout.write(`\n${renderUseSummary(results)}\n\nReport: ${useRunArgs.reportPath}\n`);
  if (results.some((harnessResult) => harnessResult.outcome === EvalOutcome.Failed)) process.exitCode = 1;
}

main();
