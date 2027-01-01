import { MARKDOWN_HEADING } from "./constants.js";
import type { MarkdownHeading } from "./types.js";

/** Reads a line as a Markdown heading, without its closing hashes. */
export function parseHeading(line: string): MarkdownHeading | undefined {
  const heading = MARKDOWN_HEADING.exec(line.trimEnd());
  return heading ? { level: heading[1].length, text: heading[2].replace(/\s#+$/, "").trimEnd() } : undefined;
}
