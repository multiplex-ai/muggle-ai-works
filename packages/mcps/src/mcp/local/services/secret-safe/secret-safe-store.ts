import * as fs from "node:fs";

import { SECRET_SAFE_INDEX_VERSION, SECRET_SAFE_REF_PREFIX } from "./secret-safe-constants.js";
import { getSecretSafeIndexPath, writeOwnerOnlyFileAtomically } from "./secret-safe-files.js";
import type {
  ISecretSafeEntry,
  ISecretSafeEntrySummary,
  ISecretSafeIndex,
  ISecretSafePutOutcome,
  SecretSafeEntryDraft,
} from "./secret-safe-types.js";

/**
 * Read the safe's index. A missing file is an empty safe.
 * @returns The index.
 * @throws Error when the file exists but is not a safe index.
 */
export function readSecretSafeIndex(): ISecretSafeIndex {
  const indexPath = getSecretSafeIndexPath();
  if (!fs.existsSync(indexPath)) {
    return { version: SECRET_SAFE_INDEX_VERSION, entries: [] };
  }
  const parsedIndex = JSON.parse(fs.readFileSync(indexPath, "utf8")) as Partial<ISecretSafeIndex>;
  if (!Array.isArray(parsedIndex.entries)) {
    throw new Error(`${indexPath} is not a Muggle safe index.`);
  }
  return { version: parsedIndex.version ?? SECRET_SAFE_INDEX_VERSION, entries: parsedIndex.entries };
}

/**
 * Find one safe entry by name.
 * @param entryName - The entry's name.
 * @returns The entry, or undefined when none has that name.
 */
export function findSecretSafeEntry(entryName: string): ISecretSafeEntry | undefined {
  return readSecretSafeIndex().entries.find((entry) => entry.name === entryName);
}

/**
 * List the safe's entries without ciphertext or file locations.
 * @returns One summary per entry, sorted by name.
 */
export function listSecretSafeEntries(): ISecretSafeEntrySummary[] {
  return readSecretSafeIndex()
    .entries.map((entry) => ({
      name: entry.name,
      ref: `${SECRET_SAFE_REF_PREFIX}${entry.name}`,
      description: entry.description,
      kind: entry.kind,
      updatedAt: entry.updatedAt,
    }))
    .sort((left, right) => left.name.localeCompare(right.name));
}

/**
 * Add an entry, or replace the one with the same name keeping its creation time.
 * @param entryDraft - The entry without timestamps.
 * @returns Whether an existing entry was replaced.
 */
export function putSecretSafeEntry(entryDraft: SecretSafeEntryDraft): ISecretSafePutOutcome {
  const safeIndex = readSecretSafeIndex();
  const now = new Date().toISOString();
  const existingPosition = safeIndex.entries.findIndex((entry) => entry.name === entryDraft.name);
  const isReplaced = existingPosition >= 0;
  const storedEntry: ISecretSafeEntry = {
    ...entryDraft,
    createdAt: isReplaced ? safeIndex.entries[existingPosition].createdAt : now,
    updatedAt: now,
  };
  if (isReplaced) {
    safeIndex.entries[existingPosition] = storedEntry;
  } else {
    safeIndex.entries.push(storedEntry);
  }
  writeSecretSafeIndex(safeIndex);
  return { isReplaced: isReplaced };
}

/**
 * Remove one entry.
 * @param entryName - The entry's name.
 * @returns True when an entry was removed, false when none had that name.
 */
export function removeSecretSafeEntry(entryName: string): boolean {
  const safeIndex = readSecretSafeIndex();
  const remainingEntries = safeIndex.entries.filter((entry) => entry.name !== entryName);
  if (remainingEntries.length === safeIndex.entries.length) {
    return false;
  }
  writeSecretSafeIndex({ version: safeIndex.version, entries: remainingEntries });
  return true;
}

function writeSecretSafeIndex(safeIndex: ISecretSafeIndex): void {
  writeOwnerOnlyFileAtomically(
    getSecretSafeIndexPath(),
    JSON.stringify({ version: SECRET_SAFE_INDEX_VERSION, entries: safeIndex.entries }, null, 2),
  );
}
