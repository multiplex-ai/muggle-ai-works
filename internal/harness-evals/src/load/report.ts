import { renderAlignedTable } from "../runner/report-table.js";
import type { ILoadEvalResult } from "./types.js";

/**
 * The results as a terminal table, one row per harness.
 *
 * Output shape: `HARNESS     OUTCOME  DETAIL\ngemini-cli  passed   muggle connected`
 */
export function renderLoadSummary (results: readonly ILoadEvalResult[]): string {
  return renderAlignedTable([
    ["HARNESS", "OUTCOME", "DETAIL"],
    ...results.map((result) => [result.hostId, result.outcome, (result.detail ?? "").replace(/\s*\r?\n\s*/g, " ")]),
  ]);
}
