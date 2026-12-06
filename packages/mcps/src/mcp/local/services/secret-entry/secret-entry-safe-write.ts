import * as fs from "node:fs";
import * as path from "node:path";

import { readDotenvValue } from "../secret-safe/dotenv-file.js";
import { SECRET_SAFE_REF_PREFIX } from "../secret-safe/secret-safe-constants.js";
import { sealSecretValue } from "../secret-safe/secret-safe-crypto.js";
import { putSecretSafeEntry } from "../secret-safe/secret-safe-store.js";
import { SecretSafeEntryKind, type SecretSafeEntryDraft } from "../secret-safe/secret-safe-types.js";
import { SECRET_ENTRY_EMPTY_VALUE_ERROR } from "./secret-entry-constants.js";
import {
  SecretEntryFieldOutcome,
  SecretEntryFieldSource,
  type ISecretEntryField,
  type ISecretEntryFieldResult,
  type ISecretEntrySubmittedField,
} from "./secret-entry-types.js";

/**
 * Store each submitted field in the local safe: seal a typed value, or verify a dotenv file and key and record where
 * they are without copying the value.
 * @param safeWriteParams.fields - The requested fields, for their descriptions and sources.
 * @param safeWriteParams.submittedFields - What the page submitted.
 * @param safeWriteParams.dataKey - The safe's data key; required when any typed field is submitted.
 * @returns One outcome per submitted field, in submit order.
 */
export function writeSecretEntryFieldsToSafe(safeWriteParams: {
  fields: ISecretEntryField[];
  submittedFields: ISecretEntrySubmittedField[];
  dataKey?: Buffer;
}): ISecretEntryFieldResult[] {
  return safeWriteParams.submittedFields.map((submittedField) => {
    const requestedField = safeWriteParams.fields.find((field) => field.name === submittedField.name);
    const description = requestedField?.description ?? submittedField.name;
    const entryDraftOrError =
      requestedField?.source === SecretEntryFieldSource.File
        ? buildFileEntryDraft(submittedField, description)
        : buildValueEntryDraft(submittedField, description, safeWriteParams.dataKey);
    if (typeof entryDraftOrError === "string") {
      return { name: submittedField.name, outcome: SecretEntryFieldOutcome.Failed, error: entryDraftOrError };
    }
    const putOutcome = putSecretSafeEntry(entryDraftOrError);
    return {
      name: submittedField.name,
      outcome: putOutcome.isReplaced ? SecretEntryFieldOutcome.Updated : SecretEntryFieldOutcome.Created,
      ref: `${SECRET_SAFE_REF_PREFIX}${submittedField.name}`,
    };
  });
}

function buildValueEntryDraft(
  submittedField: ISecretEntrySubmittedField,
  description: string,
  dataKey: Buffer | undefined,
): SecretSafeEntryDraft | string {
  if (!submittedField.value) {
    return SECRET_ENTRY_EMPTY_VALUE_ERROR;
  }
  if (!dataKey) {
    return "The local safe is unavailable.";
  }
  return {
    name: submittedField.name,
    description: description,
    kind: SecretSafeEntryKind.Value,
    sealedValue: sealSecretValue(submittedField.value, dataKey, submittedField.name),
  };
}

function buildFileEntryDraft(submittedField: ISecretEntrySubmittedField, description: string): SecretSafeEntryDraft | string {
  const fileKey = submittedField.fileKey?.trim() ?? "";
  if (!submittedField.filePath?.trim() || fileKey === "") {
    return "Enter a file path and a key.";
  }
  const filePath = path.resolve(submittedField.filePath.trim());
  try {
    fs.accessSync(filePath, fs.constants.R_OK);
    if (!fs.statSync(filePath).isFile()) {
      return `${filePath} is not a file.`;
    }
  } catch {
    return `${filePath} cannot be read.`;
  }
  if (readDotenvValue(filePath, fileKey) === undefined) {
    return `${fileKey} is not set in ${filePath}.`;
  }
  return {
    name: submittedField.name,
    description: description,
    kind: SecretSafeEntryKind.File,
    filePath: filePath,
    fileKey: fileKey,
  };
}
