/** One JSONL line: its raw text and its parsed record. */
export interface JsonlEntry {
  line: string;
  record: Record<string, unknown>;
}
