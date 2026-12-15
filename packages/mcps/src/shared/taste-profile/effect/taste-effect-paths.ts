/**
 * File locations of taste effect data.
 */

import * as path from "path";

import { getTasteDir } from "../taste-paths.js";
import {
  TASTE_APPLICATIONS_FILE_NAME,
  TASTE_COMPARISON_REPORTS_DIR_NAME,
  TASTE_COMPARISONS_FILE_NAME,
  TASTE_EFFECT_DIR_NAME,
} from "./constants.js";

/**
 * Directory holding effect data.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns `~/.muggle-ai/taste/effect`.
 */
export function getTasteEffectDir(dataDirOverride?: string): string {
  return path.join(getTasteDir(dataDirOverride), TASTE_EFFECT_DIR_NAME);
}

/**
 * Path of the applications journal.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns `~/.muggle-ai/taste/effect/applications.jsonl`.
 */
export function getTasteApplicationsPath(dataDirOverride?: string): string {
  return path.join(getTasteEffectDir(dataDirOverride), TASTE_APPLICATIONS_FILE_NAME);
}

/**
 * Path of the comparison results journal.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns `~/.muggle-ai/taste/effect/comparisons.jsonl`.
 */
export function getTasteComparisonsPath(dataDirOverride?: string): string {
  return path.join(getTasteEffectDir(dataDirOverride), TASTE_COMPARISONS_FILE_NAME);
}

/**
 * Directory holding the dated comparison reports.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns `~/.muggle-ai/taste/effect/reports`.
 */
export function getTasteComparisonReportsDir(dataDirOverride?: string): string {
  return path.join(getTasteEffectDir(dataDirOverride), TASTE_COMPARISON_REPORTS_DIR_NAME);
}
