import type { JsonlEntry } from "./types.js";

/**
 * Splits a JSONL text into its parsed records beside their raw lines. A line that does not parse — a live session's
 * half-written last line — is skipped and picked up by the next pass.
 */
export function parseJsonl(text: string): JsonlEntry[] {
  const entries: JsonlEntry[] = [];
  for (const line of text.split("\n")) {
    const trimmedLine = line.trim();
    if (trimmedLine === "") continue;
    try {
      entries.push({ line: trimmedLine, record: JSON.parse(trimmedLine) as Record<string, unknown> });
    } catch {
      continue;
    }
  }
  return entries;
}
