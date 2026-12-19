import { readdirSync, rmSync } from "fs";
import * as path from "path";

import { getLogger } from "../../packages/mcps/src/index.js";
import {
  MILLISECONDS_PER_DAY,
  MINIMUM_RUN_DATA_RETENTION_DAYS,
  STUDIO_RUN_DATA_PATH_SEGMENTS,
  STUDIO_RUN_FOLDER_NAME_PATTERN,
} from "./cleanup-constants.js";
import { measureDirectory } from "./cleanup-disk-usage.js";
import type {
  IInstallRunDataCleanup,
  IInstalledVersion,
  IRunDataCleanupOutcome,
  IStudioRunFolder,
} from "./cleanup-types.js";

const logger = getLogger();

/**
 * Resolve the folder Studio writes its per-run folders into.
 * @param installPath - Install directory.
 * @returns Path to `<install>/user_data/runtime`.
 */
export function getRunDataDirectory (installPath: string): string {
  return path.join(installPath, ...STUDIO_RUN_DATA_PATH_SEGMENTS);
}

/**
 * Read a Studio session's start from its run folder's name.
 * @param folderName - Entry name under `user_data/runtime`.
 * @returns Start time in epoch milliseconds, or null when the name is not a run folder's.
 */
export function parseRunFolderStartedAtMs (folderName: string): number | null {
  const nameMatch = STUDIO_RUN_FOLDER_NAME_PATTERN.exec(folderName);
  if (!nameMatch) {
    return null;
  }
  const [, datePart, hoursPart, minutesPart, secondsPart] = nameMatch;
  const startedAtMs = Date.parse(`${datePart}T${hoursPart}:${minutesPart}:${secondsPart}Z`);
  return Number.isNaN(startedAtMs) ? null : startedAtMs;
}

/**
 * Parse the run-data retention window a user typed.
 * @param keepRunDaysText - The `--keep-run-days` value.
 * @returns Whole days, or null when the value is not a whole number at or above the minimum.
 */
export function parseRunDataRetentionDays (keepRunDaysText: string): number | null {
  const trimmedText = keepRunDaysText.trim();
  if (!/^\d+$/.test(trimmedText)) {
    return null;
  }
  const retentionDays = Number(trimmedText);
  return retentionDays >= MINIMUM_RUN_DATA_RETENTION_DAYS ? retentionDays : null;
}

/**
 * List an install's run folders that both started and last wrote before the cutoff.
 *
 * Only entries named like a Studio session start are run folders; everything else under
 * `user_data/runtime`, such as the `remote_artifacts` download cache, is never listed. A run
 * folder written to after the cutoff belongs to a run that may still be going, so it stays.
 * @param installPath - Install directory.
 * @param cutoffMs - Epoch milliseconds; older run folders are listed.
 * @returns The expired run folders, oldest first.
 */
export function listExpiredRunFolders (installPath: string, cutoffMs: number): IStudioRunFolder[] {
  const runDataDirectory = getRunDataDirectory(installPath);
  let entries;
  try {
    entries = readdirSync(runDataDirectory, { withFileTypes: true });
  } catch {
    return [];
  }

  const expiredRunFolders: IStudioRunFolder[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) {
      continue;
    }
    const startedAtMs = parseRunFolderStartedAtMs(entry.name);
    if (startedAtMs === null || startedAtMs >= cutoffMs) {
      continue;
    }
    const runFolderPath = path.join(runDataDirectory, entry.name);
    const runFolderMeasurement = measureDirectory(runFolderPath);
    if (runFolderMeasurement.lastWriteAtMs >= cutoffMs) {
      continue;
    }
    expiredRunFolders.push({
      folderName: entry.name,
      path: runFolderPath,
      startedAtMs: startedAtMs,
      lastWriteAtMs: runFolderMeasurement.lastWriteAtMs,
      sizeBytes: runFolderMeasurement.sizeBytes,
    });
  }

  return expiredRunFolders.sort((first, second) => first.startedAtMs - second.startedAtMs);
}

/**
 * Remove run folders older than the retention window from each install.
 * @param params - Prune parameters.
 * @param params.installs - Install directories to prune; links are never passed, their targets are.
 * @param params.retentionDays - Days of run data to keep.
 * @param params.isDryRun - Report what would go without deleting.
 * @param params.nowMs - Current time in epoch milliseconds.
 * @returns Removed run folders per install and the bytes freed.
 */
export function cleanupExpiredRunData (params: {
  installs: IInstalledVersion[];
  retentionDays: number;
  isDryRun: boolean;
  nowMs: number;
}): IRunDataCleanupOutcome {
  const cutoffMs = params.nowMs - params.retentionDays * MILLISECONDS_PER_DAY;
  const installCleanups: IInstallRunDataCleanup[] = [];

  for (const install of params.installs) {
    const removedRunFolders: IStudioRunFolder[] = [];
    for (const runFolder of listExpiredRunFolders(install.path, cutoffMs)) {
      if (!params.isDryRun) {
        try {
          rmSync(runFolder.path, { recursive: true, force: true });
        } catch (error) {
          logger.error("Failed to remove run folder", {
            version: install.directoryName,
            runFolder: runFolder.folderName,
            error: error instanceof Error ? error.message : String(error),
          });
          continue;
        }
      }
      removedRunFolders.push(runFolder);
    }

    if (removedRunFolders.length > 0) {
      installCleanups.push({
        install: install,
        removedRunFolders: removedRunFolders,
        freedBytes: removedRunFolders.reduce((bytesSoFar, runFolder) => bytesSoFar + runFolder.sizeBytes, 0),
      });
    }
  }

  return {
    installCleanups: installCleanups,
    removedRunFolderCount: installCleanups.reduce(
      (countSoFar, installCleanup) => countSoFar + installCleanup.removedRunFolders.length,
      0,
    ),
    freedBytes: installCleanups.reduce((bytesSoFar, installCleanup) => bytesSoFar + installCleanup.freedBytes, 0),
  };
}
