/**
 * Resolution of the account a local browser run belongs to.
 */

import axios, { AxiosError } from "axios";

import { getAuthService } from "../mcp/local/services/index.js";
import { getConfig } from "./config.js";
import {
  API_KEY_REJECTED_HTTP_STATUSES,
  API_KEY_REJECTED_LOCAL_RUN_MESSAGE,
  LOCAL_RUN_IDENTITY_PATH,
  LOCAL_RUN_IDENTITY_TIMEOUT_MS,
  LOCAL_RUN_IDENTITY_UNREACHABLE_MESSAGE,
  LOCAL_RUN_INCOMPLETE_SESSION_MESSAGE,
  LOCAL_RUN_NOT_AUTHENTICATED_MESSAGE,
} from "./credential-source-constants.js";
import { resolveApiKey } from "./credential-source.js";
import { CredentialSource, type ILocalRunIdentity, type IResolvedApiKey } from "./credential-source-types.js";
import { getLogger } from "./logger.js";

const logger = getLogger();

// One run looks its identity up more than once; a key's account never changes, so one request per key suffices.
const apiKeyIdentityCache: Map<string, ILocalRunIdentity> = new Map();

/**
 * Resolve the account a local run belongs to, from the same credential and in the same order as every
 * other Muggle call: `MUGGLE_API_KEY`, then `api-key.json`, then the OAuth session.
 * @returns The run's account id, email and the access token handed to the local browser.
 * @throws When no credential is available, the backend rejects the API key, the backend cannot be
 *   reached to name the key's account, or the OAuth session lacks the user's id or email.
 */
export async function resolveLocalRunIdentityAsync(): Promise<ILocalRunIdentity> {
  const resolvedApiKey = resolveApiKey();

  if (resolvedApiKey) {
    return resolveApiKeyIdentityAsync(resolvedApiKey);
  }

  return resolveOAuthSessionIdentityAsync();
}

async function resolveApiKeyIdentityAsync(resolvedApiKey: IResolvedApiKey): Promise<ILocalRunIdentity> {
  const cachedIdentity = apiKeyIdentityCache.get(resolvedApiKey.apiKey);

  if (cachedIdentity) {
    return { ...cachedIdentity, credentialSource: resolvedApiKey.source };
  }

  const promptServiceBaseUrl = getConfig().e2e.promptServiceBaseUrl;

  try {
    const response = await axios.get<{ profile?: { auth0UserId?: string; email?: string } }>(
      `${promptServiceBaseUrl}${LOCAL_RUN_IDENTITY_PATH}`,
      {
        headers: { "x-api-key": resolvedApiKey.apiKey },
        timeout: LOCAL_RUN_IDENTITY_TIMEOUT_MS,
      },
    );
    const userId = response.data.profile?.auth0UserId;
    const email = response.data.profile?.email;

    if (!userId || !email) {
      throw new Error(`${LOCAL_RUN_IDENTITY_UNREACHABLE_MESSAGE} ${promptServiceBaseUrl} (the account lookup returned no account).`);
    }

    const identity: ILocalRunIdentity = {
      userId: userId,
      email: email,
      accessToken: "",
      credentialSource: resolvedApiKey.source,
    };
    apiKeyIdentityCache.set(resolvedApiKey.apiKey, identity);
    return identity;
  } catch (error) {
    const httpStatus = error instanceof AxiosError ? error.response?.status : undefined;

    if (httpStatus !== undefined && API_KEY_REJECTED_HTTP_STATUSES.includes(httpStatus)) {
      logger.warn("[Auth] API key rejected for a local run", { status: httpStatus });
      throw new Error(API_KEY_REJECTED_LOCAL_RUN_MESSAGE, { cause: error });
    }

    if (!(error instanceof AxiosError)) {
      throw error;
    }

    logger.warn("[Auth] Could not look up the API key's account for a local run", {
      status: httpStatus,
      error: error.message,
    });
    throw new Error(`${LOCAL_RUN_IDENTITY_UNREACHABLE_MESSAGE} ${promptServiceBaseUrl}.`, { cause: error });
  }
}

async function resolveOAuthSessionIdentityAsync(): Promise<ILocalRunIdentity> {
  const authService = getAuthService();
  const authStatus = await authService.getRenewedAuthStatus();
  const storedAuth = authService.loadStoredAuth();

  if (!authStatus.authenticated || !storedAuth) {
    throw new Error(LOCAL_RUN_NOT_AUTHENTICATED_MESSAGE);
  }

  if (!storedAuth.email || !storedAuth.userId) {
    throw new Error(LOCAL_RUN_INCOMPLETE_SESSION_MESSAGE);
  }

  return {
    userId: storedAuth.userId,
    email: storedAuth.email,
    accessToken: storedAuth.accessToken,
    credentialSource: CredentialSource.OAuthSession,
  };
}
