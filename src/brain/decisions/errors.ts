import type { DecisionProblem } from "./types.js";

/** A proposal that could not be saved or found. */
export class DecisionError extends Error {
  constructor(
    readonly problem: DecisionProblem,
    message: string,
  ) {
    super(message);
    this.name = "DecisionError";
  }
}
