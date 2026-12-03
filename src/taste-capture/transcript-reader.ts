/**
 * Reads a growing JSONL transcript in bounded pieces, by byte position.
 */

import { closeSync, fstatSync, openSync, readSync } from "fs";
import type { TranscriptChunk, TranscriptLine } from "./types.js";

const NEWLINE_BYTE = 0x0a;

function readBytes(fileDescriptor: number, position: number, byteCount: number): Buffer {
  const buffer = Buffer.alloc(byteCount);
  return buffer.subarray(0, readSync(fileDescriptor, buffer, 0, byteCount, position));
}

// Splitting on the newline byte keeps positions exact however many bytes a character takes.
function splitLines(bytes: Buffer, firstByteOffset: number): TranscriptLine[] {
  const lines: TranscriptLine[] = [];
  let lineStart = 0;
  for (let newlineAt = bytes.indexOf(NEWLINE_BYTE); newlineAt !== -1; newlineAt = bytes.indexOf(NEWLINE_BYTE, lineStart)) {
    lines.push({ lineText: bytes.toString("utf-8", lineStart, newlineAt), startOffset: firstByteOffset + lineStart });
    lineStart = newlineAt + 1;
  }
  return lines;
}

// A line that does not fit a chunk is a pasted file or a tool's output, not something typed; it is passed over.
function skipOversizedLine(fileDescriptor: number, offsetBytes: number, scannedBytes: number, chunkBytes: number): TranscriptChunk {
  const fileSize = fstatSync(fileDescriptor).size;
  let position = offsetBytes + scannedBytes;
  while (position < fileSize) {
    const bytes = readBytes(fileDescriptor, position, chunkBytes);
    if (bytes.length === 0) break;
    const newlineAt = bytes.indexOf(NEWLINE_BYTE);
    if (newlineAt !== -1) {
      const endOffset = position + newlineAt + 1;
      return { lines: [], endOffset: endOffset, bytesRead: endOffset - offsetBytes };
    }
    position += bytes.length;
  }
  return { lines: [], endOffset: offsetBytes, bytesRead: position - offsetBytes };
}

/**
 * The complete lines starting at `offsetBytes`, within `chunkBytes`. A half-written last line is left for
 * the next read, and a line longer than the chunk is skipped once it is complete.
 */
export function readTranscriptChunk(transcriptPath: string, offsetBytes: number, chunkBytes: number): TranscriptChunk {
  const fileDescriptor = openSync(transcriptPath, "r");
  try {
    const bytes = readBytes(fileDescriptor, offsetBytes, chunkBytes);
    const lastNewlineAt = bytes.lastIndexOf(NEWLINE_BYTE);
    if (lastNewlineAt === -1) {
      if (bytes.length < chunkBytes) return { lines: [], endOffset: offsetBytes, bytesRead: bytes.length };
      return skipOversizedLine(fileDescriptor, offsetBytes, bytes.length, chunkBytes);
    }
    return {
      lines: splitLines(bytes.subarray(0, lastNewlineAt + 1), offsetBytes),
      endOffset: offsetBytes + lastNewlineAt + 1,
      bytesRead: bytes.length,
    };
  } finally {
    closeSync(fileDescriptor);
  }
}

/** The whole lines in the `lookbackBytes` before a line boundary at `offsetBytes`. */
export function readLookbackLines(transcriptPath: string, offsetBytes: number, lookbackBytes: number): string[] {
  const startOffset = Math.max(0, offsetBytes - lookbackBytes);
  // One byte earlier shows whether the window opens on a line boundary.
  const readFrom = Math.max(0, startOffset - 1);
  const fileDescriptor = openSync(transcriptPath, "r");
  try {
    const bytes = readBytes(fileDescriptor, readFrom, offsetBytes - readFrom);
    const firstLineAt = startOffset === 0 ? 0 : bytes.indexOf(NEWLINE_BYTE) + 1;
    return splitLines(bytes.subarray(firstLineAt), readFrom + firstLineAt).map((line) => line.lineText);
  } finally {
    closeSync(fileDescriptor);
  }
}
