/** Builders for synthetic Claude transcript lines. */

/** A message the user typed. */
export function typedEntry(text: string, timestamp: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    type: "user",
    origin: { kind: "human" },
    entrypoint: "cli",
    isSidechain: false,
    timestamp: timestamp,
    cwd: "/work/app",
    message: { role: "user", content: text },
    ...overrides,
  };
}

/** A block of agent text. */
export function agentEntry(text: string, timestamp: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    type: "assistant",
    isSidechain: false,
    timestamp: timestamp,
    message: { role: "assistant", content: [{ type: "text", text: text }] },
    ...overrides,
  };
}

/** A tool result, as the answer to a question arrives. */
export function toolResultEntry(resultText: string, timestamp: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    type: "user",
    entrypoint: "cli",
    isSidechain: false,
    timestamp: timestamp,
    cwd: "/work/app",
    message: { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_1", content: resultText }] },
    ...overrides,
  };
}

/** Entries as JSONL, each line terminated. */
export function toTranscript(entries: Record<string, unknown>[]): string {
  return entries.map((entry) => `${JSON.stringify(entry)}\n`).join("");
}
