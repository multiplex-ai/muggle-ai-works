import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "fs";
import { dirname } from "path";
import type { SyncState } from "../types.js";

/** The collector's state, empty before the first pass. */
export function readSyncState(syncStateFile: string): SyncState {
  const emptyState: SyncState = { sources: {}, parentArchiveSessionIdByNativeId: {}, parentArchiveSessionIdByBriefPath: {}, checkouts: [] };
  if (!existsSync(syncStateFile)) return emptyState;
  return { ...emptyState, ...(JSON.parse(readFileSync(syncStateFile, "utf8")) as Partial<SyncState>) };
}

/** Replaces the state file in one rename, so a pass cut off mid-write never leaves it half written. */
export function writeSyncState(syncStateFile: string, state: SyncState): void {
  mkdirSync(dirname(syncStateFile), { recursive: true });
  const temporaryFile = `${syncStateFile}.tmp`;
  writeFileSync(temporaryFile, `${JSON.stringify(state, null, 2)}\n`);
  renameSync(temporaryFile, syncStateFile);
}
