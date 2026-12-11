/**
 * Resolve the harness eval plan for a change and write it as JSON, plus a markdown summary for the run and, under
 * GitHub Actions, a `levels` step output naming the levels the plan has runs at.
 *
 * Usage:
 *   tsx internal/harness-evals/src/scope/cli.ts [--base <ref>] [--full] [--out <plan.json>] [--summary <file.md>]
 *
 * Without `--base`, changed paths are read from stdin, one per line.
 */

import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";

import { DEFAULT_PLAN_PATH } from "./constants.js";
import { renderPlanLevelsOutput, renderPlanSummary } from "./plan-summary.js";
import { resolveEvalPlan } from "./resolve-scope.js";
import type { IScopeCliArgs } from "./types.js";

function parseScopeCliArgs (argv: readonly string[]): IScopeCliArgs {
  const parsedArgs: IScopeCliArgs = { isFullRun: false, planPath: DEFAULT_PLAN_PATH };
  for (let argIndex = 0; argIndex < argv.length; argIndex += 1) {
    const flag = argv[argIndex];
    if (flag === "--full") parsedArgs.isFullRun = true;
    else if (flag === "--base") parsedArgs.baseRef = argv[++argIndex];
    else if (flag === "--out") parsedArgs.planPath = argv[++argIndex];
    else if (flag === "--summary") parsedArgs.summaryPath = argv[++argIndex];
    else throw new Error(`Unknown argument "${flag}". Usage: cli.ts [--base <ref>] [--full] [--out <plan.json>] [--summary <file.md>]`);
  }
  return parsedArgs;
}

function readChangedPaths (scopeArgs: IScopeCliArgs): string[] {
  if (scopeArgs.isFullRun) return [];
  const changedPathsText = scopeArgs.baseRef
    ? execFileSync("git", ["diff", "--name-only", `${scopeArgs.baseRef}...HEAD`], { encoding: "utf-8" })
    : readFileSync(0, "utf-8");
  return changedPathsText.split(/\r?\n/);
}

function main (): void {
  const scopeArgs = parseScopeCliArgs(process.argv.slice(2));
  const plan = resolveEvalPlan(readChangedPaths(scopeArgs), { isFullRun: scopeArgs.isFullRun });
  writeFileSync(scopeArgs.planPath, `${JSON.stringify(plan, null, 2)}\n`, "utf-8");

  const planSummary = renderPlanSummary(plan);
  process.stdout.write(planSummary);
  const summaryPath = scopeArgs.summaryPath ?? process.env.GITHUB_STEP_SUMMARY;
  if (summaryPath) appendFileSync(summaryPath, planSummary, "utf-8");
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, renderPlanLevelsOutput(plan), "utf-8");
}

main();
