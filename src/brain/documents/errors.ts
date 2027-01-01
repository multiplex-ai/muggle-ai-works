import type { BrainDocumentProblem } from "./types.js";

/** A refused or failed read or write; its message never repeats document text. */
export class BrainDocumentError extends Error {
  constructor(
    readonly problem: BrainDocumentProblem,
    message: string,
  ) {
    super(message);
    this.name = "BrainDocumentError";
  }
}
