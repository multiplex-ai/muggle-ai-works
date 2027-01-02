/**
 * One step of a run, paired with the frame it produced.
 */
export interface IRunViewStep {
  /** Zero-based position in the action script. */
  index: number;

  /** Operation the agent performed, e.g. "navigate", "click", "captureInfo". */
  action: string;

  /** The agent's own one-line account of why it took this step. */
  explanation: string;

  /** Absolute path to this step's screenshot, or null when the run recorded none. */
  screenshotPath: string | null;

  /** Target of a navigate step, when the operation carried one. */
  url: string | null;
}

/**
 * A run as the viewer presents it: what the agent did, beside what it concluded.
 */
export interface IRunView {
  /** Run id, as named by its session directory. */
  runId: string;

  /** Absolute path to the session directory the run was read from. */
  sessionPath: string;

  /** Test case title the run was generated or replayed for, when recorded. */
  title: string | null;

  /**
   * Outcome the run storage recorded, or null when it recorded none. Deliberately not the action
   * script's own `status` field, which describes the script and reads "active" for a failed run.
   */
  status: string | null;

  /** The run's closing verdict — the claim the steps below should be read against. */
  verdict: string | null;

  /** The run's page on the dashboard of the lane that published it, or null for an unpublished run. */
  viewUrl: string | null;

  /** Steps in execution order. */
  steps: IRunViewStep[];

  /** How many screenshots the session holds, which exceeds the step count. */
  screenshotCount: number;
}

/** Where one step of a run's live step trail stands; prompt-service's `LiveStepStatusEnum` strings. */
export enum LiveStepStatusEnum {
  Running = "RUNNING",
  Passed = "PASSED",
  Failed = "FAILED",
  /** The run concluded while the step was still running. */
  NotFinished = "NOT_FINISHED",
}

/** One step of a run's live step trail, as `GET /workflowRun/:id/live-steps` returns it. */
export interface ILiveStep {
  /** The step's position in the run, from 0. */
  stepIndex: number;
  /** Order of the trail's last write to this step; the highest sequence is the latest step. */
  sequence: number;
  actionDescription: string;
  /** Storage URL of the page right before the step's action marker was drawn. */
  cleanScreenshotUrl: string;
  status: LiveStepStatusEnum;
  failureReason: string | null;
}

/** A run's live step trail, as `GET /workflowRun/:id/live-steps` returns it. */
export interface ILiveStepTrail {
  steps: ILiveStep[];
  latestSequence: number;
  isRunConcluded: boolean;
  runShortId: string | null;
}

/** Where a run that has not ended locally stands. */
export enum RunProgressStatusEnum {
  Running = "running",
  /** Studio handed the browser to the person and waits for them. */
  WaitingForPerson = "waiting_for_person",
  /** The server concluded the run and its launcher still lives: the local result is being recorded. */
  Finishing = "finishing",
  /** The local run still reads as running but its launching process died: it will never record a result. */
  EndedWithoutResult = "ended_without_result",
}

/** The latest step of a run in progress. */
export interface IRunProgressStep {
  /** 1-based step number. */
  stepNumber: number;
  actionDescription: string;
  status: LiveStepStatusEnum;
  failureReason: string | null;
}

/**
 * A run that has not ended locally, as the steps read answers for it.
 *
 * Output shape: `{ runId: "9f…", status: "running", latestStep: { stepNumber: 4, actionDescription: "Click Save",
 *   status: "RUNNING", failureReason: null }, stepsDoneCount: 3, plannedStepCount: 12,
 *   framePath: "/home/me/.muggle-ai/run-progress-frames/9f…/step-004-1a2b3c4d.jpg", stepTextUnavailableReason: null }`
 */
export interface IRunProgress {
  runId: string;
  testCaseTitle: string | null;
  status: RunProgressStatusEnum;
  /** What the run waits for, when it waits for the person. */
  userHandoverLine: string | null;
  /** Null when the trail has no step, or could not be read. */
  latestStep: IRunProgressStep | null;
  /** Steps that passed or failed. */
  stepsDoneCount: number;
  /** Steps a replay replays; null for a generation. */
  plannedStepCount: number | null;
  /** Local image of the latest step: its clean frame, or Studio's newest frame on the fallback. */
  framePath: string | null;
  /** Why step text is missing, when the answer fell back to Studio's runtime folder; null otherwise. */
  stepTextUnavailableReason: string | null;
  /** Why no frame could be returned; null when one was. */
  frameUnavailableReason: string | null;
  /** The run's test case on the dashboard, for the person. */
  dashboardUrl: string;
}

/** One run in progress, as the steps read lists it when several are running and none was named. */
export interface IRunningRunLine {
  runId: string;
  testCaseTitle: string | null;
  latestStep: IRunProgressStep | null;
}

/** Which answer the steps read gives. */
export enum RunStepsAnswerKindEnum {
  /** The run has ended: the post-run view. */
  Ended = "ended",
  /** One run in progress. */
  InProgress = "in_progress",
  /** Several runs in progress and none named: one line each, no frames. */
  RunningRuns = "running_runs",
}

/** The steps read's answer for a run id, or for none. */
export type RunStepsAnswer =
  | { kind: RunStepsAnswerKindEnum.Ended; runView: IRunView }
  | { kind: RunStepsAnswerKindEnum.InProgress; runProgress: IRunProgress }
  | { kind: RunStepsAnswerKindEnum.RunningRuns; runningRuns: IRunningRunLine[] };

/** A frame for a progress answer: its local path, or why there is none. */
export type ProgressFrame = { framePath: string } | { frameUnavailableReason: string };
