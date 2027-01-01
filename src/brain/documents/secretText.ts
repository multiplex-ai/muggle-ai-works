import { SECRET_PATTERNS } from "./constants.js";
import { BrainDocumentError } from "./errors.js";
import { BrainDocumentProblem } from "./types.js";

/**
 * Refuses text holding what looks like a key or password, judging only lines the replaced text does not have.
 * @throws {BrainDocumentError} Naming the line by number only.
 */
export function refuseSecrets(text: string, replacedText = ""): void {
  const knownLines = new Set(replacedText.split(/\r?\n/));
  const lineAt = text
    .split(/\r?\n/)
    .findIndex((line) => !knownLines.has(line) && SECRET_PATTERNS.some((pattern) => pattern.test(line)));
  if (lineAt < 0) return;
  throw new BrainDocumentError(
    BrainDocumentProblem.LooksSecret,
    `Line ${lineAt + 1} looks like it holds a key or password, so nothing was written. Say where the value is kept instead of writing it.`,
  );
}
