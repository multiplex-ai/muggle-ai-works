import { renderAlignedTable } from "../runner/report-table.js";
import type { IInstallEvalResult } from "./types.js";

/**
 * The results as a terminal table, each failed check listed under its harness.
 *
 * Output shape: `HARNESS       OUTCOME  VALIDATED BY  NOTE\nmistral-vibe  passed   config-parse  no harness command lists servers…`
 */
export function renderInstallSummary (results: readonly IInstallEvalResult[]): string {
  const resultTable = renderAlignedTable([
    ["HARNESS", "OUTCOME", "VALIDATED BY", "NOTE"],
    ...results.map((result) => [result.hostId, result.outcome, result.validationMethod ?? "-", result.note ?? ""]),
  ]);
  const failureLines = results.flatMap((result) => result.checks
    .filter((check) => !check.isPassed)
    .map((check) => `  ${result.hostId}: ${check.description}${check.detail ? ` — ${check.detail}` : ""}`));
  return [resultTable, ...(failureLines.length > 0 ? ["", "Failed checks:", ...failureLines] : [])].join("\n");
}
