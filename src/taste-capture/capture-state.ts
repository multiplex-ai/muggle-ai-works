/**
 * Persisted positions of chat capture, and the JSON state files capture's steps share.
 */

import { readFileSync, renameSync, statSync, writeFileSync } from "fs";
import type { CaptureState, StateFileTimes, TranscriptPosition } from "./types.js";

/** The saved fields, or none when the file is missing or corrupt. */
export function readSavedFields<State>(statePath: string): Partial<State> {
  try {
    return JSON.parse(readFileSync(statePath, "utf-8")) as Partial<State>;
  } catch {
    // A missing or corrupt state starts over, which only ever moves an opt-in time later.
    return {};
  }
}

/**
 * A state file's saved times, the missing ones filled: `createdAt` from the opt-in time, else the file's modification
 * time; `updatedAt` from the modification time. A file that cannot be read has no times.
 */
export function resolveStateFileTimes(savedTimes: StateFileTimes, statePath: string, optInAt?: string): StateFileTimes {
  let modifiedAt: string;
  try {
    modifiedAt = statSync(statePath).mtime.toISOString();
  } catch {
    return {};
  }
  return { createdAt: savedTimes.createdAt ?? optInAt ?? modifiedAt, updatedAt: savedTimes.updatedAt ?? modifiedAt };
}

/** Replace a state file atomically, stamping `updatedAt` with `writtenAt`, and `createdAt` on its first write; its directory must exist. */
export function writeStateFile<State extends StateFileTimes>(statePath: string, savedState: State, writtenAt: string): void {
  const stagingPath = `${statePath}.${process.pid}.tmp`;
  const stampedState = { ...savedState, createdAt: savedState.createdAt ?? writtenAt, updatedAt: writtenAt };
  writeFileSync(stagingPath, `${JSON.stringify(stampedState, null, 2)}\n`, "utf-8");
  renameSync(stagingPath, statePath);
}

/** The saved state, or one that has never opted in when the file is missing or corrupt. */
export function readCaptureState(statePath: string): CaptureState {
  const savedState = readSavedFields<CaptureState>(statePath);
  return {
    ...savedState,
    ...resolveStateFileTimes(savedState, statePath, savedState.captureSince),
    transcripts: savedState.transcripts ?? {},
  };
}

/** Replace the saved state at `writtenAt`; its directory must exist. */
export function writeCaptureState(statePath: string, captureState: CaptureState, writtenAt: string): void {
  writeStateFile(statePath, captureState, writtenAt);
}

/** The position to save after a read: `updatedAt` moves to `readAt` only when the offset moved. */
export function stampTranscriptPosition(
  nextPosition: TranscriptPosition,
  previousPosition: TranscriptPosition,
  readAt: string,
): TranscriptPosition {
  const { updatedAt: _carriedUpdatedAt, ...positionFields } = nextPosition;
  const updatedAt = nextPosition.offsetBytes === previousPosition.offsetBytes ? previousPosition.updatedAt : readAt;
  return { ...positionFields, ...(updatedAt === undefined ? {} : { updatedAt: updatedAt }) };
}
