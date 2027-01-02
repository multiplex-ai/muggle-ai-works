import { RUN_PROGRESS_STATUS_LABELS, RUN_VIEW_DASHBOARD_LINK_LABEL } from "./run-view-constants.js";
import type { IRunningRunLine, IRunProgress, IRunProgressStep } from "./run-view-types.js";

const formatStep = (step: IRunProgressStep): string => {
  const failure = step.failureReason ? ` — ${step.failureReason}` : "";
  return `step ${step.stepNumber} ${step.status}: ${step.actionDescription}${failure}`;
};

/**
 * Render a run in progress as plain text: status, latest step, steps done, then the frame.
 * @param runProgress - The run's progress.
 * @returns The rendered text.
 */
export function renderRunProgressText(runProgress: IRunProgress): string {
  const stepsDone =
    runProgress.plannedStepCount === null
      ? `${runProgress.stepsDoneCount} steps done`
      : `${runProgress.stepsDoneCount} of ${runProgress.plannedStepCount} steps done`;
  const statusLine = runProgress.userHandoverLine
    ? `${RUN_PROGRESS_STATUS_LABELS[runProgress.status]} — ${runProgress.userHandoverLine}`
    : RUN_PROGRESS_STATUS_LABELS[runProgress.status];
  return [
    `Run ${runProgress.runId}${runProgress.testCaseTitle ? ` — ${runProgress.testCaseTitle}` : ""}`,
    `Status: ${statusLine} · ${stepsDone}`,
    `Latest: ${runProgress.latestStep ? formatStep(runProgress.latestStep) : "no step yet"}`,
    ...(runProgress.stepTextUnavailableReason ? [runProgress.stepTextUnavailableReason] : []),
    `Frame: ${runProgress.framePath ?? runProgress.frameUnavailableReason}`,
    `${RUN_VIEW_DASHBOARD_LINK_LABEL}: ${runProgress.dashboardUrl}`,
  ].join("\n");
}

/**
 * Render the runs in progress as one line each: id, test case, latest step.
 * @param runningRuns - The runs in progress.
 * @returns The rendered text.
 */
export function renderRunningRunsText(runningRuns: IRunningRunLine[]): string {
  const runLines = runningRuns.map((runningRun) => {
    const latest = runningRun.latestStep ? formatStep(runningRun.latestStep) : "no step text";
    return `- ${runningRun.runId} · ${runningRun.testCaseTitle ?? "test case unrecorded"} · ${latest}`;
  });
  return [`${runningRuns.length} runs in progress; ask again with the run id you want:`, ...runLines].join("\n");
}
