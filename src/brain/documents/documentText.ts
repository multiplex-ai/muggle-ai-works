import { TextDecoder } from "util";
import { MAX_DOCUMENT_BYTES } from "./constants.js";
import { BrainDocumentError } from "./errors.js";
import { BrainDocumentProblem } from "./types.js";

const BYTE_ORDER_MARK = "\uFEFF";

/** Text of a document's bytes, byte order mark included; undefined when they are not UTF-8 text. */
export function decodeText(bytes: Buffer): string | undefined {
  try {
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    return text.includes("\0") ? undefined : text;
  } catch {
    return undefined;
  }
}

/** The error for a document over the size limit. */
export const tooLarge = (path: string): BrainDocumentError =>
  new BrainDocumentError(BrainDocumentProblem.TooLarge, `${path} is larger than ${MAX_DOCUMENT_BYTES / 1024} KB.`);

/** `text` with the line endings and byte order mark of the text it replaces; mixed endings are left as given. */
export function keepTextFormat(text: string, replacedText: string): string {
  const lineEndings = new Set(replacedText.match(/\r?\n/g) ?? []);
  const [lineEnding] = lineEndings;
  const converted = lineEndings.size === 1 ? text.replace(/\r?\n/g, lineEnding) : text;
  return replacedText.startsWith(BYTE_ORDER_MARK) && !converted.startsWith(BYTE_ORDER_MARK) ? `${BYTE_ORDER_MARK}${converted}` : converted;
}
