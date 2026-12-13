import * as fs from "node:fs/promises";
import * as path from "node:path";

import { OWNER_ONLY_FILE_MODE } from "../secret-safe/secret-safe-constants.js";
import { openSealedSecretValue, sealSecretValue } from "../secret-safe/secret-safe-crypto.js";
import { createSecretSafeKeyStore, getOrCreateSecretSafeDataKey } from "../secret-safe/secret-safe-key-store.js";
import { findSecretSafeEntry, putSecretSafeEntry, readSecretSafeIndex } from "../secret-safe/secret-safe-store.js";
import { type ISecretSafeEntry, type ISecretSafeKeyStore, SecretSafeEntryKind } from "../secret-safe/secret-safe-types.js";
import { type ISecretEntryMetadata, SecretEntryKindEnum } from "../studio-user-handover-types.js";
import {
  SECRET_ENTRIES_FILE_SUFFIX,
  SECRET_ENTRY_FIELD_NAMES,
  SECRET_ENTRY_KIND_LABELS,
} from "./run-answer-constants.js";
import type { ISavedSecretEntriesFile, ISecretEntryWithValues } from "./run-answer-types.js";
import { buildSecretEntryHint, buildSecretEntryName } from "./secret-entry-naming.js";

const knownSecretEntryKinds = new Set<string>(Object.values(SecretEntryKindEnum));

function isSecretFieldsEntry(entry: ISecretSafeEntry): boolean {
  return (
    entry.kind === SecretSafeEntryKind.Fields &&
    entry.sealedFields !== undefined &&
    typeof entry.secretKind === "string" &&
    knownSecretEntryKinds.has(entry.secretKind)
  );
}

function toSecretEntryMetadata(entry: ISecretSafeEntry): ISecretEntryMetadata {
  return {
    name: entry.name,
    kind: entry.secretKind as SecretEntryKindEnum,
    site: entry.site ?? "",
    fieldNames: Object.keys(entry.sealedFields ?? {}),
    hint: entry.hint ?? "",
  };
}

/**
 * The local safe's accounts and payment cards, metadata only.
 *
 * @returns One metadata record per entry an input request saved.
 */
export function listSecretEntryMetadata(): ISecretEntryMetadata[] {
  return readSecretSafeIndex().entries.filter(isSecretFieldsEntry).map(toSecretEntryMetadata);
}

/**
 * Path of a run's sealed copy of the safe's accounts and cards.
 *
 * @returns `<tempDir>/<runId>_secret_entries.json`
 */
export function buildRunSecretEntriesFilePath(params: { tempDir: string; runId: string }): string {
  return path.join(params.tempDir, `${params.runId}${SECRET_ENTRIES_FILE_SUFFIX}`);
}

/**
 * Seal the safe's accounts and cards for one run, so Studio can type an entry's fields without reading the safe:
 * each value is re-sealed under the run's answer key with `<entryName>:<fieldName>` bound, and the file is readable by
 * this user only.
 *
 * @param params.tempDir - The MCP temp dir.
 * @param params.runId - The run being launched.
 * @param params.answerKey - The run's answer key.
 * @param params.keyStore - The safe's key store; replaced in tests.
 * @returns The entries' metadata, for the action script; empty when the safe holds none.
 */
export async function writeRunSecretEntriesFileAsync(params: {
  tempDir: string;
  runId: string;
  answerKey: Buffer;
  keyStore?: ISecretSafeKeyStore;
}): Promise<ISecretEntryMetadata[]> {
  const fieldsEntries = readSecretSafeIndex().entries.filter(isSecretFieldsEntry);
  if (fieldsEntries.length === 0) return [];
  const dataKey = await getOrCreateSecretSafeDataKey(params.keyStore ?? createSecretSafeKeyStore());
  const entriesFile: ISavedSecretEntriesFile = {
    entries: fieldsEntries.map((entry) => ({
      metadata: toSecretEntryMetadata(entry),
      sealedFields: Object.fromEntries(
        Object.entries(entry.sealedFields ?? {}).map(([fieldName, sealedValue]) => [
          fieldName,
          sealSecretValue(
            openSealedSecretValue(sealedValue, dataKey, `${entry.name}:${fieldName}`),
            params.answerKey,
            `${entry.name}:${fieldName}`,
          ),
        ]),
      ),
    })),
  };
  await fs.writeFile(buildRunSecretEntriesFilePath(params), JSON.stringify(entriesFile), { mode: OWNER_ONLY_FILE_MODE });
  return entriesFile.entries.map((savedEntry) => savedEntry.metadata);
}

/**
 * Save an account or card the person entered to the local safe, as one entry named for the kind and the site. Only
 * the kind's own fields with a value are kept.
 *
 * @param params.kind - Account or payment card.
 * @param params.site - The site it belongs to.
 * @param params.fieldValues - The values by field name.
 * @param params.keyStore - The safe's key store; replaced in tests.
 * @returns The new entry's metadata and the values it holds.
 */
export async function saveSecretEntryToSafeAsync(params: {
  kind: SecretEntryKindEnum;
  site: string;
  fieldValues: Record<string, string>;
  keyStore?: ISecretSafeKeyStore;
}): Promise<ISecretEntryWithValues> {
  const allowedFieldNames = new Set(SECRET_ENTRY_FIELD_NAMES[params.kind]);
  const fieldValues = Object.fromEntries(
    Object.entries(params.fieldValues).filter(
      ([fieldName, fieldValue]) => allowedFieldNames.has(fieldName) && fieldValue !== "",
    ),
  );
  const dataKey = await getOrCreateSecretSafeDataKey(params.keyStore ?? createSecretSafeKeyStore());
  const entryName = buildSecretEntryName({
    kind: params.kind,
    site: params.site,
    existingNames: new Set(readSecretSafeIndex().entries.map((entry) => entry.name)),
  });
  const hint = buildSecretEntryHint({ kind: params.kind, fieldValues: fieldValues });
  putSecretSafeEntry({
    name: entryName,
    description: `${SECRET_ENTRY_KIND_LABELS[params.kind]} for ${params.site} (${hint})`,
    kind: SecretSafeEntryKind.Fields,
    sealedFields: Object.fromEntries(
      Object.entries(fieldValues).map(([fieldName, fieldValue]) => [
        fieldName,
        sealSecretValue(fieldValue, dataKey, `${entryName}:${fieldName}`),
      ]),
    ),
    secretKind: params.kind,
    site: params.site,
    hint: hint,
  });
  return {
    secretEntry: { name: entryName, kind: params.kind, site: params.site, fieldNames: Object.keys(fieldValues), hint: hint },
    fieldValues: fieldValues,
  };
}

/**
 * Read a saved account or card out of the local safe, for answering a request with it.
 *
 * @param params.entryName - The entry's name.
 * @param params.keyStore - The safe's key store; replaced in tests.
 * @returns The entry's metadata and its values by field name.
 * @throws Error when the safe holds no such account or card, or its key cannot be read.
 */
export async function readSecretEntryFieldValuesAsync(params: {
  entryName: string;
  keyStore?: ISecretSafeKeyStore;
}): Promise<ISecretEntryWithValues> {
  const entry = findSecretSafeEntry(params.entryName);
  if (entry === undefined || !isSecretFieldsEntry(entry)) {
    throw new Error(`The local safe holds no account or card named ${params.entryName}.`);
  }
  const dataKey = await getOrCreateSecretSafeDataKey(params.keyStore ?? createSecretSafeKeyStore());
  return {
    secretEntry: toSecretEntryMetadata(entry),
    fieldValues: Object.fromEntries(
      Object.entries(entry.sealedFields ?? {}).map(([fieldName, sealedValue]) => [
        fieldName,
        openSealedSecretValue(sealedValue, dataKey, `${entry.name}:${fieldName}`),
      ]),
    ),
  };
}
