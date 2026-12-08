/**
 * At-rest encryption for the Works-local Gmail files.
 *
 * AES-256-GCM under a 32-byte key held in the OS credential store the local safe already
 * uses (macOS Keychain, libsecret, Windows DPAPI). Where none is reachable, such as a
 * headless Linux host or a container, the key lives in an owner-only file under
 * `~/.muggle-ai/gmail/` instead.
 */

import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

import { SecretSafeUnavailableError } from "../../mcp/local/services/secret-safe/secret-safe-errors.js";
import { getOrCreateSecretSafeDataKey } from "../../mcp/local/services/secret-safe/secret-safe-key-store.js";
import { getDataDir } from "../data-dir.js";
import { getLogger } from "../logger.js";
import {
  GMAIL_CIPHER_ALGORITHM,
  GMAIL_CIPHER_ENVELOPE_SEGMENT_COUNT,
  GMAIL_CIPHER_IV_BYTES,
  GMAIL_CLIENT_CONFIG_FILE_NAME,
  GMAIL_DIR_NAME,
  GMAIL_FILE_MODE,
  GMAIL_GRANT_STORE_FILE_NAME,
  GMAIL_LOCAL_KEY_BYTES,
  GMAIL_LOCAL_KEY_FILE_NAME,
} from "./gmail-constants.js";
import { resolveGmailKeyStore } from "./gmail-key-store.js";

/**
 * In-flight and settled key resolutions by Gmail directory. Holding the promise, not the key, keeps two
 * overlapping first uses from each minting a key.
 */
const keyResolutionsByGmailDir = new Map<string, Promise<Buffer>>();

/** Existing Gmail data is encrypted under a key that cannot be reached right now. */
export class GmailKeyUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GmailKeyUnavailableError";
  }
}

function resolveGmailDir(dataDirOverride?: string): string {
  return path.join(dataDirOverride ?? getDataDir(), GMAIL_DIR_NAME);
}

function localKeyPath(dataDirOverride?: string): string {
  return path.join(resolveGmailDir(dataDirOverride), GMAIL_LOCAL_KEY_FILE_NAME);
}

function hasEncryptedGmailFiles(dataDirOverride?: string): boolean {
  const gmailDir = resolveGmailDir(dataDirOverride);
  return [GMAIL_CLIENT_CONFIG_FILE_NAME, GMAIL_GRANT_STORE_FILE_NAME].some((fileName) =>
    fs.existsSync(path.join(gmailDir, fileName)),
  );
}

function readLocalKeyFile(dataDirOverride?: string): Buffer | undefined {
  const keyPath = localKeyPath(dataDirOverride);
  if (!fs.existsSync(keyPath)) {
    return undefined;
  }
  const key = Buffer.from(fs.readFileSync(keyPath, "utf-8").trim(), "base64");
  if (key.length !== GMAIL_LOCAL_KEY_BYTES) {
    throw new Error(`Gmail local key at ${keyPath} is corrupt; delete it and reconnect to regenerate.`);
  }
  return key;
}

function createLocalKeyFile(dataDirOverride?: string): Buffer {
  const key = crypto.randomBytes(GMAIL_LOCAL_KEY_BYTES);
  const keyPath = localKeyPath(dataDirOverride);
  fs.mkdirSync(resolveGmailDir(dataDirOverride), { recursive: true });
  fs.writeFileSync(keyPath, key.toString("base64"), { encoding: "utf-8", mode: GMAIL_FILE_MODE });
  fs.chmodSync(keyPath, GMAIL_FILE_MODE);
  return key;
}

async function resolveGmailKey(dataDirOverride?: string): Promise<Buffer> {
  // A key file that exists is what the data was encrypted under, so it outranks the credential store.
  const existingKeyFileKey = readLocalKeyFile(dataDirOverride);
  if (existingKeyFileKey) {
    return existingKeyFileKey;
  }

  let credentialStoreFailure: string | undefined;
  const keyStore = resolveGmailKeyStore();
  if (keyStore) {
    try {
      return await getOrCreateSecretSafeDataKey(keyStore);
    } catch (error) {
      if (!(error instanceof SecretSafeUnavailableError)) {
        throw error;
      }
      credentialStoreFailure = error.message;
    }
  }

  // A fresh key here would orphan grants encrypted under the key this machine cannot reach right now.
  if (hasEncryptedGmailFiles(dataDirOverride)) {
    throw new GmailKeyUnavailableError(
      `Your Gmail connection is encrypted with a key in the OS credential store, which is unavailable ` +
        `(${credentialStoreFailure ?? "turned off or unsupported on this machine"}). ` +
        `Unlock the credential store and retry, or delete ${resolveGmailDir(dataDirOverride)} and run ` +
        "`muggle gmail connect` again.",
    );
  }

  if (credentialStoreFailure) {
    getLogger().warn("OS credential store unavailable; keeping the Gmail key in an owner-only file", {
      reason: credentialStoreFailure,
    });
  }
  return createLocalKeyFile(dataDirOverride);
}

/**
 * Resolve the key that encrypts the Gmail files, creating one on first use.
 * @param dataDirOverride - Override data dir for testing.
 * @returns The 32-byte key.
 * @throws {GmailKeyUnavailableError} When existing Gmail data needs a key the credential store cannot return.
 * @throws When an existing key file is not a 32-byte key.
 */
export function getOrCreateGmailLocalKey(dataDirOverride?: string): Promise<Buffer> {
  const gmailDir = resolveGmailDir(dataDirOverride);
  const existingResolution = keyResolutionsByGmailDir.get(gmailDir);
  if (existingResolution) {
    return existingResolution;
  }
  const keyResolution = resolveGmailKey(dataDirOverride).catch((error: unknown) => {
    keyResolutionsByGmailDir.delete(gmailDir);
    throw error;
  });
  keyResolutionsByGmailDir.set(gmailDir, keyResolution);
  return keyResolution;
}

/** Forget every resolved key, so the next use asks the credential store again. */
export function clearGmailLocalKeyCache(): void {
  keyResolutionsByGmailDir.clear();
}

/**
 * Encrypt a plaintext secret under the Gmail data key.
 * @param plaintext - The value to protect.
 * @param dataDirOverride - Override data dir for testing.
 * @returns A `nonce.tag.ciphertext` envelope, each part base64.
 */
export async function encryptGmailPayload(plaintext: string, dataDirOverride?: string): Promise<string> {
  const key = await getOrCreateGmailLocalKey(dataDirOverride);
  const iv = crypto.randomBytes(GMAIL_CIPHER_IV_BYTES);
  const cipher = crypto.createCipheriv(GMAIL_CIPHER_ALGORITHM, key, iv);
  const cipherText = Buffer.concat([cipher.update(plaintext, "utf-8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return [iv.toString("base64"), authTag.toString("base64"), cipherText.toString("base64")].join(".");
}

/**
 * Decrypt an envelope produced by {@link encryptGmailPayload}.
 * @param envelope - The `nonce.tag.ciphertext` string.
 * @param dataDirOverride - Override data dir for testing.
 * @returns The original plaintext.
 * @throws When the envelope is malformed or fails authentication.
 * @throws {GmailKeyUnavailableError} When the key cannot be reached.
 */
export async function decryptGmailPayload(envelope: string, dataDirOverride?: string): Promise<string> {
  const segments = envelope.split(".");
  if (segments.length !== GMAIL_CIPHER_ENVELOPE_SEGMENT_COUNT) {
    throw new Error("Gmail cipher envelope is malformed.");
  }
  const [ivB64, authTagB64, cipherTextB64] = segments;
  const key = await getOrCreateGmailLocalKey(dataDirOverride);
  const decipher = crypto.createDecipheriv(GMAIL_CIPHER_ALGORITHM, key, Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(authTagB64, "base64"));
  const plaintext = Buffer.concat([decipher.update(Buffer.from(cipherTextB64, "base64")), decipher.final()]);
  return plaintext.toString("utf-8");
}
