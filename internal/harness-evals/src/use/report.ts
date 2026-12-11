import { renderAlignedTable } from "../runner/report-table.js";
import type { IUseEvalResult } from "./types.js";

/**
 * The results as a terminal table: one row per scenario a harness ran, or one row naming why it skipped.
 *
 * Output shape: `HARNESS     SCENARIO           OUTCOME  REPS  FAILURES\ngemini-cli  muggle-test-diff   passed   2/3   skill-not-fetched`
 */
export function renderUseSummary (results: readonly IUseEvalResult[]): string {
  return renderAlignedTable([
    ["HARNESS", "SCENARIO", "OUTCOME", "REPS", "FAILURES"],
    ...results.flatMap((result) => (result.scenarioResults.length === 0
      ? [[result.hostId, "-", result.outcome, "-", result.detail ?? ""]]
      : result.scenarioResults.map((scenarioResult) => [
        result.hostId,
        scenarioResult.scenarioId,
        scenarioResult.outcome,
        `${scenarioResult.passedReps}/${scenarioResult.repResults.length} (need ${scenarioResult.requiredPassingReps})`,
        scenarioResult.repResults.flatMap((repResult) => (repResult.failure ? [repResult.failure] : [])).join(", "),
      ]))),
  ]);
}
