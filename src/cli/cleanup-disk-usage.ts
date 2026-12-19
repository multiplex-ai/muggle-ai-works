import { readdirSync, statSync } from "fs";
import * as path from "path";

import type { IDirectoryMeasurement } from "./cleanup-types.js";

/**
 * Read an entry's modification time.
 * @param entryPath - Path to stat.
 * @returns Modification time in epoch milliseconds, or 0 when it cannot be read.
 */
function readModifiedAtMs (entryPath: string): number {
  try {
    return statSync(entryPath).mtimeMs;
  } catch {
    return 0;
  }
}

/**
 * Measure a directory tree: the bytes its files hold and its latest write. Links are not followed.
 * @param dirPath - Directory to measure.
 * @param excludedPath - A subdirectory left out of the measurement entirely.
 * @returns Size and latest write; zeros when the directory cannot be read.
 *
 * Output shape: `{ sizeBytes: 15728640, lastWriteAtMs: 1766125675336 }`
 */
export function measureDirectory (dirPath: string, excludedPath?: string): IDirectoryMeasurement {
  const measurement: IDirectoryMeasurement = { sizeBytes: 0, lastWriteAtMs: readModifiedAtMs(dirPath) };

  let entries;
  try {
    entries = readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return measurement;
  }

  for (const entry of entries) {
    const entryPath = path.join(dirPath, entry.name);
    if (entryPath === excludedPath) {
      continue;
    }

    if (entry.isDirectory()) {
      const childMeasurement = measureDirectory(entryPath, excludedPath);
      measurement.sizeBytes += childMeasurement.sizeBytes;
      measurement.lastWriteAtMs = Math.max(measurement.lastWriteAtMs, childMeasurement.lastWriteAtMs);
    } else if (entry.isFile()) {
      try {
        const fileStats = statSync(entryPath);
        measurement.sizeBytes += fileStats.size;
        measurement.lastWriteAtMs = Math.max(measurement.lastWriteAtMs, fileStats.mtimeMs);
      } catch {
        // A file removed or locked mid-walk adds nothing.
      }
    }
  }

  return measurement;
}

/**
 * Calculate a directory tree's size.
 * @param dirPath - Directory to measure.
 * @returns Size in bytes; 0 when it cannot be read.
 */
export function getDirectorySize (dirPath: string): number {
  return measureDirectory(dirPath).sizeBytes;
}
