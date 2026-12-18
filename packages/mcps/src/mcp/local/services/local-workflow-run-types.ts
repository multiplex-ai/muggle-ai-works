import type { RunStopReasonEnum } from "./execution-stop-types.js";

/** Workflow type of a local generation or replay; the values are prompt-service's `WorkflowTypeEnum` strings Studio routes on. */
export enum LocalRunWorkflowTypeEnum {
  TestScriptGeneration = "Test Script Generation Workflow",
  TestScriptReplay = "Test Script Replay Workflow",
}

/** Status the MCP concludes a local run's cloud record with when Studio exited without publishing. */
export enum LocalWorkflowRunConclusionStatusEnum {
  Failed = "FAILED",
  Cancelled = "CANCELLED",
}

/** Body of `POST /v1/protected/workflowRun/local`, which creates a local run's `RUNNING` cloud record. */
export interface ILocalWorkflowRunCreateRequest {
  projectId: string;
  testCaseId: string;
  workflowType: LocalRunWorkflowTypeEnum;
  /** The cloud test script a replay replays; absent for a generation, whose script exists only locally. */
  testScriptId?: string;
  /** The cloud action script a replay replays; absent for a generation. */
  actionScriptId?: string;
  useCaseId?: string;
  name?: string;
}

/** Response of `POST /v1/protected/workflowRun/local`. */
export interface ILocalWorkflowRunCreateResponse {
  workflowRunId: string;
  shortId: string;
}

/** Body of `POST /v1/protected/workflowRun/:workflowRunId/local/conclude`. */
export interface ILocalWorkflowRunConcludeRequest {
  status: LocalWorkflowRunConclusionStatusEnum;
  error?: string;
}

/** How a Studio process ended, as far as concluding its cloud record needs to know. */
export interface IStudioExitOutcome {
  exitCode: number;
  /** Set when the MCP asked the run to stop. */
  stopReason?: RunStopReasonEnum;
}

/** The outcome of creating a local run's cloud record. */
export interface ILocalWorkflowRunStart {
  /** The record's workflow run id; absent when it could not be created. */
  cloudWorkflowRunId?: string;
  /** Why the record could not be created; absent when it was. */
  dashboardRecordFailure?: string;
}
