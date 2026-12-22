/**
 * Resolution of the API key that signs Muggle API calls.
 */

import { getApiKey } from "./api-key.js";
import {
  API_KEY_LOCAL_RUN_UNSUPPORTED_MESSAGE,
  LOCAL_RUN_NOT_AUTHENTICATED_MESSAGE,
  MUGGLE_API_KEY_ENV_VAR,
} from "./credential-source-constants.js";
import { CredentialSource, type IResolvedApiKey } from "./credential-source-types.js";

/**
 * Resolve the API key in effect: `MUGGLE_API_KEY` first, then the stored `api-key.json`.
 * A blank environment value is ignored.
 * @returns The key and its source, or null when neither holds one.
 */
export function resolveApiKey(): IResolvedApiKey | null {
  const environmentApiKey = process.env[MUGGLE_API_KEY_ENV_VAR]?.trim();

  if (environmentApiKey) {
    return { apiKey: environmentApiKey, source: CredentialSource.ApiKeyEnv };
  }

  const storedApiKey = getApiKey();

  if (storedApiKey) {
    return { apiKey: storedApiKey, source: CredentialSource.ApiKeyFile };
  }

  return null;
}

/**
 * Whether a credential source is an API key rather than an OAuth session.
 * @param source - The credential source to classify.
 * @returns True for `api-key-env` and `api-key-file`.
 */
export function isApiKeyCredentialSource(source: CredentialSource): boolean {
  return source === CredentialSource.ApiKeyEnv || source === CredentialSource.ApiKeyFile;
}

/**
 * Explain why a local run cannot start without an OAuth session.
 * @returns The API-key limit when a key resolves, else the sign-in instruction.
 */
export function resolveLocalRunAuthErrorMessage(): string {
  return resolveApiKey() ? API_KEY_LOCAL_RUN_UNSUPPORTED_MESSAGE : LOCAL_RUN_NOT_AUTHENTICATED_MESSAGE;
}
