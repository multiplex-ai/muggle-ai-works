/** Scores each scenario's turn-end checks against the time and spend budgets, and renders the score as Markdown. */

import type { ITasteEvalCheckBudgets, ITasteEvalCheckScore, ITasteEvalPerformanceScore, ITasteEvalSuiteResult } from "./types.js";

function medianOf(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  const middleIndex = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middleIndex] : (sorted[middleIndex - 1] + sorted[middleIndex]) / 2;
}

function meanOf(values: readonly number[]): number {
  return values.length === 0 ? 0 : values.reduce((total, value) => total + value, 0) / values.length;
}

function formatSeconds(milliseconds: number): string {
  return `${(milliseconds / 1_000).toFixed(1)} s`;
}

function formatDollars(dollars: number): string {
  return `$${dollars.toFixed(4)}`;
}

/**
 * Every scenario's checks scored: how many finished within the time budget, their median and longest time, and their
 * mean judge calls and spend. A scenario whose reps ran no check fails.
 * @param suiteResults - The run's suites, their reps carrying what each check took.
 * @param budgets - What a check may take.
 * @returns The score.
 */
export function scoreTasteEvalCheckPerformance(
  suiteResults: readonly ITasteEvalSuiteResult[],
  budgets: ITasteEvalCheckBudgets,
): ITasteEvalPerformanceScore {
  const scenarios: ITasteEvalCheckScore[] = suiteResults.flatMap((suiteResult) =>
    suiteResult.scenarios.map((scenario) => {
      const checks = scenario.reps.flatMap((rep) => (rep.checkPerformance ? [rep.checkPerformance] : []));
      const checkTimesMs = checks.map((check) => check.checkMs);
      const withinBudgetCount = checkTimesMs.filter((checkMs) => checkMs <= budgets.checkMs).length;
      const meanJudgeCostUsd = meanOf(checks.map((check) => check.judgeCostUsd));
      return {
        discipline: suiteResult.discipline,
        scenarioName: scenario.name,
        checkCount: checks.length,
        withinBudgetCount: withinBudgetCount,
        medianCheckMs: medianOf(checkTimesMs),
        maxCheckMs: checkTimesMs.length === 0 ? 0 : Math.max(...checkTimesMs),
        meanJudgeCallCount: meanOf(checks.map((check) => check.judgeCallCount)),
        meanJudgeCostUsd: meanJudgeCostUsd,
        isWithinBudget: checks.length > 0 && withinBudgetCount / checks.length >= budgets.withinShare && meanJudgeCostUsd <= budgets.checkCostUsd,
      };
    }),
  );
  return { budgets: budgets, scenarios: scenarios, isWithinBudget: scenarios.every((scenario) => scenario.isWithinBudget) };
}

/**
 * The score as a Markdown section: a row per scenario, then the budgets it was held to.
 * @param performanceScore - The score.
 * @returns The section.
 */
export function formatTasteEvalPerformanceReport(performanceScore: ITasteEvalPerformanceScore): string {
  const { budgets } = performanceScore;
  const lines = [
    "### Turn-end check performance",
    "",
    `| Discipline | Scenario | Within ${formatSeconds(budgets.checkMs)} | Check median | Check max | Judge calls | Spend per check |`,
    "| --- | --- | --- | --- | --- | --- | --- |",
  ];
  for (const scenario of performanceScore.scenarios) {
    lines.push(
      `| ${scenario.discipline} | ${scenario.scenarioName} | ${scenario.withinBudgetCount}/${scenario.checkCount} ${scenario.isWithinBudget ? "✅" : "❌"} | ${formatSeconds(scenario.medianCheckMs)} | ${formatSeconds(scenario.maxCheckMs)} | ${scenario.meanJudgeCallCount.toFixed(1)} | ${formatDollars(scenario.meanJudgeCostUsd)} |`,
    );
  }
  lines.push(
    "",
    `A scenario's checks pass when at least ${Math.round(budgets.withinShare * 100)}% finish within ${formatSeconds(budgets.checkMs)}, while the turn-end companion still waits to wake the agent with their findings, and their judge calls average at most ${formatDollars(budgets.checkCostUsd)}.`,
  );
  return lines.join("\n");
}
