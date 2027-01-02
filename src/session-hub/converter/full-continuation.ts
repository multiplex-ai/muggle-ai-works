import { randomUUID } from "crypto";
import { CODEX_ROLLOUT_PREFIX } from "../constants.js";
import { HarnessKind, type DestinationSessionFile } from "../types.js";
import { claudeProjectDirName, codexRolloutTime, uuidV7 } from "./ids.js";

function withCwd(value: unknown, destinationCwd: string): unknown {
  if (Array.isArray(value)) return value.map((nested) => withCwd(nested, destinationCwd));
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, nested]) => [key, key === "cwd" && typeof nested === "string" ? destinationCwd : withCwd(nested, destinationCwd)]),
  );
}

function rewriteLine(line: string, sourceSessionId: string, newSessionId: string, destinationCwd: string): string {
  const renamedLine = line.split(sourceSessionId).join(newSessionId);
  try {
    return JSON.stringify(withCwd(JSON.parse(renamedLine), destinationCwd));
  } catch {
    return renamedLine;
  }
}

/**
 * Builds a same-harness continuation from the source's own masked lines: every turn and record kept, under a new
 * session id so it never overwrites a session already on the destination, with each `cwd` pointed at the destination
 * checkout.
 */
export function buildFullContinuation(fields: {
  harness: HarnessKind;
  nativeLines: string[];
  sourceSessionId: string;
  destinationCwd: string;
  nowMs: number;
}): DestinationSessionFile {
  const newSessionId = fields.harness === HarnessKind.Codex ? uuidV7(fields.nowMs) : randomUUID();
  const lines = fields.nativeLines.map((line) => rewriteLine(line, fields.sourceSessionId, newSessionId, fields.destinationCwd));
  if (fields.harness === HarnessKind.ClaudeCode) {
    return { nativeSessionId: newSessionId, relativePath: [claudeProjectDirName(fields.destinationCwd), `${newSessionId}.jsonl`], lines: lines };
  }
  const { dayDirs, stamp } = codexRolloutTime(fields.nowMs);
  return { nativeSessionId: newSessionId, relativePath: [...dayDirs, `${CODEX_ROLLOUT_PREFIX}${stamp}-${newSessionId}.jsonl`], lines: lines };
}
