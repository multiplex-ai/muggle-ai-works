/**
 * Storage for the user's own ("bring your own") Google OAuth client, encrypted at rest.
 */

import * as path from "node:path";

import { getDataDir } from "../data-dir.js";
import { GMAIL_CLIENT_CONFIG_FILE_NAME, GMAIL_DIR_NAME } from "./gmail-constants.js";
import { deleteFileIfPresent, readEncryptedJsonFile, writeEncryptedJsonFile } from "./gmail-encrypted-file.js";
import type { IGmailClientConfig } from "./gmail-types.js";

function clientConfigPath(dataDirOverride?: string): string {
  return path.join(dataDirOverride ?? getDataDir(), GMAIL_DIR_NAME, GMAIL_CLIENT_CONFIG_FILE_NAME);
}

/**
 * Read the stored BYO OAuth client.
 * @param dataDirOverride - Override data dir for testing.
 * @returns The client config, or undefined when none is stored.
 */
export async function readGmailClientConfig(dataDirOverride?: string): Promise<IGmailClientConfig | undefined> {
  const stored = await readEncryptedJsonFile<Partial<IGmailClientConfig>>(
    clientConfigPath(dataDirOverride),
    dataDirOverride,
  );
  if (!stored?.clientId || !stored?.clientSecret) {
    return undefined;
  }
  return { clientId: stored.clientId, clientSecret: stored.clientSecret };
}

/**
 * Store the BYO OAuth client, replacing any previous one.
 * @param clientConfig - The client id and secret.
 * @param dataDirOverride - Override data dir for testing.
 */
export function writeGmailClientConfig(clientConfig: IGmailClientConfig, dataDirOverride?: string): Promise<void> {
  return writeEncryptedJsonFile(clientConfigPath(dataDirOverride), clientConfig, dataDirOverride);
}

/**
 * Delete the stored BYO OAuth client, if any.
 * @param dataDirOverride - Override data dir for testing.
 */
export function deleteGmailClientConfig(dataDirOverride?: string): void {
  deleteFileIfPresent(clientConfigPath(dataDirOverride));
}
