/** Sums reps into scenario and suite results, and renders them as Markdown. */

import { TASTE_EVAL_REPORT_MAX_DETAILS } from "./constants.js";
import { TasteEvalFailureKind, type ITasteEvalRepResult, type ITasteEvalScenarioResult, type ITasteEvalSuiteResult } from "./types.js";

const FAILURE_KIND_COLUMNS: readonly { kind: TasteEvalFailureKind; heading: string }[] = [
  { kind: TasteEvalFailureKind.Missed, heading: "Missed" },
  { kind: TasteEvalFailureKind.Misread, heading: "Misread" },
  { kind: TasteEvalFailureKind.NotActionable, heading: "Not actionable" },
  { kind: TasteEvalFailureKind.NotTriggered, heading: "Not triggered" },
  { kind: TasteEvalFailureKind.Unchecked, heading: "Unchecked" },
];

/**
 * A scenario's reps summed: its pass rate against the threshold, and how many reps failed each way.
 * @param scenarioName - The scenario.
 * @param reps - Its reps.
 * @param passThreshold - Share of reps that must pass.
 * @returns The result; a scenario with no reps fails.
 */
export function summarizeTasteEvalScenario(scenarioName: string, reps: readonly ITasteEvalRepResult[], passThreshold: number): ITasteEvalScenarioResult {
  const passRate = reps.length === 0 ? 0 : reps.filter((rep) => rep.isPassed).length / reps.length;
  const failureCounts = Object.fromEntries(
    Object.values(TasteEvalFailureKind).map((kind) => [kind, reps.filter((rep) => rep.failures.some((failure) => failure.kind === kind)).length]),
  ) as Record<TasteEvalFailureKind, number>;
  return {
    name: scenarioName,
    passRate: passRate,
    isPassed: reps.length > 0 && passRate >= passThreshold,
    failureCounts: failureCounts,
    reps: [...reps].sort((left, right) => left.repIndex - right.repIndex),
  };
}

function listFailureDetails(scenario: ITasteEvalScenarioResult): string[] {
  return scenario.reps
    .flatMap((rep) => rep.failures.map((failure) => `rep ${rep.repIndex} · ${failure.kind}${failure.preferenceId ? ` ${failure.preferenceId}` : ""}: ${failure.detail}`))
    .slice(0, TASTE_EVAL_REPORT_MAX_DETAILS);
}

/**
 * The suites as one Markdown report: a row per scenario with its pass count and each failure kind's count, then the
 * first failures of every scenario that fell below the threshold.
 * @param suiteResults - The suites.
 * @returns The report.
 */
export function formatTasteEvalReport(suiteResults: readonly ITasteEvalSuiteResult[]): string {
  const lines = [
    "### Taste check eval",
    "",
    `| Discipline | Scenario | Passed | ${FAILURE_KIND_COLUMNS.map((column) => column.heading).join(" | ")} |`,
    `| --- | --- | --- | ${FAILURE_KIND_COLUMNS.map(() => "---").join(" | ")} |`,
  ];
  for (const suiteResult of suiteResults) {
    for (const scenario of suiteResult.scenarios) {
      const passedCount = scenario.reps.filter((rep) => rep.isPassed).length;
      const counts = FAILURE_KIND_COLUMNS.map((column) => String(scenario.failureCounts[column.kind])).join(" | ");
      lines.push(`| ${suiteResult.discipline} | ${scenario.name} | ${passedCount}/${scenario.reps.length} ${scenario.isPassed ? "✅" : "❌"} | ${counts} |`);
    }
  }
  const failingScenarios = suiteResults.flatMap((suiteResult) =>
    suiteResult.scenarios.filter((scenario) => !scenario.isPassed).map((scenario) => ({ discipline: suiteResult.discipline, scenario: scenario })),
  );
  for (const { discipline, scenario } of failingScenarios) {
    lines.push("", `**${discipline} › ${scenario.name}**`, ...listFailureDetails(scenario).map((detail) => `- ${detail}`));
  }
  const passThreshold = suiteResults[0]?.passThreshold ?? 0;
  lines.push("", `A scenario passes when at least ${Math.round(passThreshold * 100)}% of its reps pass.`);
  return lines.join("\n");
}
