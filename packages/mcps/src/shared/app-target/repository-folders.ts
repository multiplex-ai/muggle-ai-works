/** Cached, read-only access to a repository's folders, by path relative to its root with forward slashes. */

import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { BUNDLE_FOLDER_PATTERN, IGNORED_FOLDER_NAMES } from "./app-target-constants.js";
import type { IFolderListing } from "./app-target-types.js";

export function joinPath(folder: string, name: string): string {
  return folder === "" ? name : `${folder}/${name}`;
}

export function parentFolder(path: string): string {
  return path.slice(0, Math.max(0, path.lastIndexOf("/")));
}

export function isIgnoredFolderName(name: string): boolean {
  return IGNORED_FOLDER_NAMES.has(name.toLowerCase());
}

/** Whether a scan goes into the folder. */
export function isScannableFolderName(name: string): boolean {
  return !name.startsWith(".") && !isIgnoredFolderName(name) && !BUNDLE_FOLDER_PATTERN.test(name);
}

export class RepositoryFolders {
  private readonly listings = new Map<string, Promise<IFolderListing>>();

  constructor(private readonly root: string) {}

  /** A folder that is missing or cannot be read lists as empty. */
  list(folder: string): Promise<IFolderListing> {
    let listing = this.listings.get(folder);
    if (listing === undefined) {
      listing = this.readListing(folder);
      this.listings.set(folder, listing);
    }
    return listing;
  }

  async readBytes(path: string): Promise<Buffer | null> {
    try {
      return await readFile(join(this.root, path));
    } catch {
      return null;
    }
  }

  /** A file that is missing or cannot be read is empty. */
  async readText(path: string): Promise<string> {
    return (await this.readBytes(path))?.toString("utf8").replace(/^\uFEFF/, "") ?? "";
  }

  /** @returns Null when the file is missing or is not a JSON object. */
  async readJsonObject(path: string): Promise<Record<string, unknown> | null> {
    try {
      const value: unknown = JSON.parse(await this.readText(path));
      return isJsonObject(value) ? value : null;
    } catch {
      return null;
    }
  }

  private async readListing(folder: string): Promise<IFolderListing> {
    try {
      const entries = await readdir(join(this.root, folder), { withFileTypes: true });
      entries.sort((left, right) => (left.name < right.name ? -1 : 1));
      return {
        files: entries.filter((entry) => entry.isFile()).map((entry) => entry.name),
        folders: entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name),
      };
    } catch {
      return { files: [], folders: [] };
    }
  }
}

export function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
