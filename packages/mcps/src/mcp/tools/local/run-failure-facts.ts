import { RUN_TIME_LIMIT_STOP_MESSAGE_PREFIX } from "../../local/services/execution-stop-constants.js";
import { RunStopReasonEnum } from "../../local/services/execution-stop-types.js";
import { LocalRunTerminalOutcome, StudioVerdict } from "../../local/types/enums.js";
import type { IRunResult } from "../../local/types/run-result-storage-types.js";
import type { ILocalRunFailureFacts } from "./run-failure-facts-types.js";
import { resolveStudioVerdictStatus } from "./studio-verdict-line.js";

// A generation stores the steps it executed, in order, so it stopped on its last one. A replay stores the whole
// input script, which says nothing about how far the run got.
function resolveFailedStepIndex(storedRunResult: IRunResult): number | undefined {
  if (storedRunResult.runType !== "generation") {
    return undefined;
  }
  const recordedSteps = (storedRunResult.studioReturnedResult as { steps?: unknown } | undefined)?.steps;
  return Array.isArray(recordedSteps) && recordedSteps.length > 0 ? recordedSteps.length - 1 : undefined;
}

function isTimeLimitStop(storedRunResult: IRunResult, verdictStatus: string | undefined): boolean {
  return (
    storedRunResult.stopReason === RunStopReasonEnum.Timeout ||
    verdictStatus === StudioVerdict.Timeout ||
    // A run stored before its stop reason was kept says so only in its message.
    (storedRunResult.errorMessage?.startsWith(RUN_TIME_LIMIT_STOP_MESSAGE_PREFIX) ?? false)
  );
}

// A cancel is the person's own act; an empty wallet is why a run that then hit its time limit made no progress.
function resolveTerminalOutcome(storedRunResult: IRunResult): LocalRunTerminalOutcome | undefined {
  if (storedRunResult.status === "cancelled" || storedRunResult.stopReason === RunStopReasonEnum.Cancelled) {
    return LocalRunTerminalOutcome.Cancelled;
  }
  const verdictStatus = resolveStudioVerdictStatus(storedRunResult.studioReturnedResult);
  if (verdictStatus === StudioVerdict.InsufficientBalance) {
    return LocalRunTerminalOutcome.InsufficientBalance;
  }
  return isTimeLimitStop(storedRunResult, verdictStatus) ? LocalRunTerminalOutcome.Timeout : undefined;
}

/**
 * Derives, from what a stored local run records, the step it stopped on and how it was ended — the facts its
 * cloud upload reports so the backend names the step and the cause, as it does for a cloud run.
 *
 * @param storedRunResult - The stored run.
 * @returns The facts the run records; empty for a run that passed or is still in flight.
 *
 * Output shape: `{ failedStepIndex: 10, terminalOutcome: "timeout" }`
 */
export function resolveLocalRunFailureFacts(storedRunResult: IRunResult): ILocalRunFailureFacts {
  if (storedRunResult.status !== "failed" && storedRunResult.status !== "cancelled") {
    return {};
  }
  const failedStepIndex = resolveFailedStepIndex(storedRunResult);
  const terminalOutcome = resolveTerminalOutcome(storedRunResult);
  return {
    ...(failedStepIndex !== undefined && { failedStepIndex: failedStepIndex }),
    ...(terminalOutcome !== undefined && { terminalOutcome: terminalOutcome }),
  };
}

/**
 * The report lines naming a stored run's failure facts, worded with the upload fields that carry them.
 *
 * @param failureFacts - The run's facts, from {@link resolveLocalRunFailureFacts}.
 * @returns The non-empty lines.
 *
 * Output shape: `["**Failed step:** 11 (failedStepIndex 10)", "**Terminal outcome:** timeout"]`
 */
export function formatRunFailureFactLines(failureFacts: ILocalRunFailureFacts): string[] {
  return [
    failureFacts.failedStepIndex !== undefined
      ? `**Failed step:** ${failureFacts.failedStepIndex + 1} (failedStepIndex ${failureFacts.failedStepIndex})`
      : "",
    failureFacts.terminalOutcome !== undefined ? `**Terminal outcome:** ${failureFacts.terminalOutcome}` : "",
  ].filter(Boolean);
}
