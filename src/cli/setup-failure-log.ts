import { mkdirSync, writeFileSync } from "fs";
import { arch, platform } from "os";
import * as path from "path";

import { SETUP_FAILURE_LOG_FILE_NAME, SETUP_FAILURE_NEXT_STEP } from "./setup-failure-log-constants.js";

/**
 * Write the details of a failed Studio download where support can read them.
 *
 * @param params.dataDir - The Muggle data directory.
 * @param params.failure - The error the download or its verification failed with.
 * @param params.version - The Studio version being installed.
 * @param params.downloadUrl - The archive URL.
 * @returns The log file's path.
 */
export function writeSetupFailureLog(params: {
  dataDir: string;
  failure: unknown;
  version: string;
  downloadUrl: string;
}): string {
  const logPath = path.join(params.dataDir, SETUP_FAILURE_LOG_FILE_NAME);
  const failureDetail = params.failure instanceof Error ? (params.failure.stack ?? params.failure.message) : String(params.failure);
  const logLines = [
    `Time: ${new Date().toISOString()}`,
    `Studio version: ${params.version}`,
    `Download URL: ${params.downloadUrl}`,
    `Platform: ${platform()} ${arch()}`,
    `Node: ${process.version}`,
    "",
    failureDetail,
    "",
  ];
  mkdirSync(params.dataDir, { recursive: true });
  writeFileSync(logPath, logLines.join("\n"), "utf-8");
  return logPath;
}

/**
 * The next step printed after a failed Studio download.
 *
 * @param logPath - Where {@link writeSetupFailureLog} wrote the failure, or undefined when it could not be written.
 * @returns e.g. ``Next: run `muggle setup` again. If it fails again, report it with … and attach /home/u/.muggle-ai/setup-failure.log.``
 */
export function formatSetupFailureNextStep(logPath: string | undefined): string {
  return `${SETUP_FAILURE_NEXT_STEP} ${logPath ?? "the output above"}.`;
}
