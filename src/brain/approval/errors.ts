import type { ApprovalProblem } from "./types.js";

/** A submission, approval or rejection that was refused; nothing was approved. */
export class ApprovalError extends Error {
  constructor(
    readonly problem: ApprovalProblem,
    message: string,
  ) {
    super(message);
    this.name = "ApprovalError";
  }
}
