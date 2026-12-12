import * as fs from "node:fs/promises";
import * as path from "node:path";

import { OWNER_ONLY_FILE_MODE } from "../secret-safe/secret-safe-constants.js";
import { openSealedSecretValue, sealSecretValue } from "../secret-safe/secret-safe-crypto.js";
import { createSecretSafeKeyStore, getOrCreateSecretSafeDataKey } from "../secret-safe/secret-safe-key-store.js";
import { putSecretSafeEntry, readSecretSafeIndex } from "../secret-safe/secret-safe-store.js";
import { type ISecretSafeEntry, type ISecretSafeKeyStore, SecretSafeEntryKind } from "../secret-safe/secret-safe-types.js";
import { type ISecretEntryMetadata, SecretEntryKindEnum } from "../studio-user-handover-types.js";
import {
  SECRET_ENTRIES_FILE_SUFFIX,
  SECRET_ENTRY_FIELD_NAMES,
  SECRET_SUBMISSION_FILE_SUFFIX,
} from "./run-answer-constants.js";
import type { ISavedSecretEntriesFile, ISecretSubmissionFile } from "./run-answer-types.js";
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

function readSubmittedFieldValues(params: {
  submission: ISecretSubmissionFile;
  answerKey: Buffer;
  kind: SecretEntryKindEnum;
}): Record<string, string> {
  let submittedValues: Record<string, unknown>;
  try {
    submittedValues = JSON.parse(
      openSealedSecretValue(params.submission.sealedFieldValues, params.answerKey, params.submission.handoverId),
    ) as Record<string, unknown>;
  } catch {
    // The parser's own message can quote the plaintext, so it never leaves here.
    throw new Error("The secret submission did not open with the run's answer key.");
  }
  const allowedFieldNames = new Set(SECRET_ENTRY_FIELD_NAMES[params.kind]);
  return Object.fromEntries(
    Object.entries(submittedValues).filter(
      (submittedField): submittedField is [string, string] =>
        allowedFieldNames.has(submittedField[0]) && typeof submittedField[1] === "string" && submittedField[1] !== "",
    ),
  );
}

/**
 * Save the values the person entered in a Studio secret panel to the local safe, as one entry named for the kind and
 * the site, and delete Studio's sealed submission.
 *
 * @param params.tempDir - The MCP temp dir.
 * @param params.runId - The run that asked.
 * @param params.handoverId - The wait the submission answers.
 * @param params.answerKey - The run's answer key, which opens the submission.
 * @param params.keyStore - The safe's key store; replaced in tests.
 * @returns The new entry's metadata.
 * @throws Error when the submission is missing, names another wait, does not open, or is not an account or card.
 */
export async function saveSubmittedSecretEntryAsync(params: {
  tempDir: string;
  runId: string;
  handoverId: string;
  answerKey: Buffer;
  keyStore?: ISecretSafeKeyStore;
}): Promise<ISecretEntryMetadata> {
  const submissionPath = path.join(params.tempDir, `${params.runId}${SECRET_SUBMISSION_FILE_SUFFIX}`);
  let submission: ISecretSubmissionFile;
  try {
    submission = JSON.parse(await fs.readFile(submissionPath, "utf-8")) as ISecretSubmissionFile;
  } finally {
    await fs.rm(submissionPath, { force: true });
  }
  if (submission.handoverId !== params.handoverId) throw new Error("The secret submission names another wait.");
  if (!knownSecretEntryKinds.has(submission.kind)) throw new Error(`Secret kind ${submission.kind} cannot be saved.`);
  const kind = submission.kind as SecretEntryKindEnum;
  const fieldValues = readSubmittedFieldValues({ submission: submission, answerKey: params.answerKey, kind: kind });
  const dataKey = await getOrCreateSecretSafeDataKey(params.keyStore ?? createSecretSafeKeyStore());
  const entryName = buildSecretEntryName({
    kind: kind,
    site: submission.site,
    existingNames: new Set(readSecretSafeIndex().entries.map((entry) => entry.name)),
  });
  const hint = buildSecretEntryHint({ kind: kind, fieldValues: fieldValues });
  putSecretSafeEntry({
    name: entryName,
    description: `${kind === SecretEntryKindEnum.Account ? "Account" : "Payment card"} for ${submission.site} (${hint})`,
    kind: SecretSafeEntryKind.Fields,
    sealedFields: Object.fromEntries(
      Object.entries(fieldValues).map(([fieldName, fieldValue]) => [
        fieldName,
        sealSecretValue(fieldValue, dataKey, `${entryName}:${fieldName}`),
      ]),
    ),
    secretKind: kind,
    site: submission.site,
    hint: hint,
  });
  return { name: entryName, kind: kind, site: submission.site, fieldNames: Object.keys(fieldValues), hint: hint };
}
