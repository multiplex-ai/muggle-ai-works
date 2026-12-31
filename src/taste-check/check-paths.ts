/**
 * Where the artifact check keeps each session's files under the Muggle home directory.
 */

import * as path from "path";

import {
  TASTE_CHECK_DIR_NAME,
  TASTE_CHECK_EVENTS_SUFFIX,
  TASTE_CHECK_HOLDING_SUFFIX,
  TASTE_CHECK_LEDGER_SUFFIX,
  TASTE_CHECK_LOCK_SUFFIX,
  TASTE_CHECK_MODEL_CALL_LEDGER_FILE_NAME,
  TASTE_CHECK_PENDING_SUFFIX,
  TASTE_CHECK_QUIET_DUE_SUFFIX,
  TASTE_CHECK_REQUEST_SUFFIX,
  TASTE_CHECK_RUN_DIR_NAME,
  TASTE_CHECK_TOUCHED_SUFFIX,
  TASTE_CHECK_UNDELIVERED_SUFFIX,
} from "./constants.js";
import type { ITasteCheckSessionPaths } from "./types.js";

/**
 * The directory holding every session's check files.
 * @param dataDir - Muggle home directory.
 * @returns Its `taste-check` directory.
 */
export function getTasteCheckDir(dataDir: string): string {
  return path.join(dataDir, TASTE_CHECK_DIR_NAME);
}

/**
 * A session id as a file name: anything outside letters, digits, `_` and `-` becomes `_`, as the hooks name it.
 * @param sessionId - The host's session id.
 * @returns The sanitized id.
 */
export function toSessionFileStem(sessionId: string): string {
  return sessionId.replace(/[^A-Za-z0-9_-]/g, "_");
}

/**
 * One session's check files.
 * @param dataDir - Muggle home directory.
 * @param sessionId - The host's session id.
 * @returns Every path, named as the hooks name them.
 */
export function getTasteCheckSessionPaths(dataDir: string, sessionId: string): ITasteCheckSessionPaths {
  const stem = path.join(getTasteCheckDir(dataDir), toSessionFileStem(sessionId));
  return {
    eventsPath: `${stem}${TASTE_CHECK_EVENTS_SUFFIX}`,
    ledgerPath: `${stem}${TASTE_CHECK_LEDGER_SUFFIX}`,
    pendingPath: `${stem}${TASTE_CHECK_PENDING_SUFFIX}`,
    quietDuePath: `${stem}${TASTE_CHECK_QUIET_DUE_SUFFIX}`,
    undeliveredPath: `${stem}${TASTE_CHECK_UNDELIVERED_SUFFIX}`,
    holdingPath: `${stem}${TASTE_CHECK_HOLDING_SUFFIX}`,
    lockPath: `${stem}${TASTE_CHECK_LOCK_SUFFIX}`,
    requestPath: `${stem}${TASTE_CHECK_REQUEST_SUFFIX}`,
    touchedDir: `${stem}${TASTE_CHECK_TOUCHED_SUFFIX}`,
  };
}

/**
 * The judge's daily call count.
 * @param dataDir - Muggle home directory.
 * @returns Its path.
 */
export function getTasteCheckModelCallLedgerPath(dataDir: string): string {
  return path.join(getTasteCheckDir(dataDir), TASTE_CHECK_MODEL_CALL_LEDGER_FILE_NAME);
}

/**
 * The working directory of the judge's calls.
 * @param dataDir - Muggle home directory.
 * @returns Its path.
 */
export function getTasteCheckRunDir(dataDir: string): string {
  return path.join(getTasteCheckDir(dataDir), TASTE_CHECK_RUN_DIR_NAME);
}
