/**
 * Persisted progress of review comment collection.
 */

import { readSavedFields, writeStateFile } from "../taste-capture/capture-state.js";
import type { ReviewState } from "./types.js";

/** The saved state, or one that has never opted in when the file is missing or corrupt. */
export function readReviewState(statePath: string): ReviewState {
  const savedState = readSavedFields<ReviewState>(statePath);
  return {
    ...savedState,
    repositories: savedState.repositories ?? [],
    streams: savedState.streams ?? {},
    hostBackoffs: savedState.hostBackoffs ?? {},
  };
}

/** Replace the saved state; its directory must exist. */
export function writeReviewState(statePath: string, reviewState: ReviewState): void {
  writeStateFile(statePath, reviewState);
}
