import { createHmac, randomBytes } from "node:crypto";

import { getLogger } from "../../../../shared/logger.js";
import {
  createSecretSafeKeyStore,
  getOrCreateSecretSafeDataKey,
  readSecretSafeDataKey,
} from "../secret-safe/secret-safe-key-store.js";
import type { ISecretSafeKeyStore } from "../secret-safe/secret-safe-types.js";
import { RUN_ANSWER_KEY_BYTE_LENGTH, RUN_ANSWER_KEY_DERIVATION_PREFIX } from "./run-answer-constants.js";

// Keys this process issued at launch; the only copy of a key drawn at random when the safe's key store is unavailable.
const issuedRunAnswerKeys = new Map<string, Buffer>();

function deriveRunAnswerKey(dataKey: Buffer, runId: string): Buffer {
  return createHmac("sha256", dataKey).update(`${RUN_ANSWER_KEY_DERIVATION_PREFIX}${runId}`).digest();
}

/**
 * Issue the key a run's answers are sealed under, at launch. It is derived from the local safe's data key, so any MCP
 * process on this machine can seal for the run without storing a key; when the key store is unavailable, a random
 * key that only this process holds.
 *
 * @param runId - The run being launched.
 * @param keyStore - The safe's key store; replaced in tests.
 * @returns The 32-byte key.
 */
export async function issueRunAnswerKeyAsync(
  runId: string,
  keyStore: ISecretSafeKeyStore = createSecretSafeKeyStore(),
): Promise<Buffer> {
  let answerKey: Buffer;
  try {
    answerKey = deriveRunAnswerKey(await getOrCreateSecretSafeDataKey(keyStore), runId);
  } catch (error) {
    getLogger().warn("Run answer key falls back to this process only: the local safe's key store is unavailable", {
      runId: runId,
      error: error instanceof Error ? error.message : String(error),
    });
    answerKey = randomBytes(RUN_ANSWER_KEY_BYTE_LENGTH);
  }
  issuedRunAnswerKeys.set(runId, answerKey);
  return answerKey;
}

/**
 * The key a run's answers are sealed under: the one this process issued, or the one derived from the safe's data key.
 *
 * @param runId - The run to answer.
 * @param keyStore - The safe's key store; replaced in tests.
 * @returns The key, or null when this process did not launch the run and the safe's key cannot be read.
 */
export async function resolveRunAnswerKeyAsync(
  runId: string,
  keyStore: ISecretSafeKeyStore = createSecretSafeKeyStore(),
): Promise<Buffer | null> {
  const issuedKey = issuedRunAnswerKeys.get(runId);
  if (issuedKey) return issuedKey;
  try {
    return deriveRunAnswerKey(await readSecretSafeDataKey(keyStore), runId);
  } catch {
    return null;
  }
}

/**
 * Forget the key this process issued for a run, once the run settles.
 *
 * @param runId - The settled run.
 */
export function forgetRunAnswerKey(runId: string): void {
  issuedRunAnswerKeys.delete(runId);
}
