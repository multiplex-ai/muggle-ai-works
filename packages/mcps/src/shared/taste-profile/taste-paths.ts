/**
 * File locations of the taste journal and profile.
 */

import * as path from "path";

import { getDataDir } from "../data-dir.js";
import {
  TASTE_BUILD_OVERFLOW_FILE_NAME,
  TASTE_CAPTURE_DIR_NAME,
  TASTE_CAPTURE_STATE_FILE_NAME,
  TASTE_CONTEXT_FILE_NAME,
  TASTE_CUSTOM_DISCIPLINES_FILE_NAME,
  TASTE_DIR_NAME,
  TASTE_FOLD_STATE_FILE_NAME,
  TASTE_PROFILE_FILE_NAME,
  TASTE_PROFILE_SPLIT_BACKUP_FILE_EXTENSION,
  TASTE_PROFILE_SPLIT_BACKUP_FILE_PREFIX,
  TASTE_PROFILE_VIEW_FILE_NAME,
  TASTE_REVIEW_STATE_FILE_NAME,
  TASTE_SIGNAL_JOURNAL_FILE_NAME,
  TASTE_UPLOAD_STATE_FILE_NAME,
} from "./constants.js";

/**
 * Directory holding the taste journal and profile.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns `~/.muggle-ai/taste`.
 */
export function getTasteDir(dataDirOverride?: string): string {
  return path.join(dataDirOverride ?? getDataDir(), TASTE_DIR_NAME);
}

/**
 * Directory holding chat capture's files.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns `~/.muggle-ai/taste/capture`.
 */
export function getTasteCaptureDir(dataDirOverride?: string): string {
  return path.join(getTasteDir(dataDirOverride), TASTE_CAPTURE_DIR_NAME);
}

/**
 * Path of chat capture's state.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns `~/.muggle-ai/taste/capture/state.json`.
 */
export function getTasteCaptureStatePath(dataDirOverride?: string): string {
  return path.join(getTasteCaptureDir(dataDirOverride), TASTE_CAPTURE_STATE_FILE_NAME);
}

/**
 * Path of review comment collection's state.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns `~/.muggle-ai/taste/capture/review-state.json`.
 */
export function getTasteReviewStatePath(dataDirOverride?: string): string {
  return path.join(getTasteCaptureDir(dataDirOverride), TASTE_REVIEW_STATE_FILE_NAME);
}

/**
 * Path of the append-only signal journal.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns `~/.muggle-ai/taste/signals.jsonl`.
 */
export function getTasteSignalJournalPath(dataDirOverride?: string): string {
  return path.join(getTasteDir(dataDirOverride), TASTE_SIGNAL_JOURNAL_FILE_NAME);
}

/**
 * Path of the distilled profile.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns `~/.muggle-ai/taste/profile.json`.
 */
export function getTasteProfilePath(dataDirOverride?: string): string {
  return path.join(getTasteDir(dataDirOverride), TASTE_PROFILE_FILE_NAME);
}

/**
 * Path of the context file, holding each row's context entry.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns `~/.muggle-ai/taste/context.json`.
 */
export function getTasteContextPath(dataDirOverride?: string): string {
  return path.join(getTasteDir(dataDirOverride), TASTE_CONTEXT_FILE_NAME);
}

/**
 * Path of the backup kept when a profile in the old shape is split into rows and context.
 * @param splitAt - When the split ran.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns e.g. `~/.muggle-ai/taste/profile.before-split-20261216T012233Z.json`.
 */
export function getTasteProfileSplitBackupPath(splitAt: Date, dataDirOverride?: string): string {
  const compactTimestamp = splitAt.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  return path.join(
    getTasteDir(dataDirOverride),
    `${TASTE_PROFILE_SPLIT_BACKUP_FILE_PREFIX}${compactTimestamp}${TASTE_PROFILE_SPLIT_BACKUP_FILE_EXTENSION}`,
  );
}

/**
 * Path of the record of the last build that could not fit an allowance.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns `~/.muggle-ai/taste/build-overflow.json`.
 */
export function getTasteBuildOverflowPath(dataDirOverride?: string): string {
  return path.join(getTasteDir(dataDirOverride), TASTE_BUILD_OVERFLOW_FILE_NAME);
}

/**
 * Path of every section's fold point.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns `~/.muggle-ai/taste/fold-state.json`.
 */
export function getTasteFoldStatePath(dataDirOverride?: string): string {
  return path.join(getTasteDir(dataDirOverride), TASTE_FOLD_STATE_FILE_NAME);
}

/**
 * Path of the human-readable profile.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns `~/.muggle-ai/taste/profile.md`.
 */
export function getTasteProfileViewPath(dataDirOverride?: string): string {
  return path.join(getTasteDir(dataDirOverride), TASTE_PROFILE_VIEW_FILE_NAME);
}

/**
 * Path of the per-section upload state.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns `~/.muggle-ai/taste/upload-state.json`.
 */
export function getTasteUploadStatePath(dataDirOverride?: string): string {
  return path.join(getTasteDir(dataDirOverride), TASTE_UPLOAD_STATE_FILE_NAME);
}

/**
 * Path of the user's custom discipline definitions.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns `~/.muggle-ai/taste/disciplines.json`.
 */
export function getTasteCustomDisciplinesPath(dataDirOverride?: string): string {
  return path.join(getTasteDir(dataDirOverride), TASTE_CUSTOM_DISCIPLINES_FILE_NAME);
}
