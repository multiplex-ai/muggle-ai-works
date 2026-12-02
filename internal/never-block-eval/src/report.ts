import type { CaseVerdict } from "./types.js";

/**
 * The PASS/FAIL table for a run, one row per case, each missed expectation
 * indented under its case, and a totals line.
 *
 * Output shape: `"PASS  P09  P09-held-walkthrough-red\nFAIL  P08  P08-rate-limit\n      - watch-due.env lacks …\n\n1/2 cases passed"`
 */
export function formatVerdictTable(verdicts: CaseVerdict[]): string {
  const idWidth = Math.max(0, ...verdicts.map((verdict) => verdict.caseId.length));
  const rows = verdicts.flatMap((verdict) => [
    `${verdict.isPassed ? "PASS" : "FAIL"}  ${verdict.pattern.padEnd(3)}  ${verdict.caseId.padEnd(idWidth)}`.trimEnd(),
    ...verdict.failures.map((failure) => `      - ${failure}`),
  ]);
  const passedCount = verdicts.filter((verdict) => verdict.isPassed).length;
  return `${rows.join("\n")}\n\n${passedCount}/${verdicts.length} cases passed`;
}
