/**
 * Selects the OS credential store that holds the Gmail data key: the one the local safe
 * already uses, so Muggle keeps a single machine key in a single place.
 */

import { SecretSafeUnavailableError } from "../../mcp/local/services/secret-safe/secret-safe-errors.js";
import { createSecretSafeKeyStore } from "../../mcp/local/services/secret-safe/secret-safe-key-store.js";
import type { ISecretSafeKeyStore } from "../../mcp/local/services/secret-safe/secret-safe-types.js";
import { GMAIL_OS_KEYSTORE_DISABLED_VALUE, GMAIL_OS_KEYSTORE_ENV_VAR } from "./gmail-constants.js";

let injectedKeyStore: ISecretSafeKeyStore | undefined;

/**
 * Replace the OS credential store the cipher reads its key from.
 * @param keyStore - The store to use; omit to restore the platform default.
 */
export function setGmailKeyStore(keyStore?: ISecretSafeKeyStore): void {
  injectedKeyStore = keyStore;
}

/**
 * Resolve the OS credential store for this machine.
 * @returns The store, or undefined when the user turned it off or this platform has none.
 */
export function resolveGmailKeyStore(): ISecretSafeKeyStore | undefined {
  if (injectedKeyStore) {
    return injectedKeyStore;
  }
  if (process.env[GMAIL_OS_KEYSTORE_ENV_VAR] === GMAIL_OS_KEYSTORE_DISABLED_VALUE) {
    return undefined;
  }
  try {
    return createSecretSafeKeyStore();
  } catch (error) {
    if (error instanceof SecretSafeUnavailableError) {
      return undefined;
    }
    throw error;
  }
}
