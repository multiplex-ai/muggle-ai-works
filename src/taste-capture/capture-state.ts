/**
 * Persisted positions and counters of chat capture.
 */

import { readFileSync, renameSync, writeFileSync } from "fs";
import type { CaptureState } from "./types.js";

/** The saved state, or one that has never opted in when the file is missing or corrupt. */
export function readCaptureState(statePath: string): CaptureState {
  let savedState: Partial<CaptureState> = {};
  try {
    savedState = JSON.parse(readFileSync(statePath, "utf-8")) as Partial<CaptureState>;
  } catch {
    // A missing or corrupt state starts over, which only ever moves the opt-in time later.
  }
  return { ...savedState, transcripts: savedState.transcripts ?? {}, modelCallCount: savedState.modelCallCount ?? 0 };
}

/** Replace the saved state; its directory must exist. */
export function writeCaptureState(statePath: string, captureState: CaptureState): void {
  const stagingPath = `${statePath}.${process.pid}.tmp`;
  writeFileSync(stagingPath, `${JSON.stringify(captureState, null, 2)}\n`, "utf-8");
  renameSync(stagingPath, statePath);
}
