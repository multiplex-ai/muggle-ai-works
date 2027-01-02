/**
 * Types for run-result file storage (run-results/ and test-scripts/ JSON artifacts).
 * Distinct from project-types ILocalTestScript (full project entity model).
 */

import type { IStackNeed } from "../../../shared/service-stack/service-stack-types.js";
import type { RunStopReasonEnum } from "../services/execution-stop-types.js";
import type { IRunUserHandover } from "../services/studio-user-handover-types.js";

/**
 * Run result status.
 */
export type RunResultStatus = "pending" | "running" | "passed" | "failed" | "cancelled";

/**
 * Run result type.
 */
export type RunResultType = "generation" | "replay";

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

/**
 * Run result record persisted under run-results/.
 */
export interface IRunResult {
  /** Unique run ID (UUID, aligned with cloud IWorkflowRunData.id). */
  id: string;
  /** Run type. */
  runType: RunResultType;
  /** Run status. */
  status: RunResultStatus;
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
  /** Studio returned result (populated by electron-app after execution). */
  studioReturnedResult?: unknown;
  /** The run's latest handover to the person at the computer, kept current as Studio reports it. */
  userHandover?: IRunUserHandover;
  /** Why the run's cloud record could not be created, so the run will not appear on the dashboard; absent when it was. */
  dashboardRecordFailure?: string;
  /** The run's cloud record, whose live step trail any Works process reads mid-run; absent when none was created. */
  cloudWorkflowRunId?: string;
  /** The Muggle Works process that launched the run; a dead one leaves a run that will never end on its own. */
  launcherPid?: number;
  /** Title of the test case the run executes, recorded when it starts. */
  testCaseTitle?: string;
  /** How many steps a replay replays; absent for a generation, whose length is unknown until it ends. */
  plannedStepCount?: number;
}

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
