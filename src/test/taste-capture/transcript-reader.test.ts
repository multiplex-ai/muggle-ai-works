import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { readLookbackLines, readTranscriptChunk } from "../../taste-capture/transcript-reader.js";

let directory: string;
let transcriptPath: string;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "capture-reader-"));
  transcriptPath = join(directory, "session.jsonl");
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});

describe("readTranscriptChunk", () => {
  it("returns complete lines with the byte each starts at, leaving a half-written line", () => {
    writeFileSync(transcriptPath, "héllo\nsecond\nhalf");

    const chunk = readTranscriptChunk(transcriptPath, 0, 1024);

    expect(chunk.lines).toEqual([
      { lineText: "héllo", startOffset: 0 },
      { lineText: "second", startOffset: 7 },
    ]);
    expect(chunk.endOffset).toBe(14);
  });

  it("resumes at the position and stops at the chunk limit on a line boundary", () => {
    writeFileSync(transcriptPath, "aaaa\nbbbb\ncccc\n");

    const chunk = readTranscriptChunk(transcriptPath, 5, 7);

    expect(chunk.lines).toEqual([{ lineText: "bbbb", startOffset: 5 }]);
    expect(chunk.endOffset).toBe(10);
  });

  it("moves past a line longer than the chunk instead of stalling on it", () => {
    writeFileSync(transcriptPath, `${"x".repeat(50)}\nnext\n`);

    const skipped = readTranscriptChunk(transcriptPath, 0, 16);

    expect(skipped.lines).toEqual([]);
    expect(skipped.endOffset).toBe(51);
    expect(readTranscriptChunk(transcriptPath, skipped.endOffset, 16).lines).toEqual([{ lineText: "next", startOffset: 51 }]);
  });

  it("waits for a long line that is still being written", () => {
    writeFileSync(transcriptPath, "x".repeat(50));

    expect(readTranscriptChunk(transcriptPath, 0, 16).endOffset).toBe(0);
    appendFileSync(transcriptPath, "\n");
    expect(readTranscriptChunk(transcriptPath, 0, 16).endOffset).toBe(51);
  });
});

describe("readLookbackLines", () => {
  it("returns the whole lines just before a position", () => {
    writeFileSync(transcriptPath, "first\nsecond\nthird\n");

    expect(readLookbackLines(transcriptPath, 13, 10)).toEqual(["second"]);
    expect(readLookbackLines(transcriptPath, 13, 100)).toEqual(["first", "second"]);
    expect(readLookbackLines(transcriptPath, 0, 100)).toEqual([]);
  });
});
