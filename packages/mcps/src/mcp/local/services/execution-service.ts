/**
 * Execution service for managing electron-app processes.
 * Handles test script generation and replay via direct electron-app execution.
 *
 * Design principle: This service accepts full test case/script details
 * (already fetched via muggle-remote-* tools by the agent). No cloud calls here.
 * - Stores run results locally
 * - Replaces production URLs with localhost URLs
 */

import { spawn } from "child_process";
import { randomUUID } from "node:crypto";
import * as fs from "fs/promises";
import * as os from "node:os";
import { fileURLToPath } from "node:url";
import * as path from "path";

import { getElectronAppDir, getElectronAppVersion } from "../../../shared/config.js";
import { resolveLocalRunIdentityAsync } from "../../../shared/local-run-identity.js";
import { applyLlmEnvOverrides } from "../../../shared/llm-env-service.js";
import { applySafeRefsToEnv } from "./secret-safe/resolve-secret-ref.js";
import { getLogger } from "../../../shared/logger.js";
import type { PinnedAccount, TestCaseDetails, TestScriptDetails } from "../contracts/project-schemas.js";
import type { DisplayResolution } from "../types/enums.js";
import { getRunResultStorageService, getStorageService } from "./index.js";
import {
  attachCloudWorkflowRunId,
  buildGenerationActionScript,
  buildGenerationLocalWorkflowRunRequest,
  buildReplayActionScript,
  buildReplayLocalWorkflowRunRequest,
  buildWebsiteScanActionScript,
} from "./action-script-builders.js";
import { runStudioUnderLocalWorkflowRunAsync, startLocalWorkflowRunAsync } from "./local-workflow-run.js";
import {
  removeStopRequestFileAsync,
  requestGracefulStopAsync,
  resolveStoppedRunStatus,
} from "./execution-stop.js";
import { IOS_STOP_REQUEST_GRACE_MS } from "./execution-stop-constants.js";
import { RunStopReasonEnum, type IStoppableProcess } from "./execution-stop-types.js";
import {
  DEFAULT_GENERATION_TIMEOUT_MS,
  DEFAULT_REPLAY_TIMEOUT_MS,
  DEFAULT_WEBSITE_SCAN_TIMEOUT_MS,
} from "./execution-timeout-constants.js";
import type { StudioJobPriorityEnum } from "../../../shared/queue-priority/queue-priority-types.js";
import { acquireLocalExecutionLock } from "./local-execution-lock.js";
import {
  buildStudioRunSessionEnv,
  removeAbandonedStudioRunSessionDirsAsync,
  removeStudioRunSessionDirAsync,
  resolveStudioLaunchAsync,
} from "./studio-run-session.js";
import type { IStudioLaunch } from "./studio-run-session-types.js";
import { startRunTimeoutTimer } from "./run-timeout-timer.js";
import type { IRunTimeoutTimer } from "./run-timeout-timer-types.js";
import { createSessionWaitLockListener, createStudioSessionScopeStdoutReader } from "./studio-session-scope-marker.js";
import type { StudioSessionScopeStateListener } from "./studio-session-scope-types.js";
import {
  buildRunUserHandover,
  createHandoverLockListener,
  createStudioUserHandoverStdoutReader,
  resolveLongestHandoverWaitMs,
} from "./studio-user-handover-marker.js";
import {
  type IRunUserHandover,
  type IStudioUserHandoverEvent,
  type RunUserHandoverListener,
  type StudioUserHandoverListener,
  UserHandoverStateEnum,
} from "./studio-user-handover-types.js";
import { ensureMcpTempDirAsync } from "./mcp-temp-dir.js";
import { cleanupRunInteractionAsync, prepareRunInteractionAsync } from "./run-answer/run-interaction.js";
import { SAFE_ENTRY_STEP_MARKER } from "./run-answer/run-answer-constants.js";
import { describeElectronSpawnFailure } from "./spawn-failure-message.js";
import { describeRunnerExit } from "./runner-exit-message.js";
import { resolveEffectiveFreshSession } from "./fresh-session.js";
import { readStudioBuildAsync } from "./studio-build.js";
import { createStudioProcessGroup } from "./studio-process-group.js";
import { SCREENSHOT_FILE_EXTENSION } from "./run-view/run-view-constants.js";
import { SDK_LOG_ENV_NAMES } from "./studio-run-mode-constants.js";
import { StudioRunModeEnum } from "./studio-run-mode-types.js";
import { StudioTerminatedError } from "./studio-terminated-error.js";
import type { ILocalExecutionContext } from "./run-result-storage-service.js";
import type { IosLocalExecutionContext } from "../types/run-result-storage-types.js";
import type { RunResultStatus } from "./run-result-storage-service.js";
import { WebsiteScanExitEnum } from "./website-scan-types.js";
import type { IWebsiteScanExecutionResult } from "./website-scan-types.js";

const logger = getLogger();


/**
 * Internal execution process tracking.
 */
interface IInternalExecutionProcess {
  /** Run ID. */
  runId: string;
  /** The Studio process, or its whole group. */
  process: IStoppableProcess;
  /** How long a stop may take; the web runs' when absent. */
  stopGraceMs?: number;
  /** Run status. */
  status: RunResultStatus;
  /** Started timestamp. */
  startedAt: number;
  /** The run's time limit, paused while Studio waits for the person at the computer. */
  runTimeoutTimer?: IRunTimeoutTimer;
  /** Set once the MCP has asked the run to stop. */
  stopReason?: RunStopReasonEnum;
  /** Kills the process if it has not stopped by the end of the grace period. */
  hardKillTimer?: ReturnType<typeof setTimeout>;
  /** Set once the grace period ran out and the process was killed. */
  isHardKilled?: boolean;
  /** Set once the process has exited and its result has been delivered. */
  hasSettled: boolean;
  /** Captured stdout. */
  capturedStdout: string;
  /** Captured stderr. */
  capturedStderr: string;
}

/**
 * Electron process completion payload.
 */
export interface IElectronExecutionResult {
  /** Process exit code. */
  exitCode: number;
  /** Captured stdout. */
  stdout: string;
  /** Captured stderr. */
  stderr: string;
  /** Electron's spawn cwd (path.dirname of the electron binary). Needed to locate user_data/runtime/ for artifact preservation. */
  electronCwd: string;
  /** Set when the MCP stopped the run; such a run is never recorded as passed, whatever its exit code. */
  stopReason?: RunStopReasonEnum;
  /** Set when a stopped run outlasted its grace period and was killed, so it may not have cleaned up. */
  isHardKilled?: boolean;
}

/**
 * Run result returned from execution.
 */
export interface ILocalRunResult {
  /** Run ID. */
  id: string;
  /** Test script ID. */
  testScriptId?: string;
  /** Run status. */
  status: "passed" | "failed";
  /** Execution time in ms. */
  executionTimeMs: number;
  /** Error message if failed. */
  errorMessage?: string;
}

/**
 * Cloud identifiers the studio attaches to its result after publishing the run.
 */
interface IStudioCloudRefs {
  /** Dashboard URL for the published run. */
  viewUrl?: string;
  /** Cloud test script ID (absent for a failed generation). */
  cloudTestScriptId?: string;
  /** Cloud action script ID. */
  cloudActionScriptId?: string;
  /** Cloud runSettings record the run was recorded against (absent for a run that named no record and sent no size). */
  cloudRunSettingsId?: string;
}

/**
 * Pull the studio-published cloud identifiers off the studio's result object.
 *
 * The studio publishes the run during execution and carries `viewUrl` /
 * `testScriptId` / `actionScriptId` back on its result. That object is `unknown`
 * here, so narrow each field independently and drop anything that isn't a
 * non-empty string. Returns only the fields that are actually present.
 */
function extractStudioCloudRefs(studioReturnedResult: unknown): IStudioCloudRefs {
  if (typeof studioReturnedResult !== "object" || studioReturnedResult === null) {
    return {};
  }
  const source = studioReturnedResult as Record<string, unknown>;
  const asString = (value: unknown): string | undefined =>
    typeof value === "string" && value.trim() !== "" ? value : undefined;

  const refs: IStudioCloudRefs = {};
  const viewUrl = asString(source.viewUrl);
  const cloudTestScriptId = asString(source.testScriptId);
  const cloudActionScriptId = asString(source.actionScriptId);
  const cloudRunSettingsId = asString(source.runSettingsId);
  if (viewUrl !== undefined) refs.viewUrl = viewUrl;
  if (cloudTestScriptId !== undefined) refs.cloudTestScriptId = cloudTestScriptId;
  if (cloudActionScriptId !== undefined) refs.cloudActionScriptId = cloudActionScriptId;
  if (cloudRunSettingsId !== undefined) refs.cloudRunSettingsId = cloudRunSettingsId;
  return refs;
}

/**
 * Build a generation run's stored studio result: the recorded script under the verdict the studio
 * reported for the run. The script's own `status` is its lifecycle state, not that verdict.
 *
 * @param params.recordedScript - The parsed `gen_*.json`, absent when the run recorded none.
 * @param params.studioCloudRefs - The parsed cloud refs sidecar, absent when the run published nothing.
 * @returns The result to store, or undefined when the run left neither file.
 */
function buildGenerationStudioResult(params: { recordedScript: unknown; studioCloudRefs: unknown }): unknown {
  const { recordedScript, studioCloudRefs } = params;
  if (typeof recordedScript !== "object" || recordedScript === null) {
    return studioCloudRefs;
  }
  const reportedVerdict = (studioCloudRefs as { status?: unknown } | undefined)?.status;
  return typeof reportedVerdict === "string" && reportedVerdict.length > 0
    ? { ...recordedScript, status: reportedVerdict }
    : recordedScript;
}

/**
 * Read the studio's `cloudrefs_<input>.json` sidecar written next to the input
 * script after it publishes the run. Its optional `status` (the studio verdict, absent from older
 * studio builds) reaches the run report through the stored `studioReturnedResult`: a replay stores
 * the sidecar whole, a generation lays that status over its recorded script.
 * Returns undefined when absent (e.g. an older studio build that doesn't publish) — callers narrow
 * defensively.
 */
async function readCloudRefsFile(inputFilePath: string): Promise<unknown> {
  const cloudRefsPath = path.join(
    path.dirname(inputFilePath),
    `cloudrefs_${path.basename(inputFilePath)}`,
  );
  try {
    return JSON.parse(await fs.readFile(cloudRefsPath, "utf-8"));
  } catch {
    return undefined;
  }
}

/** Map of active execution processes. */
const activeProcesses: Map<string, IInternalExecutionProcess> = new Map();

/**
 * Get the account id the local run belongs to.
 */
async function getAuthenticatedUserIdAsync(): Promise<string> {
  const identity = await resolveLocalRunIdentityAsync();
  return identity.userId;
}

/**
 * Find and read the MCP server's package.json.
 * Handles both source and bundled environments by trying multiple paths.
 */
async function findPackageJsonAsync(): Promise<{
  version: string;
  muggleConfig: { electronAppVersion: string };
}> {
  const currentFileUrl = import.meta.url;
  const currentDir = path.dirname(fileURLToPath(currentFileUrl));

  const candidatePaths = [
    path.resolve(currentDir, "../../../package.json"),
    path.resolve(currentDir, "../package.json"),
    path.resolve(currentDir, "../../package.json"),
  ];

  for (const candidatePath of candidatePaths) {
    try {
      const packageJsonRaw = await fs.readFile(candidatePath, "utf-8");
      const packageJson = JSON.parse(packageJsonRaw) as {
        name?: string;
        version?: string;
        muggleConfig?: { electronAppVersion?: string };
      };

      if (
        packageJson.name === "@muggleai/works" &&
        packageJson.version &&
        packageJson.muggleConfig?.electronAppVersion
      ) {
        return {
          version: packageJson.version,
          muggleConfig: { electronAppVersion: packageJson.muggleConfig.electronAppVersion },
        };
      }
    } catch {
      continue;
    }
  }

  throw new Error(
    `Could not find @muggleai/works package.json with required fields. Searched paths: ${candidatePaths.join(", ")}`
  );
}

/** The execution details every run records, whatever it drives. */
export async function readLocalExecutionEnvironmentAsync(params: {
  runByUserId: string;
  electronAppPath: string | null;
}): Promise<IosLocalExecutionContext> {
  const packageJson = await findPackageJsonAsync();
  const studioBuild = params.electronAppPath
    ? await readStudioBuildAsync({ executablePath: params.electronAppPath, platformName: os.platform() })
    : undefined;

  return {
    runByUserId: params.runByUserId,
    machineHostname: os.hostname(),
    osInfo: `${os.platform()} ${os.release()} ${os.arch()}`,
    electronAppVersion: packageJson.muggleConfig.electronAppVersion,
    mcpServerVersion: packageJson.version,
    ...(studioBuild && { studioBuild: studioBuild }),
  };
}

/**
 * Read local execution environment details for upload metadata.
 */
async function getLocalExecutionContextBaseAsync(params: {
  runByUserId: string;
  originalUrl: string;
  productionUrl: string;
  electronAppPath: string | null;
}): Promise<ILocalExecutionContext> {
  return {
    originalUrl: params.originalUrl,
    productionUrl: params.productionUrl,
    ...(await readLocalExecutionEnvironmentAsync(params)),
  };
}

/**
 * Build auth content for electron-app.
 */
export async function buildStudioAuthContentAsync(): Promise<{ accessToken: string; email: string; userId: string }> {
  const identity = await resolveLocalRunIdentityAsync();

  return {
    accessToken: identity.accessToken,
    email: identity.email,
    userId: identity.userId,
  };
}

const ensureTempDir = ensureMcpTempDirAsync;

/**
 * Write data to a temp file.
 */
async function writeTempFile(params: { filename: string; data: unknown }): Promise<string> {
  const tempDir = await ensureTempDir();
  const filePath = path.join(tempDir, params.filename);
  await fs.writeFile(filePath, JSON.stringify(params.data, null, 2));
  return filePath;
}

/**
 * Cleanup temp files.
 */
async function cleanupTempFiles(params: { filePaths: string[] }): Promise<void> {
  for (const filePath of params.filePaths) {
    try {
      await fs.unlink(filePath);
    } catch {
      // Ignore cleanup errors
    }
  }
}

/**
 * Move test generation results to a persistent artifacts directory.
 * Uses sessions/{runId} so users can view action script with screenshots.
 *
 * @param params - Move parameters.
 * @param params.runId - Run ID.
 * @param params.generatedScriptPath - Path to the gen_*.json file from electron-app.
 * @returns Absolute path to the artifacts directory.
 */
async function moveResultsToArtifacts(params: {
  runId: string;
  generatedScriptPath: string;
}): Promise<string> {
  const storageService = getStorageService();
  const sessionsDir = storageService.getSessionsDir();
  const artifactsDir = path.join(sessionsDir, params.runId);
  const actionScriptPath = path.join(artifactsDir, "action-script.json");

  await fs.mkdir(artifactsDir, { recursive: true });
  await fs.copyFile(params.generatedScriptPath, actionScriptPath);

  try {
    await fs.unlink(params.generatedScriptPath);
  } catch {
    // Ignore cleanup errors for temp file
  }

  return artifactsDir;
}

/**
 * Write execution logs (stdout/stderr) to the session artifacts directory.
 *
 * @param params - Write parameters.
 * @param params.runId - Run ID.
 * @param params.stdout - Captured stdout from electron-app.
 * @param params.stderr - Captured stderr from electron-app.
 */
export async function writeExecutionLogs(params: {
  runId: string;
  stdout: string;
  stderr: string;
}): Promise<void> {
  const storageService = getStorageService();
  const sessionsDir = storageService.getSessionsDir();
  const artifactsDir = path.join(sessionsDir, params.runId);

  await fs.mkdir(artifactsDir, { recursive: true });

  const stdoutPath = path.join(artifactsDir, "stdout.log");
  const stderrPath = path.join(artifactsDir, "stderr.log");

  await Promise.all([
    fs.writeFile(stdoutPath, params.stdout, "utf-8"),
    fs.writeFile(stderrPath, params.stderr, "utf-8"),
  ]);

  logger.info("Wrote execution logs to artifacts directory", {
    runId: params.runId,
    artifactsDir: artifactsDir,
  });
}

/**
 * Preserve Electron runtime artifacts (per-step screenshots, action scripts)
 * to the session artifacts dir so failed runs are debuggable.
 *
 * Strategy:
 * 1. Read marker file at `<tempDir>/<runId>_runtime_dir.txt` (Electron writes
 *    this on startup with the absolute runtime dir path) — reliable correlation.
 * 2. Fallback: scan `<electronCwd>/user_data/runtime/` for the directory whose
 *    mtime is closest to (and after) `spawnAtMs` — best-effort for older
 *    Electron builds that don't yet write the marker.
 * 3. Copy that dir to `<sessionsDir>/<runId>/electron-runtime/`.
 *
 * Without `spawnAtMs` only the marker counts, so another run's folder is never taken for this one's.
 *
 * With `isScreenshotsOnly`, every other file is left out: an iOS run's steps are published separately, masked.
 *
 * Best-effort — never throws. Failed preservation logs a warning and returns.
 *
 * @returns The run's own runtime directory, when one was found.
 */
export async function preserveElectronRuntimeArtifacts(params: {
  runId: string;
  electronCwd: string;
  spawnAtMs?: number;
  isScreenshotsOnly?: boolean;
}): Promise<string | undefined> {
  try {
    const tempDir = await ensureTempDir();
    const markerPath = path.join(tempDir, `${params.runId}_runtime_dir.txt`);

    let runtimeDir: string | null = null;
    try {
      const marker = await fs.readFile(markerPath, "utf-8");
      const trimmed = marker.trim();
      if (trimmed.length > 0) runtimeDir = trimmed;
    } catch (markerReadError) {
      if ((markerReadError as NodeJS.ErrnoException).code !== "ENOENT") {
        logger.warn("Failed to read runtime-dir marker", {
          runId: params.runId,
          error: String(markerReadError),
        });
      }
    }

    if (runtimeDir === null && params.spawnAtMs !== undefined) {
      runtimeDir = await scanForRuntimeDirByMtime({
        electronCwd: params.electronCwd,
        spawnAtMs: params.spawnAtMs,
      });
    }

    if (runtimeDir === null) {
      logger.info("No Electron runtime dir found to preserve", { runId: params.runId });
      return undefined;
    }

    try {
      await fs.access(runtimeDir);
    } catch {
      logger.warn("Electron runtime dir referenced but missing on disk", {
        runId: params.runId,
        runtimeDir: runtimeDir,
      });
      await fs.unlink(markerPath).catch(() => undefined);
      return undefined;
    }

    const storage = getStorageService();
    const destDir = path.join(storage.getSessionsDir(), params.runId, "electron-runtime");
    await fs.mkdir(destDir, { recursive: true });
    await fs.cp(runtimeDir, destDir, {
      recursive: true,
      ...(params.isScreenshotsOnly && {
        filter: async (source: string) =>
          path.extname(source) === SCREENSHOT_FILE_EXTENSION || (await fs.lstat(source)).isDirectory(),
      }),
    });

    logger.info("Preserved Electron runtime artifacts", {
      runId: params.runId,
      sourceDir: runtimeDir,
      destDir: destDir,
    });

    await fs.unlink(markerPath).catch(() => undefined);
    return runtimeDir;
  } catch (preserveError) {
    logger.warn("Failed to preserve Electron runtime artifacts", {
      runId: params.runId,
      error: preserveError instanceof Error ? preserveError.message : String(preserveError),
    });
    return undefined;
  }
}

/**
 * Scan Electron's `user_data/runtime/` for the runtime dir most likely matching
 * the current run, identified as the subdir whose mtime is at-or-after `spawnAtMs`
 * with the latest mtime. Returns null if the runtime root doesn't exist or no
 * candidate is found.
 */
async function scanForRuntimeDirByMtime(params: {
  electronCwd: string;
  spawnAtMs: number;
}): Promise<string | null> {
  const runtimeRoot = path.join(params.electronCwd, "user_data", "runtime");
  try {
    const entries = await fs.readdir(runtimeRoot, { withFileTypes: true });
    let bestCandidate: { path: string; mtimeMs: number } | null = null;
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const fullPath = path.join(runtimeRoot, entry.name);
      const stat = await fs.stat(fullPath);
      if (stat.mtimeMs < params.spawnAtMs) continue;
      if (bestCandidate === null || stat.mtimeMs > bestCandidate.mtimeMs) {
        bestCandidate = { path: fullPath, mtimeMs: stat.mtimeMs };
      }
    }
    return bestCandidate?.path ?? null;
  } catch {
    return null;
  }
}

/**
 * The electron-app binary a run resolved, or a detailed error when it found none.
 *
 * Each run resolves from the filesystem so a long-running MCP server picks up
 * `muggle upgrade` / `muggle setup` changes without a process restart.
 */
function requireElectronAppPath(electronAppPath: string | null): string {
  if (electronAppPath && electronAppPath.trim() !== "") {
    return electronAppPath;
  }

  const version = getElectronAppVersion();
  const versionDir = getElectronAppDir(version);
  const envPath = process.env.ELECTRON_APP_PATH;

  const errorLines = [
    "Electron app binary not found.",
    "",
    `  Expected version: ${version}`,
    `  Checked directory: ${versionDir}`,
  ];

  if (envPath) {
    errorLines.push(`  ELECTRON_APP_PATH: ${envPath} (not found or invalid)`);
  } else {
    errorLines.push("  ELECTRON_APP_PATH: (not set)");
  }

  errorLines.push("");
  errorLines.push("To fix this, run: muggle setup");
  errorLines.push("Or set ELECTRON_APP_PATH to the path of the MuggleAI executable.");

  throw new Error(errorLines.join("\n"));
}

/**
 * Asks a running execution to stop, once; later calls for the same run are ignored so a cancel during a timeout's
 * grace period does not restart it.
 */
async function stopExecutionGracefullyAsync(params: {
  processInfo: IInternalExecutionProcess;
  reason: RunStopReasonEnum;
}): Promise<void> {
  const { processInfo } = params;
  if (processInfo.stopReason !== undefined || processInfo.hasSettled) {
    return;
  }
  processInfo.stopReason = params.reason;
  logger.info("Asking the studio to stop the run", { runId: processInfo.runId, reason: params.reason });

  const hardKillTimer = await requestGracefulStopAsync({
    tempDir: await ensureTempDir(),
    runId: processInfo.runId,
    reason: params.reason,
    child: processInfo.process,
    graceMs: processInfo.stopGraceMs,
    onHardKill: () => {
      processInfo.isHardKilled = true;
    },
  });
  // The process may have exited while the request was being written.
  if (processInfo.hasSettled) {
    clearTimeout(hardKillTimer);
    return;
  }
  processInfo.hardKillTimer = hardKillTimer;
}

/** The error message stored for an execution that failed or was stopped. */
function describeElectronFailure(params: {
  runId: string;
  executionResult: IElectronExecutionResult;
  timeoutMs: number;
}): string {
  return describeRunnerExit({
    exitCode: params.executionResult.exitCode,
    stopReason: params.executionResult.stopReason,
    timeoutMs: params.timeoutMs,
    logsDir: path.join(getStorageService().getSessionsDir(), params.runId),
  });
}

/** The stored status of an execution that failed or was stopped. */
function resolveFailedRunStatus(executionResult: IElectronExecutionResult): RunResultStatus {
  return executionResult.stopReason !== undefined ? resolveStoppedRunStatus(executionResult.stopReason) : "failed";
}

/**
 * Keep the run record's handover current as Studio reports each event, then tell the caller. The run's lock follows
 * first; a record that cannot be written never stops the run.
 */
function createUserHandoverRunListener(params: {
  runId: string;
  keepLockThroughHandover: StudioUserHandoverListener;
  onUserHandover?: RunUserHandoverListener;
}): StudioUserHandoverListener {
  let latestHandover: IRunUserHandover | undefined;
  return (handoverEvent: IStudioUserHandoverEvent) => {
    params.keepLockThroughHandover(handoverEvent);
    latestHandover = buildRunUserHandover({
      handoverEvent: handoverEvent,
      previousHandover: latestHandover,
      reportedAt: new Date().toISOString(),
    });
    try {
      getRunResultStorageService().updateRunResult(params.runId, { userHandover: latestHandover });
    } catch (error) {
      logger.warn("Run record did not take the handover event", {
        runId: params.runId,
        stepNumber: handoverEvent.stepNumber,
        error: error instanceof Error ? error.message : String(error),
      });
    }
    params.onUserHandover?.(latestHandover, params.runId);
  };
}

/**
 * Spawn electron-app in the requested mode and wait for completion.
 */
export async function executeElectronAppAsync(params: {
  runId: string;
  runMode: StudioRunModeEnum;
  electronAppPath: string | null;
  /** The Studio browses in a session folder of the run's own, removed once the run's process exits. */
  isRunSessionDirSupported: boolean;
  scriptFilePath: string;
  authFilePath: string;
  mutationsFilePath?: string;
  timeoutMs: number;
  showUi?: boolean;
  freshSession?: boolean;
  /** Told each session state Studio prints; a Studio that prints none never calls it. */
  onStudioSessionScopeState?: StudioSessionScopeStateListener;
  /** Told each handover event Studio prints, after the run's time limit has paused or resumed for it. */
  onStudioUserHandover?: StudioUserHandoverListener;
  /** Field name to `safe:<name>`, resolved here into `MUGGLE_SAFE_<FIELD>` variables. */
  safeRefs?: Record<string, string>;
  /** Environment the run adds for answers and input requests, such as its answer key; never logged. */
  runInteractionEnv?: Record<string, string>;
  /** Applied to Studio's output wherever it leaves this function: the result, an error or a log. */
  redactOutput?: (output: string) => string;
}): Promise<IElectronExecutionResult> {
  const isIosRun = params.runMode === StudioRunModeEnum.IosRun;
  const electronAppPath = requireElectronAppPath(params.electronAppPath);
  const spawnArgs: string[] = [params.runMode, params.scriptFilePath, params.mutationsFilePath ?? "", params.authFilePath];

  if (params.showUi) {
    spawnArgs.push("--show-ui");
  }

  if (params.freshSession) {
    spawnArgs.push("--fresh-session");
  }

  // Resolved per spawn, not at server start, so an edited preference applies to the next run
  // instead of waiting for the MCP host to restart.
  const { env: llmEnv, appliedNames: llmEnvOverrideNames } = applyLlmEnvOverrides({
    ...process.env,
  });
  // Safe values exist only in this process and the runner's environment; the log names the variables, never values.
  const { env: safeRefEnv, appliedNames: safeEnvNames } = await applySafeRefsToEnv(llmEnv, params.safeRefs);
  const runSessionEnv = params.isRunSessionDirSupported ? buildStudioRunSessionEnv(params.runId) : {};
  const electronEnv = { ...safeRefEnv, ...(params.runInteractionEnv ?? {}), ...runSessionEnv };
  delete electronEnv.ELECTRON_RUN_AS_NODE;
  if (isIosRun) {
    SDK_LOG_ENV_NAMES.forEach((name) => delete electronEnv[name]);
  }
  if (params.isRunSessionDirSupported) {
    void removeAbandonedStudioRunSessionDirsAsync();
  }

  logger.info("Spawning electron-app for local execution", {
    runId: params.runId,
    mode: params.runMode,
    electronAppPath: electronAppPath,
    spawnArgs: spawnArgs,
    isRunSessionDirSupported: params.isRunSessionDirSupported,
    llmEnvOverrideNames: llmEnvOverrideNames,
    safeEnvNames: safeEnvNames,
  });

  const electronCwd = path.dirname(electronAppPath);
  const child = spawn(electronAppPath, spawnArgs, {
    stdio: ["ignore", "pipe", "pipe"],
    env: electronEnv,
    cwd: electronCwd,
    ...(isIosRun && { detached: true }),
  });
  // An iOS run leads a process group of its own, so the simulator tools it started end with it.
  const stoppableProcess = isIosRun ? createStudioProcessGroup(child) : child;

  const processInfo: IInternalExecutionProcess = {
    runId: params.runId,
    process: stoppableProcess,
    stopGraceMs: isIosRun ? IOS_STOP_REQUEST_GRACE_MS : undefined,
    status: "running",
    startedAt: Date.now(),
    hasSettled: false,
    capturedStdout: "",
    capturedStderr: "",
  };
  activeProcesses.set(params.runId, processInfo);

  const { redactOutput = (output: string): string => output } = params;
  const readOutput = (): { stdout: string; stderr: string } => ({
    stdout: redactOutput(processInfo.capturedStdout),
    stderr: redactOutput(processInfo.capturedStderr),
  });

  return await new Promise<IElectronExecutionResult>((resolve, reject) => {
    const finalize = (result: { ok: boolean; payload: IElectronExecutionResult | Error }) => {
      if (processInfo.hasSettled) {
        return;
      }
      processInfo.hasSettled = true;

      processInfo.runTimeoutTimer?.clear();
      if (processInfo.hardKillTimer) {
        clearTimeout(processInfo.hardKillTimer);
      }
      activeProcesses.delete(params.runId);
      if (processInfo.stopReason !== undefined) {
        void ensureTempDir().then((tempDir) => removeStopRequestFileAsync({ tempDir: tempDir, runId: params.runId }));
      }
      void ensureTempDir().then((tempDir) => cleanupRunInteractionAsync({ tempDir: tempDir, runId: params.runId }));
      if (params.isRunSessionDirSupported) {
        void removeStudioRunSessionDirAsync(params.runId);
      }

      if (result.ok) {
        resolve(result.payload as IElectronExecutionResult);
      } else {
        reject(result.payload as Error);
      }
    };

    // The run is asked to stop rather than killed, so the studio can publish what it recorded; the close handler
    // below then delivers it through the normal post-run path.
    const runTimeoutTimer = startRunTimeoutTimer({
      timeoutMs: params.timeoutMs,
      onTimeout: () => {
        void stopExecutionGracefullyAsync({ processInfo: processInfo, reason: RunStopReasonEnum.Timeout });
      },
    });
    processInfo.runTimeoutTimer = runTimeoutTimer;

    if (child.stdout) {
      const readSessionScopeStates = params.onStudioSessionScopeState
        ? createStudioSessionScopeStdoutReader(params.onStudioSessionScopeState)
        : undefined;
      const readUserHandovers = createStudioUserHandoverStdoutReader((handoverEvent: IStudioUserHandoverEvent) => {
        if (handoverEvent.state === UserHandoverStateEnum.Waiting) {
          runTimeoutTimer.pause(resolveLongestHandoverWaitMs(handoverEvent));
        } else if (handoverEvent.state === UserHandoverStateEnum.Ended) {
          runTimeoutTimer.resume();
        }
        params.onStudioUserHandover?.(handoverEvent);
      });
      child.stdout.on("data", (chunk: Buffer) => {
        const stdoutText = chunk.toString();
        processInfo.capturedStdout += stdoutText;
        readSessionScopeStates?.(stdoutText);
        readUserHandovers(stdoutText);
      });
    }

    if (child.stderr) {
      child.stderr.on("data", (chunk: Buffer) => {
        processInfo.capturedStderr += chunk.toString();
      });
    }

    child.on("error", (error) => {
      const spawnFailureMessage = describeElectronSpawnFailure({
        error: error as NodeJS.ErrnoException,
        electronAppPath: electronAppPath,
        logsDir: path.join(getStorageService().getSessionsDir(), params.runId),
      });
      // Settled at once: a failed spawn can also emit "close", which must not win with a bare exit code.
      finalize({ ok: false, payload: new Error(spawnFailureMessage) });
      const output = readOutput();
      // The message points at the run's logs; a spawn that failed has written none of its own.
      writeExecutionLogs({
        runId: params.runId,
        stdout: output.stdout,
        stderr: `${output.stderr}${spawnFailureMessage}\n`,
      }).catch((logWriteError: unknown) => {
        logger.warn("Could not write the spawn failure to the run's logs", { error: String(logWriteError) });
      });
    });

    if (isIosRun) {
      // "close" waits for every holder of Studio's output, so one left running would hold the run open.
      child.on("exit", () => stoppableProcess.kill("SIGTERM"));
    }

    child.on("close", (code, signal) => {
      const exitCode = code ?? -1;
      if (processInfo.stopReason !== undefined) {
        finalize({
          ok: true,
          payload: {
            exitCode: exitCode,
            ...readOutput(),
            electronCwd: electronCwd,
            stopReason: processInfo.stopReason,
            isHardKilled: processInfo.isHardKilled,
          },
        });
        return;
      }
      if (signal) {
        finalize({
          ok: false,
          payload: new StudioTerminatedError({ signal: signal, ...readOutput() }),
        });
        return;
      }

      finalize({
        ok: true,
        payload: {
          exitCode: exitCode,
          ...readOutput(),
          electronCwd: electronCwd,
        },
      });
    });
  });
}

/**
 * Execute test script generation for a test case.
 *
 * Test case details should be fetched via muggle-remote-test-case-get before calling this.
 *
 * @param params - Execution parameters.
 * @param params.testCase - Test case details from muggle-remote-test-case-get.
 * @param params.localUrl - Local URL to test against.
 * @param params.timeoutMs - Optional timeout in milliseconds.
 * @param params.showUi - Optional flag to show electron-app UI during execution.
 * @param params.runSettingsId - Local runSettings record the cloud records the generation against.
 * @param params.isLightMode - Run Studio's prediction agent on the light tier.
 * @param params.priority - The run's class in the local-execution line; absent reads as Internal.
 * @param params.userHandoverTimeoutSeconds - How long Studio waits for the person at a handover step; Studio's default when absent.
 * @param params.isInteractive - Interactive mode: the person may answer from the chat and the run may raise input requests.
 * @param params.onUserHandover - Told each change to the run's handover record while the run executes.
 * @returns Run result with generated script info.
 */
export async function executeTestGeneration(params: {
  testCase: TestCaseDetails;
  localUrl: string;
  cwd: string;
  mutations?: string[];
  timeoutMs?: number;
  showUi?: boolean;
  freshSession?: boolean;
  displayResolution?: DisplayResolution;
  runSettingsId?: string;
  isLightMode?: boolean;
  priority?: StudioJobPriorityEnum;
  safeRefs?: Record<string, string>;
  userHandoverTimeoutSeconds?: number;
  isInteractive?: boolean;
  onUserHandover?: RunUserHandoverListener;
}): Promise<ILocalRunResult> {
  const studioLaunch = await resolveStudioLaunchAsync();
  const lockHandle = await acquireLocalExecutionLock({
    cwd: params.cwd,
    runTimeoutMs: params.timeoutMs ?? DEFAULT_GENERATION_TIMEOUT_MS,
    isExclusive: !studioLaunch.isRunSessionDirSupported,
    priority: params.priority,
  });
  try {
    return await runTestGenerationLocked({
      ...params,
      studioLaunch: studioLaunch,
      onStudioSessionScopeState: createSessionWaitLockListener(lockHandle),
      onStudioUserHandover: createHandoverLockListener(lockHandle),
    });
  } finally {
    await lockHandle.release();
  }
}

async function runTestGenerationLocked(params: {
  testCase: TestCaseDetails;
  localUrl: string;
  mutations?: string[];
  timeoutMs?: number;
  showUi?: boolean;
  freshSession?: boolean;
  displayResolution?: DisplayResolution;
  runSettingsId?: string;
  isLightMode?: boolean;
  safeRefs?: Record<string, string>;
  userHandoverTimeoutSeconds?: number;
  isInteractive?: boolean;
  onUserHandover?: RunUserHandoverListener;
  studioLaunch: IStudioLaunch;
  onStudioSessionScopeState: StudioSessionScopeStateListener;
  onStudioUserHandover: StudioUserHandoverListener;
}): Promise<ILocalRunResult> {
  const { testCase, localUrl } = params;
  const timeoutMs = params.timeoutMs ?? DEFAULT_GENERATION_TIMEOUT_MS;

  // Verify authentication (authContent will be used when electron-app integration is complete)
  const userId = await getAuthenticatedUserIdAsync(); // Throws if not authenticated
  const authContent = await buildStudioAuthContentAsync();
  if (!testCase.url) {
    throw new Error("Missing required testCase.url for local run upload metadata");
  }

  // Resolved once, before the run took its slot, so the build the run record names is the binary the run spawns.
  const electronAppPath = params.studioLaunch.electronAppPath;
  const localExecutionContextBase = await getLocalExecutionContextBaseAsync({
    electronAppPath: electronAppPath,
    runByUserId: userId,
    originalUrl: localUrl,
    productionUrl: testCase.url,
  });

  // Initialize run result storage
  const storage = getRunResultStorageService();
  const runResult = storage.createRunResult({
    runType: "generation",
    cloudTestCaseId: testCase.id,
    projectId: testCase.projectId,
    useCaseId: testCase.useCaseId,
    localUrl: localUrl,
    productionUrl: testCase.url,
    localExecutionContext: localExecutionContextBase,
  });

  const startedAt = Date.now();

  try {
    // Create local test script record
    const localTestScript = storage.createTestScript({
      name: `Script for ${testCase.title}`,
      url: localUrl,
      cloudTestCaseId: testCase.id,
      goal: testCase.goal,
    });

    const runId = runResult.id;

    // Resolved once so the session the studio clears and the value replay reads off the
    // recording can never disagree.
    const effectiveFreshSession = resolveEffectiveFreshSession({
      requestedFreshSession: params.freshSession,
      storedAlwaysStartsFreshSession: testCase.alwaysStartsFreshSession,
    });

    const runInteraction = await prepareRunInteractionAsync({
      tempDir: await ensureTempDir(),
      runId: runId,
      isInteractive: params.isInteractive === true,
      isTypingSafeEntries: false,
    });
    const actionScript = buildGenerationActionScript({
      testCase: testCase,
      localUrl: localUrl,
      runId: runId,
      localTestScriptId: localTestScript.id,
      ownerUserId: authContent.userId,
      displayResolution: params.displayResolution,
      freshSession: effectiveFreshSession,
      runSettingsId: params.runSettingsId,
      isLightMode: params.isLightMode,
      userHandoverTimeoutSeconds: params.userHandoverTimeoutSeconds,
      runInteractionParams: runInteraction.actionParams,
    });
    const { cloudWorkflowRunId, dashboardRecordFailure } = await startLocalWorkflowRunAsync({
      createRequest: buildGenerationLocalWorkflowRunRequest(testCase),
      correlationId: runId,
    });
    if (dashboardRecordFailure !== undefined) {
      storage.updateRunResult(runId, { dashboardRecordFailure: dashboardRecordFailure });
    }

    // Write temp files
    const inputFilePath = await writeTempFile({
      filename: `${runId}_input.json`,
      data: attachCloudWorkflowRunId({ actionScript: actionScript, cloudWorkflowRunId: cloudWorkflowRunId }),
    });
    const authFilePath = await writeTempFile({
      filename: `${runId}_auth.json`,
      data: authContent,
    });
    const mutationsFilePath =
      params.mutations && params.mutations.length > 0
        ? await writeTempFile({
            filename: `${runId}_mutations.json`,
            data: params.mutations,
          })
        : undefined;

    try {
      const executionResult = await runStudioUnderLocalWorkflowRunAsync({
        cloudWorkflowRunId: cloudWorkflowRunId,
        correlationId: runId,
        runStudioAsync: () =>
          executeElectronAppAsync({
            runId: runId,
            runMode: StudioRunModeEnum.Explore,
            electronAppPath: electronAppPath,
            isRunSessionDirSupported: params.studioLaunch.isRunSessionDirSupported,
            scriptFilePath: inputFilePath,
            mutationsFilePath: mutationsFilePath,
            authFilePath: authFilePath,
            timeoutMs: timeoutMs,
            showUi: params.showUi,
            freshSession: effectiveFreshSession,
            onStudioSessionScopeState: params.onStudioSessionScopeState,
            onStudioUserHandover: createUserHandoverRunListener({
              runId: runId,
              keepLockThroughHandover: params.onStudioUserHandover,
              onUserHandover: params.onUserHandover,
            }),
            safeRefs: params.safeRefs,
            runInteractionEnv: runInteraction.studioEnv,
          }),
      });

      const completedAt = Date.now();
      const executionTimeMs = completedAt - startedAt;

      // Write execution logs to artifacts directory (always, regardless of success/failure)
      await writeExecutionLogs({
        runId: runId,
        stdout: executionResult.stdout,
        stderr: executionResult.stderr,
      });

      // Preserve Electron per-step screenshots regardless of outcome — failed
      // runs are where these matter most, but success runs also benefit so the
      // dashboard can show the step-by-step playback.
      await preserveElectronRuntimeArtifacts({
        runId: runId,
        electronCwd: executionResult.electronCwd,
        spawnAtMs: startedAt,
      });

      const generatedScriptPath = path.join(
        path.dirname(inputFilePath),
        `gen_${path.basename(inputFilePath)}`,
      );
      const hasGeneratedScript = await fs.access(generatedScriptPath).then(
        () => true,
        () => false,
      );

      if (executionResult.exitCode !== 0 || executionResult.stopReason !== undefined || !hasGeneratedScript) {
        const failureMessage = describeElectronFailure({ runId: runId, executionResult: executionResult, timeoutMs: timeoutMs });

        const sessionsDir = getStorageService().getSessionsDir();
        const artifactsDir = path.join(sessionsDir, runId);
        // goal_not_achievable and partial-progress failures often still leave a gen_*.json
        // with the agent's attempted steps + halt summary. Persist it so reviewers can see
        // what was tried, and read the studio's cloud refs off it — the backend still
        // records the action script + viewUrl for a failed generation (no test script).
        // Silent on missing — early Electron crashes write no gen file.
        let failedStudioResult: unknown;
        try {
          const failedScriptRaw = await fs.readFile(generatedScriptPath, "utf-8");
          failedStudioResult = JSON.parse(failedScriptRaw);
          await fs.copyFile(generatedScriptPath, path.join(artifactsDir, "action-script.json"));
          await fs.unlink(generatedScriptPath).catch(() => {});
        } catch {
          // No gen file produced before failure.
        }

        const failedCloudRefsContent = await readCloudRefsFile(inputFilePath);
        storage.updateRunResult(runId, {
          status: resolveFailedRunStatus(executionResult),
          ...(executionResult.stopReason !== undefined && { stopReason: executionResult.stopReason }),
          testScriptId: localTestScript.id,
          executionTimeMs: executionTimeMs,
          errorMessage: failureMessage,
          artifactsDir: artifactsDir,
          studioReturnedResult: buildGenerationStudioResult({
            recordedScript: failedStudioResult,
            studioCloudRefs: failedCloudRefsContent,
          }),
          ...extractStudioCloudRefs(failedCloudRefsContent),
          localExecutionContext: {
            ...localExecutionContextBase,
            localExecutionCompletedAt: completedAt,
          },
        });
        storage.updateTestScript(localTestScript.id, {
          status: "failed",
        });
        return {
          id: runId,
          testScriptId: localTestScript.id,
          status: "failed",
          executionTimeMs: executionTimeMs,
          errorMessage: failureMessage,
        };
      }

      const generatedScriptRaw = await fs.readFile(generatedScriptPath, "utf-8");
      const generatedScript = JSON.parse(generatedScriptRaw) as Record<string, unknown>;
      const generatedSteps = generatedScript.steps;
      if (!Array.isArray(generatedSteps)) {
        throw new Error(
          `Generated script does not contain a valid 'steps' array. File: ${generatedScriptPath}`,
        );
      }
      const generatedSummaryStep = generatedScript.summaryStep;

      storage.updateTestScript(localTestScript.id, {
        status: "generated",
        actionScript: generatedSteps,
        summaryStep: generatedSummaryStep,
      });

      const artifactsDir = await moveResultsToArtifacts({
        runId: runId,
        generatedScriptPath: generatedScriptPath,
      });
      const cloudRefsContent = await readCloudRefsFile(inputFilePath);
      storage.updateRunResult(runId, {
        status: "passed",
        testScriptId: localTestScript.id,
        executionTimeMs: executionTimeMs,
        artifactsDir: artifactsDir,
        studioReturnedResult: buildGenerationStudioResult({
          recordedScript: generatedScript,
          studioCloudRefs: cloudRefsContent,
        }),
        ...extractStudioCloudRefs(cloudRefsContent),
        localExecutionContext: {
          ...localExecutionContextBase,
          localExecutionCompletedAt: completedAt,
        },
      });

      return {
        id: runId,
        testScriptId: localTestScript.id,
        status: "passed",
        executionTimeMs: executionTimeMs,
      };
    } finally {
      await cleanupTempFiles({
        filePaths: [inputFilePath, authFilePath, ...(mutationsFilePath !== undefined ? [mutationsFilePath] : [])],
      });
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    const completedAt = Date.now();
    const executionTimeMs = completedAt - startedAt;

    storage.updateRunResult(runResult.id, {
      status: "failed",
      executionTimeMs: executionTimeMs,
      errorMessage: errorMessage,
      localExecutionContext: {
        ...localExecutionContextBase,
        localExecutionCompletedAt: completedAt,
      },
    });

    return {
      id: runResult.id,
      status: "failed",
      executionTimeMs: executionTimeMs,
      errorMessage: errorMessage,
    };
  }
}

/**
 * Execute test script replay.
 *
 * Test script metadata should be fetched via muggle-remote-test-script-get,
 * and actionScript content via muggle-remote-action-script-get before calling this.
 *
 * @param params - Execution parameters.
 * @param params.testScript - Test script metadata from muggle-remote-test-script-get.
 * @param params.actionScript - Action script steps from muggle-remote-action-script-get.
 * @param params.localUrl - Local URL to test against.
 * @param params.timeoutMs - Optional timeout in milliseconds.
 * @param params.showUi - Optional flag to show electron-app UI during execution.
 * @param params.isLightMode - Run Studio's prediction agent on the light tier.
 * @param params.priority - The run's class in the local-execution line; absent reads as Internal.
 * @param params.userHandoverTimeoutSeconds - How long Studio waits for the person at a handover step; Studio's default when absent.
 * @param params.isInteractive - Interactive mode: the person may answer from the chat and the run may raise input requests.
 * @param params.onUserHandover - Told each change to the run's handover record while the run executes.
 * @returns Run result.
 */
export async function executeReplay(params: {
  testScript: TestScriptDetails;
  actionScript: unknown[];
  testCaseDescription: string;
  localUrl: string;
  cwd: string;
  mutations?: string[];
  timeoutMs?: number;
  showUi?: boolean;
  freshSession?: boolean;
  pinnedAccount?: PinnedAccount | null;
  displayResolution?: DisplayResolution;
  isLightMode?: boolean;
  priority?: StudioJobPriorityEnum;
  safeRefs?: Record<string, string>;
  userHandoverTimeoutSeconds?: number;
  isInteractive?: boolean;
  onUserHandover?: RunUserHandoverListener;
}): Promise<ILocalRunResult> {
  const studioLaunch = await resolveStudioLaunchAsync();
  const lockHandle = await acquireLocalExecutionLock({
    cwd: params.cwd,
    runTimeoutMs: params.timeoutMs ?? DEFAULT_REPLAY_TIMEOUT_MS,
    isExclusive: !studioLaunch.isRunSessionDirSupported,
    priority: params.priority,
  });
  try {
    return await runReplayLocked({
      ...params,
      studioLaunch: studioLaunch,
      onStudioSessionScopeState: createSessionWaitLockListener(lockHandle),
      onStudioUserHandover: createHandoverLockListener(lockHandle),
    });
  } finally {
    await lockHandle.release();
  }
}

async function runReplayLocked(params: {
  testScript: TestScriptDetails;
  actionScript: unknown[];
  testCaseDescription: string;
  localUrl: string;
  mutations?: string[];
  timeoutMs?: number;
  showUi?: boolean;
  freshSession?: boolean;
  pinnedAccount?: PinnedAccount | null;
  displayResolution?: DisplayResolution;
  isLightMode?: boolean;
  safeRefs?: Record<string, string>;
  userHandoverTimeoutSeconds?: number;
  isInteractive?: boolean;
  onUserHandover?: RunUserHandoverListener;
  studioLaunch: IStudioLaunch;
  onStudioSessionScopeState: StudioSessionScopeStateListener;
  onStudioUserHandover: StudioUserHandoverListener;
}): Promise<ILocalRunResult> {
  const { testScript, actionScript, localUrl } = params;
  const timeoutMs = params.timeoutMs ?? DEFAULT_REPLAY_TIMEOUT_MS;

  // Verify authentication (authContent will be used when electron-app integration is complete)
  const userId = await getAuthenticatedUserIdAsync(); // Throws if not authenticated
  const authContent = await buildStudioAuthContentAsync();
  if (!testScript.url) {
    throw new Error("Missing required testScript.url for local run upload metadata");
  }

  // Resolved once, before the run took its slot, so the build the run record names is the binary the run spawns.
  const electronAppPath = params.studioLaunch.electronAppPath;
  const localExecutionContextBase = await getLocalExecutionContextBaseAsync({
    electronAppPath: electronAppPath,
    runByUserId: userId,
    originalUrl: localUrl,
    productionUrl: testScript.url,
  });

  // Initialize run result storage
  const storage = getRunResultStorageService();
  const runResult = storage.createRunResult({
    runType: "replay",
    cloudTestCaseId: testScript.testCaseId,
    projectId: testScript.projectId,
    useCaseId: testScript.useCaseId,
    localUrl: localUrl,
    productionUrl: testScript.url,
    localExecutionContext: localExecutionContextBase,
  });

  const startedAt = Date.now();

  try {
    const runId = runResult.id;

    const runInteraction = await prepareRunInteractionAsync({
      tempDir: await ensureTempDir(),
      runId: runId,
      isInteractive: params.isInteractive === true,
      isTypingSafeEntries: JSON.stringify(actionScript).includes(SAFE_ENTRY_STEP_MARKER),
    });
    const builtActionScript = buildReplayActionScript({
      testScript: testScript,
      actionScript: actionScript,
      testCaseDescription: params.testCaseDescription,
      localUrl: localUrl,
      runId: runId,
      ownerUserId: authContent.userId,
      displayResolution: params.displayResolution,
      pinnedAccount: params.pinnedAccount,
      freshSession: params.freshSession,
      isLightMode: params.isLightMode,
      userHandoverTimeoutSeconds: params.userHandoverTimeoutSeconds,
      runInteractionParams: runInteraction.actionParams,
    });
    const { cloudWorkflowRunId, dashboardRecordFailure } = await startLocalWorkflowRunAsync({
      createRequest: buildReplayLocalWorkflowRunRequest(testScript),
      correlationId: runId,
    });
    if (dashboardRecordFailure !== undefined) {
      storage.updateRunResult(runId, { dashboardRecordFailure: dashboardRecordFailure });
    }

    // Write temp files
    const inputFilePath = await writeTempFile({
      filename: `${runId}_input.json`,
      data: attachCloudWorkflowRunId({ actionScript: builtActionScript, cloudWorkflowRunId: cloudWorkflowRunId }),
    });
    const authFilePath = await writeTempFile({
      filename: `${runId}_auth.json`,
      data: authContent,
    });
    const mutationsFilePath =
      params.mutations && params.mutations.length > 0
        ? await writeTempFile({
            filename: `${runId}_mutations.json`,
            data: params.mutations,
          })
        : undefined;

    try {
      const executionResult = await runStudioUnderLocalWorkflowRunAsync({
        cloudWorkflowRunId: cloudWorkflowRunId,
        correlationId: runId,
        runStudioAsync: () =>
          executeElectronAppAsync({
            runId: runId,
            runMode: StudioRunModeEnum.Engine,
            electronAppPath: electronAppPath,
            isRunSessionDirSupported: params.studioLaunch.isRunSessionDirSupported,
            scriptFilePath: inputFilePath,
            mutationsFilePath: mutationsFilePath,
            authFilePath: authFilePath,
            timeoutMs: timeoutMs,
            showUi: params.showUi,
            freshSession: params.freshSession,
            onStudioSessionScopeState: params.onStudioSessionScopeState,
            onStudioUserHandover: createUserHandoverRunListener({
              runId: runId,
              keepLockThroughHandover: params.onStudioUserHandover,
              onUserHandover: params.onUserHandover,
            }),
            safeRefs: params.safeRefs,
            runInteractionEnv: runInteraction.studioEnv,
          }),
      });

      const completedAt = Date.now();
      const executionTimeMs = completedAt - startedAt;

      // Write execution logs to artifacts directory (always, regardless of success/failure)
      await writeExecutionLogs({
        runId: runId,
        stdout: executionResult.stdout,
        stderr: executionResult.stderr,
      });

      // Preserve Electron per-step screenshots regardless of outcome — failed
      // replays are where these matter most for diagnosing what the agent saw.
      await preserveElectronRuntimeArtifacts({
        runId: runId,
        electronCwd: executionResult.electronCwd,
        spawnAtMs: startedAt,
      });

      if (executionResult.exitCode !== 0 || executionResult.stopReason !== undefined) {
        const failureMessage = describeElectronFailure({ runId: runId, executionResult: executionResult, timeoutMs: timeoutMs });
        const artifactsDir = path.join(getStorageService().getSessionsDir(), runId);
        // The studio publishes a failed replay too; without its refs the run's viewUrl is lost.
        const failedReplayStudioResult = await readCloudRefsFile(inputFilePath);
        storage.updateRunResult(runId, {
          status: resolveFailedRunStatus(executionResult),
          ...(executionResult.stopReason !== undefined && { stopReason: executionResult.stopReason }),
          executionTimeMs: executionTimeMs,
          errorMessage: failureMessage,
          artifactsDir: artifactsDir,
          studioReturnedResult: failedReplayStudioResult,
          ...extractStudioCloudRefs(failedReplayStudioResult),
          localExecutionContext: {
            ...localExecutionContextBase,
            localExecutionCompletedAt: completedAt,
          },
        });
        return {
          id: runId,
          status: "failed",
          executionTimeMs: executionTimeMs,
          errorMessage: failureMessage,
        };
      }

      const artifactsDir = path.join(getStorageService().getSessionsDir(), runId);
      const replayStudioResult = await readCloudRefsFile(inputFilePath);
      const replayStudioCloudRefs = extractStudioCloudRefs(replayStudioResult);
      storage.updateRunResult(runId, {
        status: "passed",
        executionTimeMs: executionTimeMs,
        artifactsDir: artifactsDir,
        studioReturnedResult: replayStudioResult,
        ...replayStudioCloudRefs,
        localExecutionContext: {
          ...localExecutionContextBase,
          localExecutionCompletedAt: completedAt,
        },
      });
      return {
        id: runId,
        status: "passed",
        executionTimeMs: executionTimeMs,
      };
    } finally {
      await cleanupTempFiles({
        filePaths: [inputFilePath, authFilePath, ...(mutationsFilePath !== undefined ? [mutationsFilePath] : [])],
      });
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    const completedAt = Date.now();
    const executionTimeMs = completedAt - startedAt;

    storage.updateRunResult(runResult.id, {
      status: "failed",
      executionTimeMs: executionTimeMs,
      errorMessage: errorMessage,
      localExecutionContext: {
        ...localExecutionContextBase,
        localExecutionCompletedAt: completedAt,
      },
    });

    return {
      id: runResult.id,
      status: "failed",
      executionTimeMs: executionTimeMs,
      errorMessage: errorMessage,
    };
  }
}


/**
 * Run a website scan (use-case discovery) for a project in the local Studio.
 *
 * Studio writes the candidates it finds into the discovery memory named by
 * `useCaseDiscoverMemoryId`; the caller reads them from there. The scan takes a slot in the local-run
 * pool like any run.
 *
 * @param params.projectId - Cloud project the scan's candidates belong to.
 * @param params.url - Site URL the scan starts from.
 * @param params.cwd - Caller's working directory, the lock's holder identity.
 * @param params.useCaseDiscoverMemoryId - Discovery memory Studio writes candidates to; created when missing.
 * @param params.targetUseCaseCandidateCount - Memory candidate count at which Studio stops.
 * @param params.timeoutMs - Longest the scan runs before it is asked to stop.
 * @param params.showUi - Show the Studio window.
 * @param params.priority - The scan's class in the local-execution line; absent reads as Internal.
 * @returns How the Studio process ended.
 */
export async function executeWebsiteScan(params: {
  projectId: string;
  url: string;
  cwd: string;
  useCaseDiscoverMemoryId: string;
  targetUseCaseCandidateCount: number;
  timeoutMs?: number;
  showUi?: boolean;
  priority?: StudioJobPriorityEnum;
}): Promise<IWebsiteScanExecutionResult> {
  const timeoutMs = params.timeoutMs ?? DEFAULT_WEBSITE_SCAN_TIMEOUT_MS;
  const studioLaunch = await resolveStudioLaunchAsync();
  const lockHandle = await acquireLocalExecutionLock({
    cwd: params.cwd,
    runTimeoutMs: timeoutMs,
    isExclusive: !studioLaunch.isRunSessionDirSupported,
    priority: params.priority,
  });
  try {
    return await runWebsiteScanLocked({
      ...params,
      timeoutMs: timeoutMs,
      studioLaunch: studioLaunch,
      onStudioSessionScopeState: createSessionWaitLockListener(lockHandle),
    });
  } finally {
    await lockHandle.release();
  }
}

async function runWebsiteScanLocked(params: {
  projectId: string;
  url: string;
  useCaseDiscoverMemoryId: string;
  targetUseCaseCandidateCount: number;
  timeoutMs: number;
  showUi?: boolean;
  studioLaunch: IStudioLaunch;
  onStudioSessionScopeState: StudioSessionScopeStateListener;
}): Promise<IWebsiteScanExecutionResult> {
  const runId = randomUUID();
  const startedAt = Date.now();
  const authContent = await buildStudioAuthContentAsync();
  const inputFilePath = await writeTempFile({
    filename: `${runId}_input.json`,
    data: buildWebsiteScanActionScript({
      projectId: params.projectId,
      url: params.url,
      runId: runId,
      ownerUserId: authContent.userId,
      useCaseDiscoverMemoryId: params.useCaseDiscoverMemoryId,
      targetUseCaseCandidateCount: params.targetUseCaseCandidateCount,
    }),
  });
  const authFilePath = await writeTempFile({ filename: `${runId}_auth.json`, data: authContent });

  try {
    const executionResult = await executeElectronAppAsync({
      runId: runId,
      runMode: StudioRunModeEnum.Explore,
      electronAppPath: params.studioLaunch.electronAppPath,
      isRunSessionDirSupported: params.studioLaunch.isRunSessionDirSupported,
      scriptFilePath: inputFilePath,
      authFilePath: authFilePath,
      timeoutMs: params.timeoutMs,
      showUi: params.showUi,
      onStudioSessionScopeState: params.onStudioSessionScopeState,
    });
    await writeExecutionLogs({ runId: runId, stdout: executionResult.stdout, stderr: executionResult.stderr });
    const durationMs = Date.now() - startedAt;

    if (executionResult.stopReason === RunStopReasonEnum.Timeout) {
      return { runId: runId, exit: WebsiteScanExitEnum.TimedOut, durationMs: durationMs, failureMessage: null };
    }
    if (executionResult.exitCode !== 0 || executionResult.stopReason !== undefined) {
      return {
        runId: runId,
        exit: WebsiteScanExitEnum.Failed,
        durationMs: durationMs,
        failureMessage: describeElectronFailure({ runId: runId, executionResult: executionResult, timeoutMs: params.timeoutMs }),
      };
    }
    return { runId: runId, exit: WebsiteScanExitEnum.Completed, durationMs: durationMs, failureMessage: null };
  } catch (error) {
    return {
      runId: runId,
      exit: WebsiteScanExitEnum.Failed,
      durationMs: Date.now() - startedAt,
      failureMessage: error instanceof Error ? error.message : String(error),
    };
  } finally {
    await cleanupTempFiles({ filePaths: [inputFilePath, authFilePath] });
  }
}

/**
 * Cancel an active execution.
 *
 * @param params - Cancel parameters.
 * @param params.runId - Run ID to cancel.
 * @returns Whether cancellation was successful.
 */
export function cancelExecution(params: { runId: string }): boolean {
  const process = activeProcesses.get(params.runId);

  if (!process) {
    return false;
  }

  // Asked to stop rather than killed, so the studio publishes what the run recorded; the run's own close handler
  // removes it from activeProcesses and records the final outcome.
  void stopExecutionGracefullyAsync({ processInfo: process, reason: RunStopReasonEnum.Cancelled });
  process.status = "cancelled";

  const storage = getRunResultStorageService();
  storage.updateRunResult(params.runId, {
    status: "cancelled",
    errorMessage: "Execution cancelled by user.",
  });

  return true;
}

/**
 * List active executions.
 */
export function listActiveExecutions(): Array<{ runId: string; status: RunResultStatus }> {
  return Array.from(activeProcesses.entries()).map(([runId, process]) => ({
    runId: runId,
    status: process.status,
  }));
}
