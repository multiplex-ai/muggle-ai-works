import { extname } from "path";
import { DEPENDENCY_FOLDER_NAMES, MARKDOWN_EXTENSIONS } from "../map/constants.js";
import { normalizeBrainPath } from "../map/brainPath.js";
import { MAX_DOCUMENT_DEPTH } from "./constants.js";
import { BrainDocumentError } from "./errors.js";
import { BrainDocumentProblem } from "./types.js";

/** Whether a name is a Markdown file's. */
export const isMarkdownName = (name: string): boolean => MARKDOWN_EXTENSIONS.has(extname(name).toLowerCase());

/** Whether a folder is searched: not hidden, and not installed packages. */
export const isSearchedFolder = (name: string): boolean => !name.startsWith(".") && !DEPENDENCY_FOLDER_NAMES.has(name.toLowerCase());

/** Whether a path is listed as a document, by the rules a walk of a folder follows. */
export function isListedPath(path: string): boolean {
  const folders = path.split("/");
  const name = folders.pop() ?? "";
  return (
    normalizeBrainPath(path) === path &&
    !name.startsWith(".") &&
    isMarkdownName(name) &&
    folders.length <= MAX_DOCUMENT_DEPTH &&
    folders.every(isSearchedFolder)
  );
}

/**
 * A written path as a document's path inside the brain.
 * @throws {BrainDocumentError} When it leaves the brain or is not a Markdown file.
 */
export function toDocumentPath(writtenPath: string): string {
  const path = normalizeBrainPath(writtenPath);
  if (path !== undefined && isMarkdownName(path)) return path;
  throw new BrainDocumentError(BrainDocumentProblem.NotADocument, "Only Markdown files inside the brain can be used. Give the path relative to the brain's root.");
}
