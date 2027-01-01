import type { PathGuardRefusal } from "./types.js";

/** Thrown when the standing service reaches for a path outside its allowed roots. */
export class PathOutsideRootsError extends Error {
  readonly refusal: PathGuardRefusal;

  constructor(refusal: PathGuardRefusal) {
    super(`muggle watch isolation: ${refusal.access} of ${refusal.requestedPath} refused — ${refusal.reason}`);
    this.name = "PathOutsideRootsError";
    this.refusal = refusal;
  }
}
