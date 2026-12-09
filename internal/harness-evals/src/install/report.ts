import type { IInstallEvalResult } from "./types.js";

/**
 * The results as a terminal table, each failed check listed under its harness.
 *
 * Output shape: `HARNESS       OUTCOME  VALIDATED BY  NOTE\nmistral-vibe  passed   config-parse  no harness command lists servers…`
 */
export function renderInstallSummary (results: readonly IInstallEvalResult[]): string {
  const tableRows = [
    ["HARNESS", "OUTCOME", "VALIDATED BY", "NOTE"],
    ...results.map((result) => [result.hostId, result.outcome, result.validationMethod ?? "-", result.note ?? ""]),
  ];
  const columnWidths = tableRows[0].map((_heading, columnIndex) => Math.max(...tableRows.map((tableRow) => tableRow[columnIndex].length)));
  const tableLines = tableRows.map((tableRow) => tableRow.map((cell, columnIndex) => cell.padEnd(columnWidths[columnIndex])).join("  ").trimEnd());
  const failureLines = results.flatMap((result) => result.checks
    .filter((check) => !check.isPassed)
    .map((check) => `  ${result.hostId}: ${check.description}${check.detail ? ` — ${check.detail}` : ""}`));
  return [...tableLines, ...(failureLines.length > 0 ? ["", "Failed checks:", ...failureLines] : [])].join("\n");
}
