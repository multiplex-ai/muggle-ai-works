import { readDotenvValue } from "./dotenv-file.js";
import { SECRET_SAFE_ENV_PREFIX, SECRET_SAFE_REF_PATTERN, SECRET_SAFE_REF_PREFIX } from "./secret-safe-constants.js";
import { openSealedSecretValue } from "./secret-safe-crypto.js";
import { SecretSafeRefError } from "./secret-safe-errors.js";
import { createSecretSafeKeyStore, readSecretSafeDataKey } from "./secret-safe-key-store.js";
import { findSecretSafeEntry } from "./secret-safe-store.js";
import { SecretSafeEntryKind, type ISafeRefEnvApplication, type ISecretSafeKeyStore } from "./secret-safe-types.js";

/**
 * Entry name a `safe:<name>` ref points at.
 * @param secretSafeRef - The ref.
 * @returns The entry name.
 * @throws SecretSafeRefError when the ref is malformed.
 */
export function parseSecretSafeRef(secretSafeRef: string): string {
  if (!SECRET_SAFE_REF_PATTERN.test(secretSafeRef)) {
    throw new SecretSafeRefError(`"${secretSafeRef}" is not a safe ref; expected ${SECRET_SAFE_REF_PREFIX}<name>.`);
  }
  return secretSafeRef.slice(SECRET_SAFE_REF_PREFIX.length);
}

/**
 * Runner environment variable a safe ref's field is set in: `MUGGLE_SAFE_` and the field name upper-cased.
 * @param fieldName - Field name the caller gave the ref.
 * @returns The variable name, e.g. `MUGGLE_SAFE_DEVTO_PASSWORD`.
 */
export function toSafeRefEnvName(fieldName: string): string {
  return `${SECRET_SAFE_ENV_PREFIX}${fieldName.toUpperCase().replace(/[^A-Z0-9_]/g, "_")}`;
}

/**
 * Resolve a `safe:<name>` ref to its value in memory. For the runner launch step only: no tool returns it.
 * @param secretSafeRef - The ref.
 * @param keyStore - Key-store adapter holding the data key.
 * @returns The value.
 * @throws SecretSafeRefError when the ref names no entry or its value cannot be read; the message names the ref only.
 */
export async function resolveSecretSafeRef(
  secretSafeRef: string,
  keyStore: ISecretSafeKeyStore = createSecretSafeKeyStore(),
): Promise<string> {
  const entryName = parseSecretSafeRef(secretSafeRef);
  const entry = findSecretSafeEntry(entryName);
  if (!entry) {
    throw new SecretSafeRefError(`${secretSafeRef} names no entry in the local safe.`);
  }

  if (entry.kind === SecretSafeEntryKind.File) {
    let fileValue: string | undefined;
    try {
      fileValue = readDotenvValue(entry.filePath ?? "", entry.fileKey ?? "");
    } catch {
      throw new SecretSafeRefError(`${secretSafeRef}: its file ${entry.filePath} can no longer be read.`);
    }
    if (fileValue === undefined) {
      throw new SecretSafeRefError(`${secretSafeRef}: ${entry.fileKey} is no longer set in ${entry.filePath}.`);
    }
    return fileValue;
  }

  if (!entry.sealedValue) {
    throw new SecretSafeRefError(`${secretSafeRef} holds no sealed value.`);
  }
  const dataKey = await readSecretSafeDataKey(keyStore);
  try {
    return openSealedSecretValue(entry.sealedValue, dataKey, entryName);
  } catch {
    throw new SecretSafeRefError(`${secretSafeRef} could not be opened with this machine's safe key.`);
  }
}

/**
 * Whether a safe ref names an account or payment card: a `Fields` entry, which reaches the run as a sealed saved entry
 * rather than as one variable.
 * @param secretSafeRef - The ref.
 * @returns True when the ref names a `Fields` entry.
 * @throws SecretSafeRefError when the ref is malformed.
 */
export function isSecretFieldsEntryRef(secretSafeRef: string): boolean {
  return findSecretSafeEntry(parseSecretSafeRef(secretSafeRef))?.kind === SecretSafeEntryKind.Fields;
}

/**
 * Resolve each safe ref and set it in a copy of `env` as `MUGGLE_SAFE_<FIELD>`. A ref naming an account or payment
 * card sets no variable: the launch seals the safe's accounts and cards for the run instead.
 * @param env - Environment the runner would otherwise start with.
 * @param safeRefs - Field name to `safe:<name>`.
 * @param keyStore - Key-store adapter holding the data key.
 * @returns The new environment and the variable names applied, for logging.
 * @throws SecretSafeRefError when any ref cannot be resolved.
 */
export async function applySafeRefsToEnv(
  env: NodeJS.ProcessEnv,
  safeRefs: Record<string, string> | undefined,
  keyStore?: ISecretSafeKeyStore,
): Promise<ISafeRefEnvApplication> {
  const resolvedEnv: NodeJS.ProcessEnv = { ...env };
  const appliedNames: string[] = [];
  for (const [fieldName, secretSafeRef] of Object.entries(safeRefs ?? {})) {
    if (isSecretFieldsEntryRef(secretSafeRef)) continue;
    const envName = toSafeRefEnvName(fieldName);
    resolvedEnv[envName] = await resolveSecretSafeRef(secretSafeRef, keyStore);
    appliedNames.push(envName);
  }
  return { env: resolvedEnv, appliedNames: appliedNames };
}
