/**
 * CLI entrypoint for the taste-check eval: for every scenario of every predefined discipline in
 * muggle-ai-brain/eval/taste-check-eval/scenarios, makes the artifact through the shipped recorder hooks, runs the
 * shipped artifact check with its real judge, and grades each rep for the artifact left unchecked, rows missed, rows
 * misread and findings that name nothing to change. It also scores each scenario's checks for time and judge spend.
 * Prints a Markdown report, writes `<Discipline>.results.json` per suite and the performance score beside them, and
 * exits non-zero when a scenario passes fewer reps than the threshold or its checks exceed a budget.
 *
 * Usage:
 *   tsx internal/taste-check-eval/src/run.ts [--brain-dir <dir> | --scenarios-dir <dir>] [--discipline Email,Code]
 *     [--scenario <name>] [--runs 5] [--concurrency 8] [--results-dir <dir>]
 *
 * Needs bash, `claude` signed in, ffmpeg, and a regular and bold TrueType font to draw the scenarios' pictures.
 */

import * as fs from "node:fs";
import { join } from "node:path";

import { parseTasteEvalCliArgs } from "./cli-args.js";
import {
  TASTE_EVAL_CHECK_BUDGETS,
  TASTE_EVAL_PASS_THRESHOLD,
  TASTE_EVAL_PERFORMANCE_RESULTS_FILE_NAME,
  TASTE_EVAL_RESULTS_FILE_SUFFIX,
  TASTE_EVAL_SKIPPED_PREFIX,
} from "./constants.js";
import { formatTasteEvalPerformanceReport, scoreTasteEvalCheckPerformance } from "./performance-score.js";
import { runTasteEvalReps } from "./rep-pool.js";
import { formatTasteEvalReport, summarizeTasteEvalScenario } from "./report.js";
import { loadTasteEvalSuites } from "./scenario-loader.js";
import type { ITasteEvalRepRequest, ITasteEvalSuiteResult } from "./types.js";

async function main(): Promise<number> {
  const cliArgs = parseTasteEvalCliArgs(process.argv.slice(2));
  const loadedSuites = loadTasteEvalSuites(cliArgs.scenariosDir, cliArgs.disciplines, cliArgs.scenarioName);
  if (loadedSuites.length === 0) {
    console.log(`${TASTE_EVAL_SKIPPED_PREFIX} no scenario suite matched in ${cliArgs.scenariosDir}`);
    return 0;
  }
  const requests: ITasteEvalRepRequest[] = loadedSuites.flatMap((loadedSuite) =>
    loadedSuite.suite.scenarios.flatMap((scenario) =>
      Array.from({ length: cliArgs.runs }, (_, runIndex) => ({ suiteFilePath: loadedSuite.filePath, scenarioName: scenario.name, repIndex: runIndex + 1 })),
    ),
  );
  const repResults = await runTasteEvalReps(requests, cliArgs.concurrency);
  const suiteResults: ITasteEvalSuiteResult[] = loadedSuites.map((loadedSuite) => {
    const scenarios = loadedSuite.suite.scenarios.map((scenario) =>
      summarizeTasteEvalScenario(
        scenario.name,
        repResults.filter((_, requestIndex) => requests[requestIndex].suiteFilePath === loadedSuite.filePath && requests[requestIndex].scenarioName === scenario.name),
        TASTE_EVAL_PASS_THRESHOLD,
      ),
    );
    return {
      discipline: loadedSuite.suite.discipline,
      runsPerScenario: cliArgs.runs,
      passThreshold: TASTE_EVAL_PASS_THRESHOLD,
      isPassed: scenarios.every((scenario) => scenario.isPassed),
      scenarios: scenarios,
    };
  });
  const performanceScore = scoreTasteEvalCheckPerformance(suiteResults, TASTE_EVAL_CHECK_BUDGETS);
  fs.mkdirSync(cliArgs.resultsDir, { recursive: true });
  for (const suiteResult of suiteResults) {
    fs.writeFileSync(join(cliArgs.resultsDir, `${suiteResult.discipline}${TASTE_EVAL_RESULTS_FILE_SUFFIX}`), JSON.stringify(suiteResult, null, 2));
  }
  fs.writeFileSync(join(cliArgs.resultsDir, TASTE_EVAL_PERFORMANCE_RESULTS_FILE_NAME), JSON.stringify(performanceScore, null, 2));
  console.log(`${formatTasteEvalReport(suiteResults)}\n\n${formatTasteEvalPerformanceReport(performanceScore)}`);
  return suiteResults.every((suiteResult) => suiteResult.isPassed) && performanceScore.isWithinBudget ? 0 : 1;
}

main().then(
  (exitCode) => {
    process.exitCode = exitCode;
  },
  (error: unknown) => {
    console.error(`taste-check-eval: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
  },
);
