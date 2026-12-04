/**
 * Ends a chat capture or review comment collection opt-in by deleting its state.
 */

import * as fs from "fs";

import { getTasteCaptureStatePath, getTasteReviewStatePath } from "./taste-paths.js";

/**
 * Delete chat capture's state, so the next opt-in starts from its own time.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 */
export function deleteTasteCaptureState(dataDirOverride?: string): void {
  fs.rmSync(getTasteCaptureStatePath(dataDirOverride), { force: true });
}

/**
 * Delete review comment collection's state; what was already collected stays in the journal.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 */
export function deleteTasteReviewCollectionState(dataDirOverride?: string): void {
  fs.rmSync(getTasteReviewStatePath(dataDirOverride), { force: true });
}
