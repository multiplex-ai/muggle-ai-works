import { closeSync, openSync, readSync, readdirSync, type Dirent } from "fs";
import { extname, join } from "path";
import {
  DEPENDENCY_FOLDER_NAMES,
  HEADING_SCAN_BYTES,
  MARKDOWN_EXTENSIONS,
  MAX_HEADINGS_PER_FOLDER,
  MAX_OUTLINE_DEPTH,
  MAX_OUTLINE_FOLDERS,
} from "./constants.js";
import { parseHeading } from "./heading.js";
import type { KnowledgeBaseOutline, OutlineFolder } from "./types.js";

function readFirstHeading(filePath: string): string | undefined {
  try {
    const fileDescriptor = openSync(filePath, "r");
    try {
      const buffer = Buffer.alloc(HEADING_SCAN_BYTES);
      const text = buffer.toString("utf8", 0, readSync(fileDescriptor, buffer, 0, HEADING_SCAN_BYTES, 0));
      for (const line of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
        const heading = parseHeading(line);
        if (heading) return heading.text;
      }
      return undefined;
    } finally {
      closeSync(fileDescriptor);
    }
  } catch {
    return undefined;
  }
}

function listVisibleEntries(folderPath: string): Dirent[] {
  return readdirSync(folderPath, { withFileTypes: true })
    .filter((entry) => !entry.name.startsWith("."))
    .sort((left, right) => (left.name < right.name ? -1 : 1));
}

/**
 * The folders, file counts and headings of an existing knowledge base, without following links.
 * @throws When the root itself cannot be listed.
 */
export function outlineKnowledgeBase(root: string): KnowledgeBaseOutline {
  const folders: OutlineFolder[] = [];
  let isTruncated = false;

  const visit = (relativePath: string, entries: Dirent[], depth: number): void => {
    if (folders.length >= MAX_OUTLINE_FOLDERS) {
      isTruncated = true;
      return;
    }
    const files = entries.filter((entry) => entry.isFile());
    const documents = files.filter((file) => MARKDOWN_EXTENSIONS.has(extname(file.name).toLowerCase()));
    if (documents.length > MAX_HEADINGS_PER_FOLDER) isTruncated = true;
    folders.push({
      path: relativePath || ".",
      fileCount: files.length,
      headings: documents
        .slice(0, MAX_HEADINGS_PER_FOLDER)
        .map((document) => readFirstHeading(join(root, relativePath, document.name)))
        .filter((heading): heading is string => heading !== undefined),
    });
    for (const entry of entries) {
      if (!entry.isDirectory() || DEPENDENCY_FOLDER_NAMES.has(entry.name.toLowerCase())) continue;
      if (depth === MAX_OUTLINE_DEPTH || folders.length >= MAX_OUTLINE_FOLDERS) {
        isTruncated = true;
        return;
      }
      const childPath = relativePath ? `${relativePath}/${entry.name}` : entry.name;
      let childEntries: Dirent[];
      try {
        childEntries = listVisibleEntries(join(root, childPath));
      } catch {
        isTruncated = true;
        continue;
      }
      visit(childPath, childEntries, depth + 1);
    }
  };

  visit("", listVisibleEntries(root), 0);
  return { folders: folders, isTruncated: isTruncated };
}
