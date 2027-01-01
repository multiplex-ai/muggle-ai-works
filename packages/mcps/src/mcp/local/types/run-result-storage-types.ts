/**
 * Types for run-result file storage (run-results/ and test-scripts/ JSON artifacts).
 * Distinct from project-types ILocalTestScript (full project entity model).
 */

import type { IStackNeed } from "../../../shared/service-stack/service-stack-types.js";
import type { RunStopReasonEnum } from "../services/execution-stop-types.js";
import type { IRunUserHandover } from "../services/studio-user-handover-types.js";
import type { LocalRunStatus } from "./enums.js";
import type { IIosLocalRunAppResult, IosLocalRunInconclusiveReasonEnum } from "./ios-local-run-types.js";

/**
 * Run result status.
 */
export type RunResultStatus = `${LocalRunStatus}`;

/**
 * Run result type.
 */
export type RunResultType = "generation" | "replay";

/** What a local run drove. */
export enum RunSubstrateEnum {
  /** A web app in Studio's browser. */
  Web = "web",
  /** An iOS app in a simulator on this Mac. */
  Ios = "ios",
}

/**
 * The studio build a run spawned, as its packaged release manifest states.
 *
 * Output shape: `{ commitSha: "cda91cd1…", buildId: "20261103234154", buildTime: "2026-11-03T23:41:54Z", executablePath: "…/MuggleAI.exe" }`
 */
export interface IStudioBuild {
  /** Commit the build was made from: a full SHA from a release build, the literal `local` from a build that named none. */
  commitSha: string;
  /** Release build id, or `local`. */
  buildId: string;
  /** ISO 8601 build time. */
  buildTime: string;
  /** The executable the run spawned. */
  executablePath: string;
}

/**
 * Local execution context captured during local run execution.
 */
export interface ILocalExecutionContext {
  /** URL executed locally (typically localhost). */
  originalUrl: string;
  /** Cloud production URL associated with the test case/script. */
  productionUrl: string;
  /** User ID who ran the local execution. */
  runByUserId: string;
  /** Machine hostname for the local execution environment. */
  machineHostname?: string;
  /** OS information for local execution environment. */
  osInfo?: string;
  /** Electron app version used for local execution. */
  electronAppVersion?: string;
  /** MCP server version used for local execution. */
  mcpServerVersion?: string;
  /** Local execution completion timestamp (epoch ms). */
  localExecutionCompletedAt?: number;
  /** The code each local port served, recorded only when the checkout's stack lease held for the whole run. */
  servedStack?: IStackNeed[];
  /** The studio build the run spawned; dropped when the service stack changed during the run. */
  studioBuild?: IStudioBuild;
}

/** Local execution context of an iOS run, which has no URLs. */
export type IosLocalExecutionContext = Omit<ILocalExecutionContext, "originalUrl" | "productionUrl">;

/** Fields every stored run carries, whatever it drove. */
export interface IRunResultBase {
  /** Unique run ID (UUID, aligned with cloud IWorkflowRunData.id). */
  id: string;
  /** Run type. */
  runType: RunResultType;
  /** Run status. */
  status: RunResultStatus;
  /** Associated test script ID (if generated). */
  testScriptId?: string;
  /** Dashboard URL for the cloud-published run, from the studio result. */
  viewUrl?: string;
  /** Cloud test script ID the studio published, from the studio result (undefined for a failed generation). */
  cloudTestScriptId?: string;
  /** Cloud action script ID the studio published, from the studio result. */
  cloudActionScriptId?: string;
  /** Cloud runSettings record the run was recorded against, from the studio result. */
  cloudRunSettingsId?: string;
  /** Path to run artifacts directory (action script, screenshots, results). */
  artifactsDir?: string;
  /** Execution time in ms. */
  executionTimeMs?: number;
  /** Error message if failed. */
  errorMessage?: string;
  /** Why the MCP stopped the run, when it did; absent from runs stored before it was kept. */
  stopReason?: RunStopReasonEnum;
  /** Created timestamp. */
  createdAt: string;
  /** Updated timestamp. */
  updatedAt: string;
  /** The run's latest handover to the person at the computer, kept current as Studio reports it. */
  userHandover?: IRunUserHandover;
  /** Why the run's cloud record could not be created, so the run will not appear on the dashboard; absent when it was. */
  dashboardRecordFailure?: string;
}

/** A stored web run. */
export interface IWebRunResult extends IRunResultBase {
  /** Absent from every web record written so far. */
  substrate?: RunSubstrateEnum.Web;
  /** Cloud test case ID. */
  cloudTestCaseId: string;
  /** Cloud project ID. */
  projectId: string;
  /** Cloud use case ID. */
  useCaseId: string;
  /** Local URL used for testing. */
  localUrl: string;
  /** Cloud production URL for the same test. */
  productionUrl: string;
  /** Local execution context details. */
  localExecutionContext: ILocalExecutionContext;
  /** Studio returned result (populated by electron-app after execution). */
  studioReturnedResult?: unknown;
}

/** A stored run of an iOS app on this Mac, which may have no cloud test case and never has a URL. */
export interface IIosRunResult extends IRunResultBase {
  substrate: RunSubstrateEnum.Ios;
  /** Cloud test case ID, when the run was made for one. */
  cloudTestCaseId?: string;
  /** Cloud project ID, when the run was charged to one. */
  projectId?: string;
  /** Cloud use case ID, when the run was made for one. */
  useCaseId?: string;
  localUrl?: undefined;
  productionUrl?: undefined;
  localExecutionContext: IosLocalExecutionContext;
  /** Short name of the run, for people. */
  title: string;
  /** Absolute path of the simulator `.app` bundle the run drove. */
  appPath: string;
  /** Why the run judged nothing; set exactly when the status is inconclusive. */
  inconclusiveReason?: IosLocalRunInconclusiveReasonEnum;
  /** The result Studio wrote; absent while running and when Studio left none. */
  studioReturnedResult?: IIosLocalRunAppResult;
}

/**
 * Run result record persisted under run-results/.
 */
export type IRunResult = IWebRunResult | IIosRunResult;

/** What a finished iOS run adds to its record. */
export type IosRunOutcomeUpdates = Pick<IIosRunResult, "status"> &
  Partial<Pick<IIosRunResult, "executionTimeMs" | "inconclusiveReason" | "stopReason" | "studioReturnedResult">>;

/**
 * Test script status for persisted test-scripts/*.json records.
 */
export type TestScriptStatus = "pending" | "generated" | "published" | "failed";

/**
 * Test script record persisted under test-scripts/ (run-result storage).
 */
export interface IRunResultStorageTestScript {
  /**
   * Unique local test script ID (UUID).
   * Used as actionScriptId / testScriptId in local generation payloads; aligns with cloud action script IDs.
   */
  id: string;
  /** Script name. */
  name: string;
  /** Target URL. */
  url: string;
  /** Script status. */
  status: TestScriptStatus;
  /** Cloud test case ID. */
  cloudTestCaseId: string;
  /** Test goal. */
  goal?: string;
  /** Action script steps. */
  actionScript?: unknown[];
  /** Optional summary step capturing run verdict, structured summary, and final screenshot. */
  summaryStep?: unknown;
  /** Cloud action script ID (if published). */
  cloudActionScriptId?: string;
  /** Created timestamp. */
  createdAt: string;
  /** Updated timestamp. */
  updatedAt: string;
}
