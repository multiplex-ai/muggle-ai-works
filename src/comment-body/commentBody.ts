import { QUOTE_LINE } from "./constants.js";

/**
 * A comment body without its `>` quote lines: what its author wrote, apart from what a quote-reply copied from the
 * post it answers — that post's loop marker, signature and decision boxes included.
 */
export function withoutQuotedLines(body: string): string {
  return body
    .split(/\r?\n/)
    .filter((line) => !QUOTE_LINE.test(line))
    .join("\n");
}
