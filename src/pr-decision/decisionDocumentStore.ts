import { readFileSync, writeFileSync } from "fs";
import { isAbsolute, join, normalize, sep } from "path";

/** Whether a recorded spec document path stays inside its repo: relative, with no `..` segment. */
export function isRepoRelativePath(documentPath: string): boolean {
  if (documentPath.trim() === "" || isAbsolute(documentPath) || /^[A-Za-z]:/.test(documentPath)) return false;
  return !normalize(documentPath).split(sep).includes("..");
}

/** The spec document's text in a working tree, or null when the path leaves the repo or the file cannot be read. */
export function readWorkingTreeDocument(workingTreePath: string, documentPath: string): string | null {
  if (!isRepoRelativePath(documentPath)) return null;
  try {
    return readFileSync(join(workingTreePath, documentPath), "utf-8");
  } catch {
    return null;
  }
}

/** Writes the spec document's text into a working tree; false when the path leaves the repo or the write failed. */
export function writeWorkingTreeDocument(workingTreePath: string, documentPath: string, fileText: string): boolean {
  if (!isRepoRelativePath(documentPath)) return false;
  try {
    writeFileSync(join(workingTreePath, documentPath), fileText);
    return true;
  } catch {
    return false;
  }
}
