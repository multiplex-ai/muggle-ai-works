import { randomUUID } from "crypto";
import { chmodSync, rmSync, statSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { replaceFileSync } from "../../guardrails/store/atomicReplace.js";
import { MAX_DOCUMENT_BYTES } from "./constants.js";
import { toDocumentPath } from "./documentPath.js";
import { keepTextFormat, tooLarge } from "./documentText.js";
import { BrainDocumentError } from "./errors.js";
import { locateDocument, readFolderDocument } from "./folderSource.js";
import { rememberWording } from "./quotes.js";
import { refuseSecrets } from "./secretText.js";
import { BrainDocumentProblem, type BrainDocument, type FolderRoot, type OpenBrain } from "./types.js";
import { isWrittenBySlot, recordWrittenBySlot } from "./writtenDocuments.js";

function requireFolder(brain: OpenBrain): FolderRoot {
  if (brain.folder) return brain.folder;
  throw new BrainDocumentError(BrainDocumentProblem.ReadOnly, "A git brain is changed through a pull request, from a worktree of it.");
}

function checkText(path: string, text: string, replacedText?: string): void {
  if (Buffer.byteLength(text) > MAX_DOCUMENT_BYTES) throw tooLarge(path);
  refuseSecrets(text, replacedText);
}

/**
 * Writes a new document for a slot, creating the folders above it.
 * @throws {BrainDocumentError} When anything is already there, or the text or path is refused.
 */
export function createDocument(brain: OpenBrain, writtenPath: string, text: string, slot: string): BrainDocument {
  const root = requireFolder(brain);
  const path = toDocumentPath(writtenPath);
  checkText(path, text);
  rememberWording(brain.connection.location, text, brain.dataDir);
  const documentPath = locateDocument(root, path, true);
  if (documentPath === undefined) throw new BrainDocumentError(BrainDocumentProblem.Unreachable, "The brain's folder cannot be reached.");
  let isCreated = false;
  try {
    // Exclusive, so a document that appears at the last moment is never replaced.
    writeFileSync(documentPath, "", { flag: "wx" });
    isCreated = true;
    writeFileSync(documentPath, text);
    recordWrittenBySlot(brain, path, slot);
  } catch (error) {
    if (isCreated) rmSync(documentPath, { force: true });
    else if ((error as NodeJS.ErrnoException).code === "EEXIST") {
      throw new BrainDocumentError(BrainDocumentProblem.AlreadyExists, `${path} already exists and was left as it is. Choose another name.`);
    }
    throw error;
  }
  return { path: path, text: text };
}

/**
 * Replaces a document this slot wrote, keeping its line endings.
 * @param document - The document as last read; an edit made since is never lost.
 * @returns The document as stored.
 * @throws {BrainDocumentError} When another slot or person wrote it, it changed, or the text is refused.
 */
export function replaceDocument(brain: OpenBrain, document: BrainDocument, text: string, slot: string): BrainDocument {
  const root = requireFolder(brain);
  const path = toDocumentPath(document.path);
  if (!isWrittenBySlot(brain, path, slot)) {
    throw new BrainDocumentError(BrainDocumentProblem.NotOwned, `${path} was not written by this change, so it was left as it is.`);
  }
  const storedText = keepTextFormat(text, document.text);
  checkText(path, storedText, document.text);
  rememberWording(brain.connection.location, storedText, brain.dataDir);
  const documentPath = locateDocument(root, path);
  const changed = new BrainDocumentError(BrainDocumentProblem.Changed, `${path} was changed or removed after it was read, so it was left as it is. Read it again.`);
  if (documentPath === undefined) throw changed;
  const stagingPath = join(dirname(documentPath), `.${randomUUID()}.tmp`);
  try {
    writeFileSync(stagingPath, storedText, { flag: "wx" });
    chmodSync(stagingPath, statSync(documentPath).mode);
    if (!readFolderDocument(root, path)?.equals(Buffer.from(document.text))) throw changed;
    replaceFileSync(stagingPath, documentPath);
  } finally {
    rmSync(stagingPath, { force: true });
  }
  return { path: path, text: storedText };
}
