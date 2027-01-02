import type { HostFormRequester } from "../../../shared/types.js";
import { getRunResultStorageService } from "../../local/services/index.js";
import { presentInputRequestAsync } from "../../local/services/input-request/input-request-presentation.js";
import { isIosRunResult } from "../../local/services/ios-run-wording.js";
import { ensureMcpTempDirAsync } from "../../local/services/mcp-temp-dir.js";
import { UserHandoverStateEnum } from "../../local/services/studio-user-handover-types.js";
import type { IRunResult } from "../../local/types/run-result-storage-types.js";
import { formatIosRunOutcomeLines } from "./ios-run-outcome-lines.js";
import { formatInputRequestReport } from "./input-request-report.js";
import { formatRunUserHandoverLine, formatUserHandoverLine } from "./user-handover-line.js";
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
    ...(isIosRunResult(runResult) ? formatIosRunOutcomeLines(runResult) : []),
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
 * Report a run that waits or has ended. A wait at an input request is first presented by Muggle Works (the host's
 * form, the chat, or its secret entry page), and the report says how the person answers it; any other run is reported
 * as stored.
 *
 * @param params.runResult - The stored run.
 * @param params.requestHostForm - Shows a form in the calling host; absent when the host cannot.
 * @returns The report.
 */
export async function reportRunAtWaitOrEndAsync(params: {
  runResult: IRunResult;
  requestHostForm?: HostFormRequester;
}): Promise<string> {
  const { runResult } = params;
  const userHandover = runResult.userHandover;
  const isRunInProgress = runResult.status === "pending" || runResult.status === "running";
  if (!isRunInProgress || userHandover?.state !== UserHandoverStateEnum.Waiting || userHandover.inputRequest === undefined) {
    return formatStoredRunReport(runResult);
  }
  const presentation = await presentInputRequestAsync({
    runId: runResult.id,
    userHandover: userHandover,
    tempDir: await ensureMcpTempDirAsync(),
    requestHostForm: params.requestHostForm,
    formatOutcomeLine: formatUserHandoverLine,
  });
  return formatInputRequestReport({ runResult: runResult, presentation: presentation });
}

/**
 * Report a run the launching call returned from at its first wait, presenting an input request as
 * `reportRunAtWaitOrEndAsync` does.
 *
 * @param params.runId - The run.
 * @param params.requestHostForm - Shows a form in the calling host; absent when the host cannot.
 * @returns The report, or a line saying the record is not readable yet.
 */
export async function reportWaitingRunAsync(params: {
  runId: string;
  requestHostForm?: HostFormRequester;
}): Promise<string> {
  const runResult = getRunResultStorageService().getRunResult(params.runId);
  if (runResult === undefined) return `Run ${params.runId} is waiting; its record is not readable yet.`;
  return await reportRunAtWaitOrEndAsync({ runResult: runResult, requestHostForm: params.requestHostForm });
}
