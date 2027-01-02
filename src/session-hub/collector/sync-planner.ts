import { createHash } from "crypto";
import { OVERSIZE_TEXT_MARKER, SEGMENT_MAX_PLAINTEXT_BYTES } from "../constants.js";
import { SyncOutcome, type CollectedSession, type NeutralTurn, type SessionSegment, type SourceSyncRecord, type SyncPlan } from "../types.js";

// Room a segment keeps for its header and JSON framing besides its turns and lines.
const SEGMENT_CONTENT_BYTES = SEGMENT_MAX_PLAINTEXT_BYTES - 16 * 1024;

/** Digest of the first `count` items of a list, so a later pass can tell whether they are still its prefix. */
export function prefixDigest(items: readonly unknown[], count: number): string {
  const prefixHash = createHash("sha256");
  for (const listEntry of items.slice(0, count)) prefixHash.update(JSON.stringify(listEntry)).update("\n");
  return prefixHash.digest("hex");
}

function cutText(text: string, maxBytes: number): string {
  if (Buffer.byteLength(text) <= maxBytes) return text;
  const kept = Buffer.from(text).subarray(0, maxBytes).toString("utf8");
  return `${kept}${OVERSIZE_TEXT_MARKER}`;
}

function cutStrings(value: unknown, maxBytes: number): unknown {
  if (typeof value === "string") return cutText(value, maxBytes);
  if (Array.isArray(value)) return value.map((nested) => cutStrings(nested, maxBytes));
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, nested]) => [key, cutStrings(nested, maxBytes)]));
}

// A single record larger than a segment keeps its shape with its long strings cut, so a continuation still parses.
function fitNativeLine(line: string): string {
  if (Buffer.byteLength(line) <= SEGMENT_CONTENT_BYTES) return line;
  try {
    return JSON.stringify(cutStrings(JSON.parse(line), SEGMENT_CONTENT_BYTES / 8));
  } catch {
    return cutText(line, SEGMENT_CONTENT_BYTES);
  }
}

function fitTurn(turn: NeutralTurn): NeutralTurn {
  return { ...turn, text: cutText(turn.text, SEGMENT_CONTENT_BYTES / 2) };
}

function chunkBySize<T>(items: T[], sizeOf: (entry: T) => number): T[][] {
  const chunks: T[][] = [];
  let currentChunk: T[] = [];
  let currentBytes = 0;
  for (const chunkEntry of items) {
    const entryBytes = sizeOf(chunkEntry);
    if (currentChunk.length > 0 && currentBytes + entryBytes > SEGMENT_CONTENT_BYTES / 2) {
      chunks.push(currentChunk);
      currentChunk = [];
      currentBytes = 0;
    }
    currentChunk.push(chunkEntry);
    currentBytes += entryBytes;
  }
  if (currentChunk.length > 0) chunks.push(currentChunk);
  return chunks;
}

function buildSegments(collected: CollectedSession, firstTurnIndex: number, firstNativeLineIndex: number): SessionSegment[] {
  const turnChunks = chunkBySize(collected.session.turns.slice(firstTurnIndex).map(fitTurn), (turn) => Buffer.byteLength(JSON.stringify(turn)));
  const lineChunks = chunkBySize(collected.nativeLines.slice(firstNativeLineIndex).map(fitNativeLine), (line) => Buffer.byteLength(line));
  const segmentCount = Math.max(turnChunks.length, lineChunks.length, 1);
  const segments: SessionSegment[] = [];
  let nextTurnIndex = firstTurnIndex;
  let nextLineIndex = firstNativeLineIndex;
  for (let segmentIndex = 0; segmentIndex < segmentCount; segmentIndex++) {
    const turns = turnChunks[segmentIndex] ?? [];
    const nativeLines = lineChunks[segmentIndex] ?? [];
    segments.push({ header: collected.session.header, firstTurnIndex: nextTurnIndex, turns: turns, firstNativeLineIndex: nextLineIndex, nativeLines: nativeLines });
    nextTurnIndex += turns.length;
    nextLineIndex += nativeLines.length;
  }
  return segments;
}

/**
 * Decides what one pass sends for a session. Nothing when it is unchanged; only what was appended when the uploaded
 * turns and lines are still its prefix; otherwise the whole session under the next revision, which replaces the
 * archive's segments (a Claude rewind moves the main line off what was uploaded).
 */
export function planSessionSync(previous: SourceSyncRecord | undefined, collected: CollectedSession): SyncPlan {
  const { turns } = collected.session;
  const { nativeLines } = collected;
  if (previous !== undefined) {
    const isPrefixKept = previous.uploadedTurnCount <= turns.length
      && previous.uploadedNativeLineCount <= nativeLines.length
      && prefixDigest(turns, previous.uploadedTurnCount) === previous.turnsDigest
      && prefixDigest(nativeLines, previous.uploadedNativeLineCount) === previous.nativeDigest;
    if (isPrefixKept) {
      const isUnchanged = previous.uploadedTurnCount === turns.length && previous.uploadedNativeLineCount === nativeLines.length;
      if (isUnchanged) return { outcome: SyncOutcome.Unchanged, revision: previous.revision, segments: [] };
      return {
        outcome: SyncOutcome.Appended,
        revision: previous.revision,
        segments: buildSegments(collected, previous.uploadedTurnCount, previous.uploadedNativeLineCount),
      };
    }
  }
  return { outcome: SyncOutcome.Replaced, revision: (previous?.revision ?? 0) + 1, segments: buildSegments(collected, 0, 0) };
}
