import { getRunResultStorageService } from "../../local/services/index.js";
import type { IRunResult } from "../../local/types/run-result-storage-types.js";
import { formatRunUserHandoverLine } from "./user-handover-line.js";
import { RUN_WAITING_NEXT_STEP_SENTENCE } from "./run-report-constants.js";

/**
 * Format a stored local run as the execute tools report it, for a run that waits or has ended: its id, status, the
 * dashboard link, the handover line and any error.
 *
 * @param runResult - The stored run.
 * @returns The report.
 *
 * Output shape: `## Local run waiting for the person\n\n**Run ID:** …\n**Status:** running\nWaiting for you in the Muggle Test window: …`
 */
export function formatStoredRunReport(runResult: IRunResult): string {
  const isRunInProgress = runResult.status === "pending" || runResult.status === "running";
  return [
    isRunInProgress ? "## Local run waiting for the person" : `## Local run ${runResult.status}`,
    "",
    `**Run ID:** ${runResult.id}`,
    runResult.testScriptId ? `**Test Script ID:** ${runResult.testScriptId}` : "",
    `**Status:** ${runResult.status}`,
    runResult.executionTimeMs !== undefined ? `**Duration:** ${runResult.executionTimeMs}ms` : "",
    runResult.viewUrl ? `**View URL:** ${runResult.viewUrl}` : "",
    formatRunUserHandoverLine(runResult),
    runResult.errorMessage ? `**Error:** ${runResult.errorMessage}` : "",
    isRunInProgress ? RUN_WAITING_NEXT_STEP_SENTENCE : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Format the report of a run the launching call returned from at its first wait.
 *
 * @param runId - The run.
 * @returns The report, or a line saying the record is not readable yet.
 */
export function formatWaitingRunReport(runId: string): string {
  const runResult = getRunResultStorageService().getRunResult(runId);
  return runResult ? formatStoredRunReport(runResult) : `Run ${runId} is waiting; its record is not readable yet.`;
}
