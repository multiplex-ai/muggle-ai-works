/**
 * Where chat capture keeps its files.
 */

import { join } from "path";
import { getTasteCaptureDir, getTasteCaptureStatePath } from "../../packages/mcps/src/shared/taste-profile/taste-paths.js";
import { CAPTURE_LOCK_FILE_NAME, CAPTURE_RUN_DIR_NAME, MODEL_CALL_LEDGER_FILE_NAME } from "./constants.js";
import type { CapturePaths } from "./types.js";

/**
 * Capture's files under a Muggle home directory.
 *
 * Output shape: `{ statePath: "…/taste/capture/state.json", lockPath: "…/capture.lock",
 * modelCallLedgerPath: "…/model-calls.json", runDir: "…/taste/capture/run" }`
 */
export function resolveCapturePaths(dataDir: string): CapturePaths {
  const captureDir = getTasteCaptureDir(dataDir);
  return {
    statePath: getTasteCaptureStatePath(dataDir),
    lockPath: join(captureDir, CAPTURE_LOCK_FILE_NAME),
    modelCallLedgerPath: join(captureDir, MODEL_CALL_LEDGER_FILE_NAME),
    runDir: join(captureDir, CAPTURE_RUN_DIR_NAME),
  };
}
