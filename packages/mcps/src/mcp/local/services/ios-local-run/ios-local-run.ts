import * as fs from "node:fs/promises";
import * as path from "node:path";

import { getLogger } from "../../../../shared/logger.js";
import { LocalRunStatus } from "../../types/enums.js";
import {
  IosLocalRunInconclusiveReasonEnum,
  IosLocalRunJobKindEnum,
  type IIosLocalRunAppJob,
  type IIosLocalRunAppResult,
} from "../../types/ios-local-run-types.js";
import type { IIosRunResult } from "../../types/run-result-storage-types.js";
import {
  buildStudioAuthContentAsync,
  executeElectronAppAsync,
  preserveElectronRuntimeArtifacts,
  readLocalExecutionEnvironmentAsync,
  writeExecutionLogs,
} from "../execution-service.js";
import { describeStoppedRun } from "../execution-stop.js";
import { buildIosRunOutcomeUpdates, getRunResultStorageService, getStorageService, readIosLocalRunResult } from "../index.js";
import { acquireLocalExecutionLock } from "../local-execution-lock.js";
import { ensureMcpTempDirAsync } from "../mcp-temp-dir.js";
import { ACTION_SCRIPT_FILE_NAME } from "../run-view/run-view-constants.js";
import { StudioRunModeEnum } from "../studio-run-mode-types.js";
import { StudioTerminatedError } from "../studio-terminated-error.js";
import {
  DEFAULT_IOS_RUN_MAX_STEPS,
  DEFAULT_IOS_RUN_TIMEOUT_MS,
  IOS_ACTION_SCRIPT_RELATIVE_PATH,
  IOS_RUN_RESULT_FILE_SUFFIX,
  IOS_RUN_SIMULATOR_ALLOWANCE_MS,
  IOS_RUN_STEP_TIMEOUT_MS,
  SIMULATOR_MAY_REMAIN,
} from "./ios-local-run-constants.js";
import { buildIosJobFilePath, listResultFilePaths, writePrivateJsonFile } from "./ios-local-run-files.js";
import { checkIosLocalRunReadiness } from "./ios-local-run-readiness.js";
import { redactIosRunResult, redactSecretValues, resolveIosRunSecrets } from "./ios-local-run-secrets.js";
import type {
  IIosLocalRunContext,
  IIosLocalRunFiles,
  IIosLocalRunRequest,
  IIosRunSecrets,
  IosLocalRunAttempt,
  StudioExecution,
} from "./ios-local-run-types.js";
import { readStudioExitMessage } from "./studio-exit-message.js";

function buildJob(context: IIosLocalRunContext, runId: string, resultFilePath: string): IIosLocalRunAppJob {
  const { request, setup } = context;
  return {
    kind: IosLocalRunJobKindEnum.Run,
    runId: runId,
    resultFilePath: resultFilePath,
    toolPaths: setup.toolPaths,
    templateSimulatorUdid: setup.templateSimulatorUdid,
    appPath: request.appPath,
    title: request.title,
    task: request.task,
    caps: {
      maxSteps: request.maxSteps ?? DEFAULT_IOS_RUN_MAX_STEPS,
      stepTimeoutMs: IOS_RUN_STEP_TIMEOUT_MS,
      runTimeoutMs: context.runTimeoutMs,
    },
    permissions: request.permissions ?? [],
    secrets: context.secrets.references,
    ...(request.projectId !== undefined && { projectId: request.projectId }),
    ...(request.organizationId !== undefined && { organizationId: request.organizationId }),
  };
}

/** Puts the steps Studio recorded where the run view reads them, masked before they are written. */
async function publishActionScript(runId: string, runtimeDir: string, secrets: IIosRunSecrets): Promise<void> {
  const artifactsDir = path.join(getStorageService().getSessionsDir(), runId);
  try {
    const recorded = await fs.readFile(path.join(runtimeDir, IOS_ACTION_SCRIPT_RELATIVE_PATH), "utf-8");
    await fs.writeFile(path.join(artifactsDir, ACTION_SCRIPT_FILE_NAME), redactSecretValues(recorded, secrets));
  } catch {
    getLogger().info("The iOS run recorded no steps", { runId: runId });
  }
}

async function runStudio(
  context: IIosLocalRunContext,
  runId: string,
  files: IIosLocalRunFiles,
): Promise<StudioExecution> {
  const { studioLaunch } = context.setup;
  try {
    const execution = await executeElectronAppAsync({
      runId: runId,
      runMode: StudioRunModeEnum.IosRun,
      electronAppPath: studioLaunch.electronAppPath,
      isRunSessionDirSupported: studioLaunch.isRunSessionDirSupported,
      scriptFilePath: files.jobFilePath,
      authFilePath: files.authFilePath,
      timeoutMs: context.studioTimeoutMs,
      showUi: context.request.isWindowShown,
      runInteractionEnv: context.secrets.environment,
      redactOutput: (output) => redactSecretValues(output, context.secrets),
    });
    await writeExecutionLogs({ runId: runId, stdout: execution.stdout, stderr: execution.stderr });
    return execution;
  } catch (error) {
    if (!(error instanceof StudioTerminatedError)) {
      throw error;
    }
    await writeExecutionLogs({ runId: runId, stdout: error.stdout, stderr: error.stderr });
    return { exitCode: -1, stderr: error.stderr };
  } finally {
    const runtimeDir = await preserveElectronRuntimeArtifacts({
      runId: runId,
      electronCwd: path.dirname(studioLaunch.electronAppPath),
      isScreenshotsOnly: true,
    });
    if (runtimeDir !== undefined) {
      await publishActionScript(runId, runtimeDir, context.secrets);
    }
  }
}

/** What went wrong with Studio itself; undefined when it gave a result and ended by itself. */
function describeStudioProblem(params: {
  execution: StudioExecution;
  hasResult: boolean;
  runTimeoutMs: number;
  artifactsDir: string;
}): string | undefined {
  const { exitCode, stderr, stopReason, isHardKilled } = params.execution;
  const lines = isHardKilled ? [SIMULATOR_MAY_REMAIN] : [];
  if (!params.hasResult) {
    const exitMessage = readStudioExitMessage(stderr);
    lines.unshift(
      stopReason === undefined
        ? `Studio ended without a result (exit code ${exitCode})${exitMessage === undefined ? "." : `: ${exitMessage}`}`
        : describeStoppedRun({ reason: stopReason, timeoutMs: params.runTimeoutMs }),
    );
    lines.push(`Studio logs: ${params.artifactsDir} (stdout.log, stderr.log)`);
  }
  return lines.length > 0 ? lines.join("\n") : undefined;
}

function readStudioResult(
  runId: string,
  files: IIosLocalRunFiles,
  secrets: IIosRunSecrets,
): IIosLocalRunAppResult | undefined {
  const result = readIosLocalRunResult({ resultFilePath: files.resultFilePath, runId: runId });
  return result?.kind === IosLocalRunJobKindEnum.Run ? redactIosRunResult(result, secrets) : undefined;
}

async function runUnderLock(context: IIosLocalRunContext): Promise<IIosRunResult> {
  const { request, setup, secrets } = context;
  const authContent = await buildStudioAuthContentAsync();
  const executionEnvironment = await readLocalExecutionEnvironmentAsync({
    runByUserId: authContent.userId,
    electronAppPath: setup.studioLaunch.electronAppPath,
  });
  const tempDir = await ensureMcpTempDirAsync();

  const storage = getRunResultStorageService();
  const pendingRun = storage.createIosRunResult({
    title: request.title,
    appPath: request.appPath,
    cloudTestCaseId: request.cloudTestCaseId,
    projectId: request.projectId,
    localExecutionContext: executionEnvironment,
  });
  const runId = pendingRun.id;
  const artifactsDir = path.join(getStorageService().getSessionsDir(), runId);
  const startedAtMs = Date.now();
  const files: IIosLocalRunFiles = {
    jobFilePath: buildIosJobFilePath(tempDir, runId),
    authFilePath: path.join(tempDir, `${runId}_auth.json`),
    resultFilePath: path.join(tempDir, `${runId}${IOS_RUN_RESULT_FILE_SUFFIX}`),
  };
  const finish = (updates: Partial<IIosRunResult>): IIosRunResult => {
    const completedAtMs = Date.now();
    return storage.updateRunResult(runId, {
      executionTimeMs: completedAtMs - startedAtMs,
      artifactsDir: artifactsDir,
      localExecutionContext: { ...executionEnvironment, localExecutionCompletedAt: completedAtMs },
      ...updates,
    }) as IIosRunResult;
  };

  try {
    await writePrivateJsonFile(files.jobFilePath, buildJob(context, runId, files.resultFilePath));
    await writePrivateJsonFile(files.authFilePath, authContent);
    const execution = await runStudio(context, runId, files);
    const studioResult = readStudioResult(runId, files, secrets);
    return finish({
      ...buildIosRunOutcomeUpdates({ studioResult: studioResult, stopReason: execution.stopReason }),
      // Replaces the message a cancel leaves, which Studio's own result outranks.
      errorMessage: describeStudioProblem({
        execution: execution,
        hasResult: studioResult !== undefined,
        runTimeoutMs: context.runTimeoutMs,
        artifactsDir: artifactsDir,
      }),
    });
  } catch (error) {
    return finish({
      status: LocalRunStatus.INCONCLUSIVE,
      inconclusiveReason: IosLocalRunInconclusiveReasonEnum.HarnessFault,
      errorMessage: redactSecretValues(error instanceof Error ? error.message : String(error), secrets),
    });
  } finally {
    const sharedFilePaths = [files.jobFilePath, files.authFilePath, ...listResultFilePaths(files.resultFilePath)];
    await Promise.all(sharedFilePaths.map((filePath) => fs.rm(filePath, { force: true })));
  }
}

/** Runs one iOS test on this Mac. Nothing is uploaded and no cloud record is made. */
export async function executeIosLocalRun(request: IIosLocalRunRequest): Promise<IosLocalRunAttempt> {
  const readiness = await checkIosLocalRunReadiness(request);
  if (readiness.refusal !== undefined) {
    return readiness;
  }
  const secrets = await resolveIosRunSecrets(request.safeRefs);
  const runTimeoutMs = request.timeoutMs ?? DEFAULT_IOS_RUN_TIMEOUT_MS;
  const studioTimeoutMs = runTimeoutMs + IOS_RUN_SIMULATOR_ALLOWANCE_MS;

  const lockHandle = await acquireLocalExecutionLock({
    cwd: request.cwd,
    runTimeoutMs: studioTimeoutMs,
    isExclusive: !readiness.setup.studioLaunch.isRunSessionDirSupported,
    priority: request.priority,
  });
  try {
    return {
      runResult: await runUnderLock({
        request: request,
        setup: readiness.setup,
        secrets: secrets,
        runTimeoutMs: runTimeoutMs,
        studioTimeoutMs: studioTimeoutMs,
      }),
    };
  } finally {
    await lockHandle.release();
  }
}
