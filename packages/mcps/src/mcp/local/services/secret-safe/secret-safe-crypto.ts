import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

import { SECRET_SAFE_CIPHER, SECRET_SAFE_NONCE_BYTE_LENGTH } from "./secret-safe-constants.js";
import type { ISealedSecretValue } from "./secret-safe-types.js";

/**
 * Seal one value with AES-256-GCM under a fresh nonce. The entry name is bound as associated data, so a
 * ciphertext copied onto another entry fails to open.
 * @param plaintext - The value to seal.
 * @param dataKey - The safe's 32-byte data key.
 * @param entryName - Name of the entry the value belongs to.
 * @returns Nonce, ciphertext and auth tag, each base64.
 */
export function sealSecretValue(plaintext: string, dataKey: Buffer, entryName: string): ISealedSecretValue {
  const nonce = randomBytes(SECRET_SAFE_NONCE_BYTE_LENGTH);
  const cipher = createCipheriv(SECRET_SAFE_CIPHER, dataKey, nonce);
  cipher.setAAD(Buffer.from(entryName, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return {
    nonce: nonce.toString("base64"),
    ciphertext: ciphertext.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
  };
}

/**
 * Open a value sealed by `sealSecretValue`.
 * @param sealedValue - Nonce, ciphertext and auth tag.
 * @param dataKey - The safe's data key.
 * @param entryName - Name of the entry the value was sealed for.
 * @returns The plaintext value.
 * @throws Error when the key, the entry name or the ciphertext does not match.
 */
export function openSealedSecretValue(sealedValue: ISealedSecretValue, dataKey: Buffer, entryName: string): string {
  const decipher = createDecipheriv(SECRET_SAFE_CIPHER, dataKey, Buffer.from(sealedValue.nonce, "base64"));
  decipher.setAAD(Buffer.from(entryName, "utf8"));
  decipher.setAuthTag(Buffer.from(sealedValue.authTag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(sealedValue.ciphertext, "base64")),
    decipher.final(),
  ]).toString("utf8");
}
