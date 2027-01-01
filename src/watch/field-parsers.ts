import { closeSync, fstatSync, openSync, readSync } from "../service-isolation/guarded-fs.js";
import { LINE_FEED_BYTE, SESSION_FILE_HEAD_BYTES } from "./constants.js";

/** The enum member equal to `candidate`, or undefined for anything else — external JSON is never trusted to match. */
export function enumValueOf<T extends string>(values: Record<string, T>, candidate: unknown): T | undefined {
  return Object.values(values).find((value) => value === candidate);
}

/** `candidate` when it is a non-empty string, otherwise undefined. */
export function optionalString(candidate: unknown): string | undefined {
  return typeof candidate === "string" && candidate.length > 0 ? candidate : undefined;
}

/**
 * The first `byteCount` bytes of a file as UTF-8, or undefined when it cannot be read.
 * Session metadata sits on a transcript's first lines, and the files themselves run to megabytes.
 */
export function readFileHead(filePath: string, byteCount: number = SESSION_FILE_HEAD_BYTES): string | undefined {
  let fileDescriptor: number | undefined;
  try {
    fileDescriptor = openSync(filePath, "r");
    const buffer = Buffer.alloc(byteCount);
    const bytesRead = readSync(fileDescriptor, buffer, 0, byteCount, 0);
    return buffer.subarray(0, bytesRead).toString("utf-8");
  } catch {
    return undefined;
  } finally {
    if (fileDescriptor !== undefined) closeSync(fileDescriptor);
  }
}

/**
 * The complete lines in the last `byteCount` bytes of a file, oldest first, or
 * undefined when it cannot be read. A line cut by the window's start is dropped.
 */
export function readFileTailLines(filePath: string, byteCount: number): string[] | undefined {
  let fileDescriptor: number | undefined;
  try {
    fileDescriptor = openSync(filePath, "r");
    const fileSize = fstatSync(fileDescriptor).size;
    const start = Math.max(0, fileSize - byteCount);
    const buffer = Buffer.alloc(fileSize - start);
    const bytesRead = readSync(fileDescriptor, buffer, 0, buffer.length, start);
    const lines = buffer.subarray(0, bytesRead).toString("utf-8").split(/\r?\n/);
    return (start > 0 ? lines.slice(1) : lines).filter((line) => line.length > 0);
  } catch {
    return undefined;
  } finally {
    if (fileDescriptor !== undefined) closeSync(fileDescriptor);
  }
}

/** Whether a non-empty file's last byte is anything but a line feed; false for an empty or unreadable file. */
export function isLastLineUnterminated(filePath: string): boolean {
  let fileDescriptor: number | undefined;
  try {
    fileDescriptor = openSync(filePath, "r");
    const fileSize = fstatSync(fileDescriptor).size;
    if (fileSize === 0) return false;
    const lastByte = Buffer.alloc(1);
    readSync(fileDescriptor, lastByte, 0, 1, fileSize - 1);
    return lastByte[0] !== LINE_FEED_BYTE;
  } catch {
    return false;
  } finally {
    if (fileDescriptor !== undefined) closeSync(fileDescriptor);
  }
}

/** The first JSON-escaped `"cwd": "…"` value in a session file's head, decoded. */
export function cwdFromSessionHead(head: string): string | undefined {
  const parts = head.match(/"cwd"\s*:\s*("(?:[^"\\]|\\.)*")/);
  if (!parts) return undefined;
  try {
    return optionalString(JSON.parse(parts[1]));
  } catch {
    return undefined;
  }
}
