/**
 * Ends a chat capture opt-in by deleting its state.
 */

import * as fs from "fs";

import { getTasteCaptureStatePath } from "./taste-paths.js";

/**
 * Delete chat capture's state, so the next opt-in starts from its own time.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 */
export function deleteTasteCaptureState(dataDirOverride?: string): void {
  fs.rmSync(getTasteCaptureStatePath(dataDirOverride), { force: true });
}
