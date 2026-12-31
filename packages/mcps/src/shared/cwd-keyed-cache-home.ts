/**
 * The home file of a cache keyed by working directory, read with no logger, so a script bundled with Node built-ins
 * alone can read it too.
 */

import * as fs from "node:fs";
import * as path from "node:path";

import type { ICwdKeyedCache, ICwdKeyedCacheFile } from "./cwd-keyed-cache-types.js";
import { getDataDir } from "./data-dir.js";

/**
 * Where a cache's home file lives.
 * @param cache - Cache descriptor.
 * @param dataDir - Muggle home directory.
 * @returns The file's path.
 */
export function resolveCwdCacheHomePath(cache: ICwdKeyedCache, dataDir: string = getDataDir()): string {
  return path.join(dataDir, cache.fileName);
}

/**
 * Every entry of a cache's home file.
 * @param cache - Cache descriptor.
 * @param onReadError - Told the file and the error when the file exists but cannot be read or parsed.
 * @param dataDir - Muggle home directory.
 * @returns The entries; empty when the file is missing or unreadable.
 */
export function readCwdCacheHomeEntries<TEntry>(
  cache: ICwdKeyedCache,
  onReadError?: (filePath: string, error: unknown) => void,
  dataDir: string = getDataDir(),
): Record<string, TEntry> {
  const filePath = resolveCwdCacheHomePath(cache, dataDir);
  try {
    if (!fs.existsSync(filePath)) {
      return {};
    }
    return (JSON.parse(fs.readFileSync(filePath, "utf-8")) as ICwdKeyedCacheFile<TEntry> | null)?.entries ?? {};
  } catch (error) {
    onReadError?.(filePath, error);
    return {};
  }
}

/**
 * The home file's entry for a working directory, without the in-project fallback.
 * @param cache - Cache descriptor.
 * @param cwd - Working directory the entry is keyed on.
 * @param dataDir - Muggle home directory.
 * @returns The entry, or null when the home file holds none.
 */
export function readHomeCwdEntry<TEntry>(cache: ICwdKeyedCache, cwd: string, dataDir: string = getDataDir()): TEntry | null {
  return readCwdCacheHomeEntries<TEntry>(cache, undefined, dataDir)[path.resolve(cwd)] ?? null;
}
