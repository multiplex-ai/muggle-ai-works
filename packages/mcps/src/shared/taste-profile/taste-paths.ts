/**
 * File locations of the taste journal and profile.
 */

import * as path from "path";

import { getDataDir } from "../data-dir.js";
import {
  TASTE_CAPTURE_DIR_NAME,
  TASTE_CAPTURE_STATE_FILE_NAME,
  TASTE_DIR_NAME,
  TASTE_PROFILE_FILE_NAME,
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
