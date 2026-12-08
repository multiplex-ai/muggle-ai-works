/**
 * Owner-only JSON persistence with its contents encrypted at rest.
 *
 * The on-disk file is `{ data: "<cipher envelope>" }`; the value handed in is
 * JSON-encoded, encrypted, and wrapped. Both Gmail stores build on this.
 */

import * as fs from "node:fs";
import * as path from "node:path";

import { getLogger } from "../logger.js";
import { decryptGmailPayload, encryptGmailPayload, GmailKeyUnavailableError } from "./gmail-cipher.js";
import { GMAIL_FILE_MODE } from "./gmail-constants.js";
import type { IGmailEncryptedFile } from "./gmail-types.js";

/**
 * Read and decrypt an encrypted JSON file.
 * @param filePath - Absolute path to the encrypted file.
 * @param dataDirOverride - Override data dir for testing.
 * @returns The decoded value, or undefined when the file is absent or unreadable.
 * @throws {GmailKeyUnavailableError} When the key that decrypts the file cannot be reached.
 */
export async function readEncryptedJsonFile<TValue>(
  filePath: string,
  dataDirOverride?: string,
): Promise<TValue | undefined> {
  try {
    if (!fs.existsSync(filePath)) {
      return undefined;
    }
    const envelope = JSON.parse(fs.readFileSync(filePath, "utf-8")) as Partial<IGmailEncryptedFile>;
    if (typeof envelope.data !== "string") {
      return undefined;
    }
    return JSON.parse(await decryptGmailPayload(envelope.data, dataDirOverride)) as TValue;
  } catch (error) {
    // An unreachable key is not a missing file: reporting it as one would hide the real fault from the user.
    if (error instanceof GmailKeyUnavailableError) {
      throw error;
    }
    getLogger().warn("Failed to read encrypted Gmail file", {
      path: filePath,
      error: error instanceof Error ? error.message : String(error),
    });
    return undefined;
  }
}

/**
 * Encrypt a value and write it as an owner-only JSON file, creating parent dirs.
 * @param filePath - Absolute path to write.
 * @param value - The value to encrypt and store.
 * @param dataDirOverride - Override data dir for testing.
 */
export async function writeEncryptedJsonFile(filePath: string, value: unknown, dataDirOverride?: string): Promise<void> {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const envelope: IGmailEncryptedFile = { data: await encryptGmailPayload(JSON.stringify(value), dataDirOverride) };
  fs.writeFileSync(filePath, `${JSON.stringify(envelope)}\n`, { encoding: "utf-8", mode: GMAIL_FILE_MODE });
  fs.chmodSync(filePath, GMAIL_FILE_MODE);
}

/**
 * Remove a file if present.
 * @param filePath - Absolute path to delete.
 */
export function deleteFileIfPresent(filePath: string): void {
  fs.rmSync(filePath, { force: true });
}
