import { buildDashboardUrl, DashboardPage } from "../../../../shared/dashboard-link/index.js";
import { isProcessAlive } from "../../../../shared/service-stack/generation-store.js";
import type { IRunResult } from "../../types/run-result-storage-types.js";
import { getRunResultStorageService } from "../run-result-storage-service.js";
import { UserHandoverStateEnum } from "../studio-user-handover-types.js";
import { readLiveStepTrailAsync } from "./live-step-trail.js";
import { readRunView, RunViewError } from "./read-run-view.js";
import { readNewestRuntimeFrameAsync, saveStepFrameAsync } from "./run-progress-frame.js";
import {
  DONE_LIVE_STEP_STATUSES,
  EMPTY_TRAIL_NOTE,
  FALLBACK_FRAME_NOTE,
  IN_PROGRESS_RUN_STATUSES,
  NO_CLOUD_RECORD_NOTE,
  RUN_IN_PROGRESS_LOOKBACK_MS,
  TRAIL_UNREADABLE_NOTE,
} from "./run-view-constants.js";
import {
  type ILiveStep,
  type ILiveStepTrail,
  type IRunningRunLine,
  type IRunProgress,
  type IRunProgressStep,
  type ProgressFrame,
  type RunStepsAnswer,
  RunProgressStatusEnum,
  RunStepsAnswerKindEnum,
} from "./run-view-types.js";

/** A trail read: the trail, or why it could not be had. */
type TrailRead = { trail: ILiveStepTrail } | { stepTextUnavailableReason: string };

const describeError = (error: unknown): string => (error instanceof Error ? error.message : String(error)).split("\n")[0];

/**
 * Whether a stored run has not ended: its status says so and the process that launched it still lives. A run whose
 * launcher died, or that was stored before launchers were recorded, will never end on its own.
 * @param runResult - The stored run.
 */
export function isRunInProgress(runResult: IRunResult): boolean {
  if (!IN_PROGRESS_RUN_STATUSES.has(runResult.status)) return false;
  return runResult.launcherPid !== undefined && isProcessAlive(runResult.launcherPid);
}

const readTrailAsync = async (runResult: IRunResult): Promise<TrailRead> => {
  if (runResult.cloudWorkflowRunId === undefined) {
    const recordFailure = runResult.dashboardRecordFailure ? ` (${runResult.dashboardRecordFailure})` : "";
    return { stepTextUnavailableReason: `${NO_CLOUD_RECORD_NOTE}${recordFailure}` };
  }
  try {
    const trail = await readLiveStepTrailAsync({
      cloudWorkflowRunId: runResult.cloudWorkflowRunId,
      correlationId: runResult.id,
    });
    return trail.steps.length === 0 ? { stepTextUnavailableReason: EMPTY_TRAIL_NOTE } : { trail: trail };
  } catch (error) {
    return { stepTextUnavailableReason: `${TRAIL_UNREADABLE_NOTE}: ${describeError(error)}` };
  }
};

const findLatestStep = (trail: ILiveStepTrail): ILiveStep | null =>
  trail.steps.reduce<ILiveStep | null>(
    (latestStep, step) => (latestStep === null || step.sequence > latestStep.sequence ? step : latestStep),
    null,
  );

const toProgressStep = (step: ILiveStep): IRunProgressStep => ({
  stepNumber: step.stepIndex + 1,
  actionDescription: step.actionDescription,
  status: step.status,
  failureReason: step.failureReason,
});

const resolveProgressStatus = (params: { runResult: IRunResult; trailRead: TrailRead }): RunProgressStatusEnum => {
  if (!isRunInProgress(params.runResult)) return RunProgressStatusEnum.EndedWithoutResult;
  // Studio concludes the record a moment before its launcher records the local result.
  const isServerConcluded = "trail" in params.trailRead && params.trailRead.trail.isRunConcluded;
  if (isServerConcluded) return RunProgressStatusEnum.Finishing;
  if (params.runResult.userHandover?.state === UserHandoverStateEnum.Waiting) return RunProgressStatusEnum.WaitingForPerson;
  return RunProgressStatusEnum.Running;
};

const describeUserHandover = (runResult: IRunResult): string | null => {
  const userHandover = runResult.userHandover;
  if (userHandover?.state !== UserHandoverStateEnum.Waiting) return null;
  return `step ${userHandover.stepNumber}: ${userHandover.instruction}`;
};

const readProgressFrameAsync = async (params: {
  runResult: IRunResult;
  latestStep: ILiveStep | null;
}): Promise<ProgressFrame> =>
  params.latestStep === null
    ? await readNewestRuntimeFrameAsync(params.runResult.id)
    : await saveStepFrameAsync({ runId: params.runResult.id, step: params.latestStep, correlationId: params.runResult.id });

/**
 * Answer for one run that has not ended locally: its latest step, steps done, status and a local frame.
 * @param runResult - The stored run.
 * @returns The run's progress, read from its live step trail, or from Studio's runtime folder without one.
 */
export async function readRunProgressAsync(runResult: IRunResult): Promise<IRunProgress> {
  const trailRead = await readTrailAsync(runResult);
  const latestStep = "trail" in trailRead ? findLatestStep(trailRead.trail) : null;
  const progressFrame = await readProgressFrameAsync({ runResult: runResult, latestStep: latestStep });
  const stepTextUnavailableReason = "stepTextUnavailableReason" in trailRead ? trailRead.stepTextUnavailableReason : null;
  const isFallbackFrame = stepTextUnavailableReason !== null && "framePath" in progressFrame;
  return {
    runId: runResult.id,
    testCaseTitle: runResult.testCaseTitle ?? null,
    status: resolveProgressStatus({ runResult: runResult, trailRead: trailRead }),
    userHandoverLine: describeUserHandover(runResult),
    latestStep: latestStep === null ? null : toProgressStep(latestStep),
    stepsDoneCount: "trail" in trailRead ? trailRead.trail.steps.filter((step) => DONE_LIVE_STEP_STATUSES.has(step.status)).length : 0,
    plannedStepCount: runResult.plannedStepCount ?? null,
    framePath: "framePath" in progressFrame ? progressFrame.framePath : null,
    stepTextUnavailableReason: isFallbackFrame ? `${stepTextUnavailableReason}. ${FALLBACK_FRAME_NOTE}` : stepTextUnavailableReason,
    frameUnavailableReason: "frameUnavailableReason" in progressFrame ? progressFrame.frameUnavailableReason : null,
    dashboardUrl: buildDashboardUrl({
      page: DashboardPage.ScriptDetails,
      projectId: runResult.projectId,
      testCaseId: runResult.cloudTestCaseId,
    }),
  };
}

const readRunningRunLineAsync = async (runResult: IRunResult): Promise<IRunningRunLine> => {
  const trailRead = await readTrailAsync(runResult);
  const latestStep = "trail" in trailRead ? findLatestStep(trailRead.trail) : null;
  return {
    runId: runResult.id,
    testCaseTitle: runResult.testCaseTitle ?? null,
    latestStep: latestStep === null ? null : toProgressStep(latestStep),
  };
};

const findStoredRunsById = (runId: string): IRunResult[] => {
  const storage = getRunResultStorageService();
  const runIds = storage.listRunResultIds();
  const matchingIds = runIds.includes(runId) ? [runId] : runIds.filter((storedRunId) => storedRunId.startsWith(runId));
  return matchingIds
    .map((matchingId) => storage.getRunResult(matchingId))
    .filter((storedRun): storedRun is IRunResult => storedRun !== undefined);
};

/**
 * Answer the steps read for a run id, or for none: mid-run progress for a run that has not ended, one line per run
 * when several are running and none was named, and the post-run view otherwise.
 *
 * A run stored as in progress whose launcher died is answered, when named, as ended without a result; one the server
 * concluded while its launcher lives is answered as finishing.
 * @param runId - Full or partial run id; omitted takes the run in progress, else the newest run.
 * @returns The answer.
 * @throws RunViewError when the run cannot be resolved or read.
 */
export async function readRunStepsAnswerAsync(runId?: string): Promise<RunStepsAnswer> {
  if (runId === undefined) {
    const runningRuns = getRunResultStorageService()
      .listRunResultsModifiedSince(Date.now() - RUN_IN_PROGRESS_LOOKBACK_MS)
      .filter(isRunInProgress);
    if (runningRuns.length === 1) {
      return { kind: RunStepsAnswerKindEnum.InProgress, runProgress: await readRunProgressAsync(runningRuns[0]) };
    }
    if (runningRuns.length > 1) {
      return {
        kind: RunStepsAnswerKindEnum.RunningRuns,
        runningRuns: await Promise.all(runningRuns.map(readRunningRunLineAsync)),
      };
    }
    return { kind: RunStepsAnswerKindEnum.Ended, runView: readRunView() };
  }

  const matchingRuns = findStoredRunsById(runId);
  const unendedRuns = matchingRuns.filter((storedRun) => IN_PROGRESS_RUN_STATUSES.has(storedRun.status));
  if (matchingRuns.length > 1 && unendedRuns.length > 0) {
    throw new RunViewError(
      `Run id "${runId}" matches ${matchingRuns.length} runs (${matchingRuns.slice(0, 3).map((storedRun) => storedRun.id).join(", ")}…). Use more characters.`,
    );
  }
  if (unendedRuns.length === 1) {
    return { kind: RunStepsAnswerKindEnum.InProgress, runProgress: await readRunProgressAsync(unendedRuns[0]) };
  }
  return { kind: RunStepsAnswerKindEnum.Ended, runView: readRunView(runId) };
}
