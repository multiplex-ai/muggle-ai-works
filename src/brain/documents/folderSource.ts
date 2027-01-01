import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, statSync, type Stats } from "fs";
import { basename, dirname, join, relative, sep } from "path";
import { normalizeBrainPath } from "../map/brainPath.js";
import { MAX_DOCUMENTS, MAX_DOCUMENT_BYTES, MAX_DOCUMENT_DEPTH } from "./constants.js";
import { isMarkdownName, isSearchedFolder } from "./documentPath.js";
import { tooLarge } from "./documentText.js";
import { BrainDocumentError } from "./errors.js";
import { BrainDocumentProblem, type DocumentBytes, type DocumentListing, type DocumentSource, type FolderRoot } from "./types.js";

const isMissing = (error: unknown): boolean => (error as NodeJS.ErrnoException).code === "ENOENT";

const unreachable = (): BrainDocumentError =>
  new BrainDocumentError(BrainDocumentProblem.Unreachable, "The brain's folder cannot be reached. Nothing was written.");

const leadsElsewhere = (): BrainDocumentError =>
  new BrainDocumentError(BrainDocumentProblem.NotADocument, "The path passes through a link or a file, or leaves the brain, so it was not used.");

function realPathOfMissing(location: string): string {
  try {
    return realpathSync.native(location);
  } catch (error) {
    const parent = dirname(location);
    if (!isMissing(error) || parent === location) throw error;
    return join(realPathOfMissing(parent), basename(location));
  }
}

/** Fixes where a folder brain is; undefined when it cannot be reached. A missing folder is one the lookup allowed to be created. */
export function openFolderRoot(location: string): FolderRoot | undefined {
  try {
    return statSync(location).isDirectory() ? { location: location, realPath: realpathSync.native(location), isNew: false } : undefined;
  } catch (error) {
    if (!isMissing(error)) return undefined;
  }
  try {
    return { location: location, realPath: realPathOfMissing(location), isNew: true };
  } catch {
    return undefined;
  }
}

/** Whether the root is there now, still leading where it did. */
function isRootPresent(root: FolderRoot): boolean {
  let realPath: string;
  try {
    realPath = realpathSync.native(root.location);
  } catch (error) {
    if (root.isNew && isMissing(error)) return false;
    throw unreachable();
  }
  if (realPath !== root.realPath) throw leadsElsewhere();
  return true;
}

function lstatIfPresent(path: string): Stats | undefined {
  try {
    return lstatSync(path);
  } catch (error) {
    if (isMissing(error)) return undefined;
    throw leadsElsewhere();
  }
}

function assertInside(root: FolderRoot, realPath: string): void {
  // The real path also undoes other names for one place, such as a Windows short name for `.git`.
  const path = relative(root.realPath, realPath).split(sep).join("/");
  if (path !== "" && normalizeBrainPath(path) === undefined) throw leadsElsewhere();
}

/**
 * The absolute path of a document, checked on disk now.
 * @returns undefined when it, or a folder above it, does not exist.
 * @throws {BrainDocumentError} When any part is a link, or the root moved or is out of reach.
 */
export function locateDocument(root: FolderRoot, path: string, shouldCreateFolders = false): string | undefined {
  const segments = path.split("/");
  // On Windows a colon names a hidden stream of another file.
  if (sep === "\\" && path.includes(":")) throw leadsElsewhere();
  if (!isRootPresent(root)) {
    if (!shouldCreateFolders) return undefined;
    mkdirSync(root.location, { recursive: true });
    if (!isRootPresent(root)) throw unreachable();
  }
  let current = root.realPath;
  for (const folder of segments.slice(0, -1)) {
    current = join(current, folder);
    let stats = lstatIfPresent(current);
    if (!stats && shouldCreateFolders) {
      mkdirSync(current);
      stats = lstatIfPresent(current);
    }
    if (!stats) return undefined;
    if (!stats.isDirectory()) throw leadsElsewhere();
  }
  assertInside(root, realpathSync.native(current));
  const documentPath = join(current, segments[segments.length - 1]);
  const stats = lstatIfPresent(documentPath);
  if (!stats) return shouldCreateFolders ? documentPath : undefined;
  if (!stats.isFile()) throw leadsElsewhere();
  return documentPath;
}

/** A document's bytes, never read through a link. */
export function readFolderDocument(root: FolderRoot, path: string): Buffer | undefined {
  const documentPath = locateDocument(root, path);
  if (documentPath === undefined) return undefined;
  let fileDescriptor: number;
  try {
    // The flags do not exist on Windows; the check above stands alone there.
    fileDescriptor = openSync(documentPath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  } catch (error) {
    if (isMissing(error)) return undefined;
    throw new BrainDocumentError(BrainDocumentProblem.Unreachable, `${path} could not be opened.`);
  }
  try {
    const stats = fstatSync(fileDescriptor);
    if (!stats.isFile()) throw leadsElsewhere();
    if (stats.size > MAX_DOCUMENT_BYTES) throw tooLarge(path);
    return readFileSync(fileDescriptor);
  } finally {
    closeSync(fileDescriptor);
  }
}

function listFolder(root: FolderRoot): DocumentListing {
  const listing: DocumentListing = { paths: [], isIncomplete: false };
  if (!isRootPresent(root)) return listing;
  const visit = (folder: string, depth: number): void => {
    let entries;
    try {
      entries = readdirSync(join(root.realPath, folder), { withFileTypes: true });
    } catch {
      if (folder === "") throw unreachable();
      listing.isIncomplete = true;
      return;
    }
    // A link is neither a file nor a directory here, so none is followed.
    for (const entry of entries) {
      const path = folder ? `${folder}/${entry.name}` : entry.name;
      if (normalizeBrainPath(path) !== path) continue;
      if (entry.isFile() && !entry.name.startsWith(".") && isMarkdownName(entry.name)) {
        if (listing.paths.length < MAX_DOCUMENTS) listing.paths.push(path);
        else listing.isIncomplete = true;
      } else if (entry.isDirectory() && isSearchedFolder(entry.name)) {
        if (depth < MAX_DOCUMENT_DEPTH) visit(path, depth + 1);
        else listing.isIncomplete = true;
      }
    }
  };
  visit("", 0);
  listing.paths.sort();
  return listing;
}

/** Reads a brain's folder, checking on every read that the path has not been led elsewhere. */
export function createFolderSource(root: FolderRoot): DocumentSource {
  return {
    list: () => listFolder(root),
    read: (path) => readFolderDocument(root, path),
    *readEach(paths): Iterable<DocumentBytes> {
      for (const path of paths) {
        let bytes: Buffer | undefined;
        try {
          bytes = readFolderDocument(root, path);
        } catch {
          continue;
        }
        if (bytes) yield { path: path, bytes: bytes };
      }
    },
  };
}
