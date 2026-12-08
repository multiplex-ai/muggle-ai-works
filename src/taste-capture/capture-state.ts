/**
 * Persisted positions of chat capture, and the JSON state files capture's steps share.
 */

import { readFileSync, renameSync, writeFileSync } from "fs";
import type { CaptureState } from "./types.js";

/** The saved fields, or none when the file is missing or corrupt. */
export function readSavedFields<State>(statePath: string): Partial<State> {
  try {
    return JSON.parse(readFileSync(statePath, "utf-8")) as Partial<State>;
  } catch {
    // A missing or corrupt state starts over, which only ever moves an opt-in time later.
    return {};
  }
}

/** Replace a state file atomically; its directory must exist. */
export function writeStateFile(statePath: string, savedState: object): void {
  const stagingPath = `${statePath}.${process.pid}.tmp`;
  writeFileSync(stagingPath, `${JSON.stringify(savedState, null, 2)}\n`, "utf-8");
  renameSync(stagingPath, statePath);
}

/** The saved state, or one that has never opted in when the file is missing or corrupt. */
export function readCaptureState(statePath: string): CaptureState {
  const savedState = readSavedFields<CaptureState>(statePath);
  return { ...savedState, transcripts: savedState.transcripts ?? {} };
}

/** Replace the saved state; its directory must exist. */
export function writeCaptureState(statePath: string, captureState: CaptureState): void {
  writeStateFile(statePath, captureState);
}
