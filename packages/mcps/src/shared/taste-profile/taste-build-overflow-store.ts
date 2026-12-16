/**
 * Local record of the last build that could not fit an allowance (`~/.muggle-ai/taste/build-overflow.json`), shown in
 * the readable profile until a build fits.
 */

import * as fs from "fs";
import * as path from "path";

import { getTasteBuildOverflowPath } from "./taste-paths.js";
import type { ITasteBuildOverflow, ITasteSectionBudgetViolation } from "./types.js";

/**
 * Record that a build could not fit, replacing any earlier record.
 * @param overBudgetSections - The allowances still over after every merge.
 * @param recordedAt - ISO-8601 time of the refused write.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 */
export function recordTasteBuildOverflow(
  overBudgetSections: readonly ITasteSectionBudgetViolation[],
  recordedAt: string,
  dataDirOverride?: string,
): void {
  const overflowPath = getTasteBuildOverflowPath(dataDirOverride);
  const buildOverflow: ITasteBuildOverflow = { recordedAt: recordedAt, overBudgetSections: [...overBudgetSections] };
  fs.mkdirSync(path.dirname(overflowPath), { recursive: true });
  fs.writeFileSync(overflowPath, `${JSON.stringify(buildOverflow, null, 2)}\n`, "utf-8");
}

/**
 * The last build that could not fit, if the record still stands.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns The record, or undefined when none is stored or it is unreadable.
 */
export function readTasteBuildOverflow(dataDirOverride?: string): ITasteBuildOverflow | undefined {
  try {
    const storedOverflow = JSON.parse(fs.readFileSync(getTasteBuildOverflowPath(dataDirOverride), "utf-8")) as ITasteBuildOverflow;
    return Array.isArray(storedOverflow.overBudgetSections) ? storedOverflow : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Remove the record, once a build fits or the profile is cleared.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 */
export function clearTasteBuildOverflow(dataDirOverride?: string): void {
  fs.rmSync(getTasteBuildOverflowPath(dataDirOverride), { force: true });
}
