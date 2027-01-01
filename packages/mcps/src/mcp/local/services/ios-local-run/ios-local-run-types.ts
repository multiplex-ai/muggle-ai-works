import type { StudioJobPriorityEnum } from "../../../../shared/queue-priority/queue-priority-types.js";
import type { IIosLocalRunSecretReference, IIosLocalRunToolPaths } from "../../types/ios-local-run-types.js";
import type { IIosRunResult } from "../../types/run-result-storage-types.js";
import type { IElectronExecutionResult } from "../execution-service.js";
import type { IStudioLaunch } from "../studio-run-session-types.js";

export interface IIosLocalRunRequest {
  /** Absolute path of the simulator `.app` bundle. */
  appPath: string;
  title: string;
  /** Plain-language task, expected result included. */
  task: string;
  cwd: string;
  timeoutMs?: number;
  maxSteps?: number;
  isWindowShown: boolean;
  permissions?: string[];
  cloudTestCaseId?: string;
  projectId?: string;
  organizationId?: string;
  priority?: StudioJobPriorityEnum;
  /** Secret name to `safe:<name>`, never a value. */
  safeRefs?: Record<string, string>;
}

/** What this Mac runs the test with, once every check has passed. */
export interface IIosLocalRunSetup {
  studioLaunch: IStudioLaunch & { electronAppPath: string };
  toolPaths: IIosLocalRunToolPaths;
  templateSimulatorUdid: string;
}

/** A refusal says what to do next. Nothing was written or launched. */
export type IosLocalRunReadiness = { refusal: string } | { refusal?: undefined; setup: IIosLocalRunSetup };

export type IosLocalRunAttempt = { refusal: string } | { refusal?: undefined; runResult: IIosRunResult };

/** The secrets of one run: names for the job file, values for Studio's environment only. */
export interface IIosRunSecrets {
  references: IIosLocalRunSecretReference[];
  environment: Record<string, string>;
}

/** How Studio ended, its output already masked. */
export type StudioExecution = Pick<IElectronExecutionResult, "exitCode" | "stderr" | "stopReason" | "isHardKilled">;

/** The files one run shares with Studio, all removed when it ends. */
export interface IIosLocalRunFiles {
  jobFilePath: string;
  authFilePath: string;
  resultFilePath: string;
}

/** One run that has passed every check and holds its slot. */
export interface IIosLocalRunContext {
  request: IIosLocalRunRequest;
  setup: IIosLocalRunSetup;
  secrets: IIosRunSecrets;
  runTimeoutMs: number;
  /** When Works stops Studio, should Studio not end the run itself. */
  studioTimeoutMs: number;
}
