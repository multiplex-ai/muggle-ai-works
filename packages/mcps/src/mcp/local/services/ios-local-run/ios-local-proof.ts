import * as fs from "node:fs/promises";
import * as path from "node:path";

import { getLogger } from "../../../../shared/logger.js";
import {
  IosLocalRunJobKindEnum,
  type IIosLocalRunProofJob,
  type IIosLocalRunProofResult,
} from "../../types/ios-local-run-types.js";
import { executeElectronAppAsync } from "../execution-service.js";
import { readIosLocalRunResult } from "../ios-local-run-result.js";
import { acquireLocalExecutionLock } from "../local-execution-lock.js";
import { ensureMcpTempDirAsync } from "../mcp-temp-dir.js";
import { resolveStudioLaunchAsync } from "../studio-run-session.js";
import { StudioRunModeEnum } from "../studio-run-mode-types.js";
import { StudioTerminatedError } from "../studio-terminated-error.js";
import { IOS_PROOF_TIMEOUT_MS, SIMULATOR_MAY_REMAIN } from "./ios-local-run-constants.js";
import { buildIosJobFilePath, listResultFilePaths, writePrivateJsonFile } from "./ios-local-run-files.js";

/** Has Studio check that this Mac can drive a simulator; undefined when Studio ended without a result. */
export async function executeIosLocalProof(job: IIosLocalRunProofJob): Promise<IIosLocalRunProofResult | undefined> {
  const tempDir = await ensureMcpTempDirAsync();
  const jobFilePath = buildIosJobFilePath(tempDir, job.runId);
  const studioLaunch = await resolveStudioLaunchAsync();
  const lockHandle = await acquireLocalExecutionLock({
    cwd: process.cwd(),
    runTimeoutMs: IOS_PROOF_TIMEOUT_MS,
    isExclusive: !studioLaunch.isRunSessionDirSupported,
  });
  try {
    await writePrivateJsonFile(jobFilePath, job);
    const { exitCode, isHardKilled } = await executeElectronAppAsync({
      runId: job.runId,
      runMode: StudioRunModeEnum.IosRun,
      electronAppPath: studioLaunch.electronAppPath,
      isRunSessionDirSupported: studioLaunch.isRunSessionDirSupported,
      scriptFilePath: jobFilePath,
      // A proof calls no model, so it needs no sign-in.
      authFilePath: "",
      timeoutMs: IOS_PROOF_TIMEOUT_MS,
    });
    getLogger().info("Studio's iOS check ended", { runId: job.runId, exitCode: exitCode });
    if (isHardKilled) {
      throw new Error(SIMULATOR_MAY_REMAIN);
    }
    const result = readIosLocalRunResult({ resultFilePath: job.resultFilePath, runId: job.runId });
    return result?.kind === IosLocalRunJobKindEnum.Proof ? result : undefined;
  } catch (error) {
    if (!(error instanceof StudioTerminatedError)) {
      throw error;
    }
    return undefined;
  } finally {
    const runtimeMarkerPath = path.join(tempDir, `${job.runId}_runtime_dir.txt`);
    await Promise.all(
      [jobFilePath, ...listResultFilePaths(job.resultFilePath), runtimeMarkerPath].map((filePath) => fs.rm(filePath, { force: true })),
    );
    await lockHandle.release();
  }
}
