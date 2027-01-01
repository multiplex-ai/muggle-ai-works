import { lstatSync, readFileSync, readlinkSync } from "fs";
import { dirname, join, resolve } from "path";
import { CODE_FENCE } from "../map/constants.js";
import { INSTRUCTION_FILE_NAMES, INSTRUCTION_LINE, MAX_INSTRUCTION_FILE_BYTES, MAX_PLACE_LENGTH, PLACE_START, WRAPPED_PLACE } from "./constants.js";
import { isInsideWorkingTree } from "./workingTree.js";

// A value with spaces reads as prose unless it starts the way a path does.
const isPlaceLike = (value: string): boolean => PLACE_START.test(value) || (/[\\/]/.test(value) && !/\s/.test(value));

/** The place a `Muggle Brain:` line names, as written; lines inside code blocks are examples and are skipped. */
export function findNamedPlace(instructions: string): string | undefined {
  let isInCodeBlock = false;
  for (const line of instructions.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    if (CODE_FENCE.test(line)) {
      isInCodeBlock = !isInCodeBlock;
      continue;
    }
    const writtenValue = isInCodeBlock ? undefined : INSTRUCTION_LINE.exec(line)?.[1].trimEnd();
    if (!writtenValue || writtenValue.length > MAX_PLACE_LENGTH) continue;
    const wrapped = WRAPPED_PLACE.exec(writtenValue);
    if (wrapped) return wrapped[1] ?? wrapped[2] ?? wrapped[3];
    if (isPlaceLike(writtenValue)) return writtenValue;
  }
  return undefined;
}

function readInstructionFile(workingTreeRoot: string, fileName: string): string {
  try {
    let filePath = join(workingTreeRoot, fileName);
    // The repository chose what this file is: a link is followed only to a file of its own, never to a device or host.
    if (lstatSync(filePath).isSymbolicLink()) {
      filePath = resolve(dirname(filePath), readlinkSync(filePath));
      if (!isInsideWorkingTree(workingTreeRoot, filePath)) return "";
    }
    const stats = lstatSync(filePath);
    return stats.isFile() && stats.size <= MAX_INSTRUCTION_FILE_BYTES ? readFileSync(filePath, "utf8") : "";
  } catch {
    return "";
  }
}

/** The place a repository's own instruction files name. */
export function readInstructionPlace(workingTreeRoot: string): string | undefined {
  for (const fileName of INSTRUCTION_FILE_NAMES) {
    const place = findNamedPlace(readInstructionFile(workingTreeRoot, fileName));
    if (place !== undefined) return place;
  }
  return undefined;
}
