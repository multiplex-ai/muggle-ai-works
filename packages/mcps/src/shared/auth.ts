/**
 * Authentication module for @muggleai/works.
 * Implements device code flow for user authentication.
 */

import axios, { AxiosError } from "axios";

import { getAuthService } from "../mcp/local/services/index.js";
import { getConfig } from "./config.js";
import {
  deleteApiKeyData,
  getApiKeyFilePath,
  saveApiKeyData,
} from "./api-key.js";
import {
  API_KEY_REJECTED_HTTP_STATUSES,
  API_KEY_VERIFY_PATH,
  API_KEY_VERIFY_TIMEOUT_MS,
} from "./credential-source-constants.js";
import { resolveApiKey } from "./credential-source.js";
import {
  ApiKeyVerdict,
  CredentialSource,
  type IApiKeyLoginResult,
  type IEffectiveAuthStatus,
} from "./credential-source-types.js";
import { getLogger } from "./logger.js";
import { AUTH_LOGIN_TOOL_NAME, AUTH_POLL_TOOL_NAME } from "./recovery-tool-name-constants.js";
import { openBrowserUrl } from "./open-browser.js";
import type {
  IAuth0Config,
  ICallerCredentials,
  IDeviceCodePollResponse,
  IDeviceCodeResponse,
  IStoredCredentials,
} from "./types.js";

const logger = getLogger();

/**
 * Start the device code authorization flow.
 * Returns a device code and verification URL for the user.
 *
 * @param config - Auth0 configuration.
 * @returns Device code response with URLs and codes.
 * @throws Error if the device code request fails.
 */
export async function startDeviceCodeFlow(config: IAuth0Config, options?: { forceNewSession?: boolean }): Promise<IDeviceCodeResponse> {
  const deviceCodeUrl = `https://${config.domain}/oauth/device/code`;

  try {
    logger.info("[Auth] Starting device code flow", {
      domain: config.domain,
      clientId: config.clientId,
    });

    const response = await axios.post(
      deviceCodeUrl,
      new URLSearchParams({
        client_id: config.clientId,
        scope: config.scope,
        audience: config.audience,
      }).toString(),
      {
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
      },
    );

    const deviceCodeBody = response.data;

    logger.info("[Auth] Device code flow started successfully", {
      userCode: deviceCodeBody.user_code,
      expiresIn: deviceCodeBody.expires_in,
    });

    let browserUrl = deviceCodeBody.verification_uri_complete;

    if (options?.forceNewSession) {
      const logoutUrl = new URL(`https://${config.domain}/v2/logout`);
      logoutUrl.searchParams.set("client_id", config.clientId);
      logoutUrl.searchParams.set("returnTo", deviceCodeBody.verification_uri_complete);
      browserUrl = logoutUrl.toString();
      logger.info("[Auth] Force new session: opening logout-redirect URL");
    }

    const browserOpenResult = await openBrowserUrl({
      url: browserUrl,
    });

    if (browserOpenResult.opened) {
      logger.info("[Auth] Browser opened for device code login");
    } else {
      logger.warn("[Auth] Failed to open browser", {
        error: browserOpenResult.error,
        verificationUriComplete: deviceCodeBody.verification_uri_complete,
      });
    }

    return {
      deviceCode: deviceCodeBody.device_code,
      userCode: deviceCodeBody.user_code,
      verificationUri: deviceCodeBody.verification_uri,
      verificationUriComplete: deviceCodeBody.verification_uri_complete,
      expiresIn: deviceCodeBody.expires_in,
      interval: deviceCodeBody.interval || 5,
      browserOpened: browserOpenResult.opened,
      browserOpenError: browserOpenResult.error,
    };
  } catch (error) {
    if (error instanceof AxiosError) {
      logger.error("[Auth] Failed to start device code flow", {
        status: error.response?.status,
        data: error.response?.data,
      });
      throw new Error(
        `Failed to start device code flow: ${error.response?.data?.error_description || error.message}`,
        { cause: error },
      );
    }
    throw error;
  }
}

/**
 * Poll for device code authorization completion.
 * Should be called at the interval specified in startDeviceCodeFlow response.
 *
 * @param config - Auth0 configuration.
 * @param deviceCode - The device code from startDeviceCodeFlow.
 * @returns Poll response with status and optionally access token.
 */
export async function pollDeviceCode(
  config: IAuth0Config,
  deviceCode: string,
): Promise<IDeviceCodePollResponse> {
  const tokenUrl = `https://${config.domain}/oauth/token`;

  try {
    const response = await axios.post(
      tokenUrl,
      new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:device_code",
        device_code: deviceCode,
        client_id: config.clientId,
      }).toString(),
      {
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
      },
    );

    logger.info("[Auth] Authorization successful");

    return {
      status: "authorized",
      accessToken: response.data.access_token,
      tokenType: response.data.token_type,
      expiresIn: response.data.expires_in,
    };
  } catch (error) {
    if (error instanceof AxiosError && error.response) {
      const pollErrorBody = error.response.data;
      const errorCode = pollErrorBody.error;

      if (errorCode === "authorization_pending") {
        return {
          status: "authorization_pending",
          error: errorCode,
          errorDescription: pollErrorBody.error_description || "User has not yet authorized",
        };
      }

      if (errorCode === "slow_down") {
        return {
          status: "slow_down",
          error: errorCode,
          errorDescription: pollErrorBody.error_description || "Too many requests, slow down",
        };
      }

      if (errorCode === "expired_token") {
        return {
          status: "expired_token",
          error: errorCode,
          errorDescription: pollErrorBody.error_description || "Device code expired, please restart flow",
        };
      }

      if (errorCode === "access_denied") {
        return {
          status: "access_denied",
          error: errorCode,
          errorDescription: pollErrorBody.error_description || "User denied access",
        };
      }

      logger.error("[Auth] Unexpected error during poll", {
        status: error.response.status,
        error: errorCode,
        description: pollErrorBody.error_description,
      });

      throw new Error(
        `Device code poll failed: ${pollErrorBody.error_description || pollErrorBody.error || "Unknown error"}`,
        { cause: error },
      );
    }
    throw error;
  }
}

/**
 * Create an API key using an access token.
 * Calls the prompt service API to create a new API key.
 *
 * @param accessToken - Auth0 access token.
 * @param keyName - Optional name for the API key.
 * @param expiry - Expiry option ('30d', '90d', '1y', 'never').
 * @returns Created API key details.
 */
export async function createApiKeyWithToken(
  accessToken: string,
  keyName: string | undefined,
  expiry: "30d" | "90d" | "1y" | "never" = "90d",
): Promise<{
  id: string;
  key: string;
  name: string | null;
  status: string;
  prefix: string;
  lastFour: string;
  createdAt: number;
  expiresAt: number | null;
}> {
  const config = getConfig();
  const apiKeyUrl = `${config.e2e.promptServiceBaseUrl}/v1/protected/api-keys`;

  try {
    logger.info("[Auth] Creating API key", {
      keyName: keyName,
      expiry: expiry,
    });

    const response = await axios.post(
      apiKeyUrl,
      {
        name: keyName || "MCP Auto-Generated",
        expiry: expiry,
      },
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
      },
    );

    logger.info("[Auth] API key created successfully", {
      keyId: response.data.id,
    });

    return response.data;
  } catch (error) {
    if (error instanceof AxiosError) {
      logger.error("[Auth] Failed to create API key", {
        status: error.response?.status,
        data: error.response?.data,
      });
      throw new Error(
        `Failed to create API key: ${error.response?.data?.message || error.message}`,
        { cause: error },
      );
    }
    throw error;
  }
}

/**
 * Complete the full device code login flow.
 * Starts the flow, waits for user authorization, and stores credentials.
 * API key creation is optional - only created when keyName is provided.
 *
 * @param keyName - Optional name for the API key. If provided, creates an API key.
 * @param keyExpiry - Expiry option for API key (only used if keyName is provided).
 * @param timeoutMs - Maximum time to wait for authorization.
 * @returns Result of the login flow.
 */
export async function performLogin(
  keyName?: string,
  keyExpiry: "30d" | "90d" | "1y" | "never" = "90d",
  timeoutMs: number = 120000,
): Promise<{
  success: boolean;
  deviceCodeResponse?: IDeviceCodeResponse;
  credentials?: IStoredCredentials;
  error?: string;
}> {
  const authService = getAuthService();

  try {
    // Start device code flow via AuthService
    const authDeviceCodeResponse = await authService.startDeviceCodeFlow();

    // Map to shared type (ensure browserOpened is defined)
    const deviceCodeResponse: IDeviceCodeResponse = {
      deviceCode: authDeviceCodeResponse.deviceCode,
      userCode: authDeviceCodeResponse.userCode,
      verificationUri: authDeviceCodeResponse.verificationUri,
      verificationUriComplete: authDeviceCodeResponse.verificationUriComplete,
      expiresIn: authDeviceCodeResponse.expiresIn,
      interval: authDeviceCodeResponse.interval,
      browserOpened: authDeviceCodeResponse.browserOpened ?? false,
      browserOpenError: authDeviceCodeResponse.browserOpenError,
    };

    // Poll for completion
    const pollResult = await authService.waitForDeviceCodeAuthorization({
      deviceCode: deviceCodeResponse.deviceCode,
      intervalSeconds: deviceCodeResponse.interval,
      timeoutMs: timeoutMs,
    });

    if (pollResult.status === "complete") {
      // AuthService already persisted the tokens; load them for the return value.
      const storedAuth = authService.loadStoredAuth();

      // Build credentials object for return value
      const credentials: IStoredCredentials = {
        accessToken: storedAuth?.accessToken ?? "",
        expiresAt: storedAuth?.expiresAt ?? "",
        email: storedAuth?.email,
        userId: storedAuth?.userId,
      };

      // Only create API key if explicitly requested (keyName provided)
      if (keyName && storedAuth?.accessToken) {
        logger.info("[Auth] Creating API key as explicitly requested", {
          keyName: keyName,
        });

        const apiKeyResult = await createApiKeyWithToken(
          storedAuth.accessToken,
          keyName,
          keyExpiry,
        );

        credentials.apiKey = apiKeyResult.key;
        credentials.apiKeyId = apiKeyResult.id;

        // Save API key to api-key.json for future use
        saveApiKeyData(credentials);
      }

      return {
        success: true,
        deviceCodeResponse: deviceCodeResponse,
        credentials: credentials,
      };
    }

    if (pollResult.status === "expired") {
      return {
        success: false,
        deviceCodeResponse: deviceCodeResponse,
        error: "Device code expired. Please try again.",
      };
    }

    if (pollResult.status === "error") {
      return {
        success: false,
        deviceCodeResponse: deviceCodeResponse,
        error: pollResult.error ?? pollResult.message,
      };
    }

    // Pending/timeout
    return {
      success: false,
      deviceCodeResponse: deviceCodeResponse,
      error: pollResult.message,
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Perform logout by clearing all credentials (auth tokens and API keys).
 */
export function performLogout(): void {
  // Clear AuthService auth (access token, refresh token)
  const authService = getAuthService();
  authService.logout();

  // Clear API key data
  deleteApiKeyData();

  logger.info("[Auth] Logged out successfully");
}

/**
 * Get caller credentials for API requests (sync version).
 * Checks `MUGGLE_API_KEY`, then `api-key.json`, then falls back to the access token.
 * Does NOT auto-refresh - use getCallerCredentialsAsync() for that.
 * @returns Caller credentials or empty object.
 */
export function getCallerCredentials(): ICallerCredentials {
  const resolvedApiKey = resolveApiKey();

  if (resolvedApiKey) {
    return { apiKey: resolvedApiKey.apiKey };
  }

  // Fall back to access token from AuthService
  const authService = getAuthService();
  const accessToken = authService.getAccessToken();

  if (accessToken) {
    return { bearerToken: accessToken };
  }

  return {};
}

/**
 * Get caller credentials for API requests (async version with auto-refresh).
 * This is the preferred method - automatically refreshes expired access tokens.
 * Priority: 1) `MUGGLE_API_KEY`, 2) `api-key.json`, 3) Access token (with auto-refresh)
 * @returns Caller credentials or empty object.
 */
export async function getCallerCredentialsAsync(): Promise<ICallerCredentials> {
  const resolvedApiKey = resolveApiKey();

  if (resolvedApiKey) {
    return { apiKey: resolvedApiKey.apiKey };
  }

  // Use AuthService for access token with auto-refresh
  const authService = getAuthService();
  const accessToken = await authService.getValidAccessToken();

  if (accessToken) {
    return { bearerToken: accessToken };
  }

  return {};
}

/**
 * Check an API key against a protected prompt-service route.
 * @param apiKey - The API key to check.
 * @returns Accepted, Rejected (401/403), or Unreachable for any other failure.
 */
export async function verifyApiKeyAsync(apiKey: string): Promise<ApiKeyVerdict> {
  const config = getConfig();
  const verifyUrl = `${config.e2e.promptServiceBaseUrl}${API_KEY_VERIFY_PATH}`;

  try {
    await axios.get(verifyUrl, {
      headers: { "x-api-key": apiKey },
      timeout: API_KEY_VERIFY_TIMEOUT_MS,
    });
    return ApiKeyVerdict.Accepted;
  } catch (error) {
    const httpStatus = error instanceof AxiosError ? error.response?.status : undefined;

    if (httpStatus !== undefined && API_KEY_REJECTED_HTTP_STATUSES.includes(httpStatus)) {
      logger.warn("[Auth] API key rejected by backend", { status: httpStatus });
      return ApiKeyVerdict.Rejected;
    }

    logger.warn("[Auth] Could not verify API key", {
      status: httpStatus,
      error: error instanceof Error ? error.message : String(error),
    });
    return ApiKeyVerdict.Unreachable;
  }
}

/**
 * Resolve authentication status across `MUGGLE_API_KEY`, `api-key.json` and the OAuth session.
 * An API key takes precedence, matching getCallerCredentials. An unreachable backend leaves an
 * API key authenticated but unverified, so a network failure never sends a headless agent into
 * a device-code login it cannot finish.
 * @returns Effective status with the credential source in effect.
 *
 * Output shape: `{ authenticated: true, credentialSource: "api-key-env", isVerified: true, isApiKeyRejected: false }`
 */
export async function resolveEffectiveAuthStatusAsync(): Promise<IEffectiveAuthStatus> {
  const oauthStatus = await getAuthService().getRenewedAuthStatus();
  const oauthIdentity = {
    email: oauthStatus.email,
    userId: oauthStatus.userId,
    expiresAt: oauthStatus.expiresAt,
    isExpired: oauthStatus.isExpired,
  };
  const resolvedApiKey = resolveApiKey();

  if (!resolvedApiKey) {
    return {
      authenticated: oauthStatus.authenticated,
      credentialSource: oauthStatus.authenticated ? CredentialSource.OAuthSession : CredentialSource.None,
      isVerified: oauthStatus.authenticated,
      isApiKeyRejected: false,
      ...oauthIdentity,
    };
  }

  const verdict = await verifyApiKeyAsync(resolvedApiKey.apiKey);

  return {
    authenticated: verdict !== ApiKeyVerdict.Rejected,
    credentialSource: resolvedApiKey.source,
    isVerified: verdict === ApiKeyVerdict.Accepted,
    isApiKeyRejected: verdict === ApiKeyVerdict.Rejected,
    ...oauthIdentity,
  };
}

/**
 * Sign in with an existing API key instead of the device-code flow: no browser, no Auth0 call.
 * The key is saved to `api-key.json` only when the backend accepts it.
 * @param apiKey - The API key to store.
 * @returns The backend's verdict, and the saved file's path when accepted.
 */
export async function performApiKeyLogin(apiKey: string): Promise<IApiKeyLoginResult> {
  const verdict = await verifyApiKeyAsync(apiKey);

  if (verdict !== ApiKeyVerdict.Accepted) {
    return { verdict: verdict };
  }

  saveApiKeyData({ accessToken: "", expiresAt: "", apiKey: apiKey });
  logger.info("[Auth] API key login saved");

  return { verdict: verdict, apiKeyFilePath: getApiKeyFilePath() };
}

/**
 * Check if authentication is required for the given tool.
 * Local-only tools don't require auth.
 * @param toolName - Name of the tool.
 * @returns True if tool requires authentication.
 */
export function toolRequiresAuth(toolName: string): boolean {
  // Local tools that don't require auth
  const noAuthTools = [
    // Auth tools (remote tools that don't require prior auth)
    "muggle-remote-auth-status",
    AUTH_LOGIN_TOOL_NAME,
    AUTH_POLL_TOOL_NAME,
    "muggle-remote-auth-logout",
    // Public catalog read
    "muggle-remote-pricing-get",
    // Local project tools (no cloud)
    "muggle-local-project-create",
    "muggle-local-project-list",
    "muggle-local-project-get",
    "muggle-local-project-update",
    "muggle-local-project-delete",
    "muggle-local-use-case-save",
    "muggle-local-use-case-list",
    "muggle-local-use-case-get",
    "muggle-local-use-case-update",
    "muggle-local-use-case-delete",
    "muggle-local-test-case-save",
    "muggle-local-test-case-list",
    "muggle-local-test-case-get",
    "muggle-local-test-case-update",
    "muggle-local-test-case-delete",
    "muggle-local-test-script-save",
    "muggle-local-test-script-list",
    "muggle-local-test-script-get",
    "muggle-local-test-script-delete",
    "muggle-local-execute-test-generation",
    "muggle-local-execute-replay",
    "muggle-local-execute-ios-run",
    "muggle-local-test-preflight",
    "muggle-local-cancel-execution",
    "muggle-local-check-status",
    "muggle-local-list-sessions",
    "muggle-local-cleanup-sessions",
    "muggle-local-get-page-state",
    "muggle-local-run-test",
    "muggle-local-explore-page",
    "muggle-local-execute-action",
    "muggle-local-get-screenshot",
    "muggle-local-run-result-list",
    "muggle-local-run-result-get",
    // Fully-local Gmail grant: no Muggle cloud auth
    "muggle-local-gmail-grant-access-token",
    "muggle-local-secret-create",
    "muggle-local-secret-list",
    "muggle-local-secret-get",
    "muggle-local-secret-update",
    "muggle-local-secret-delete",
    "muggle-local-workflow-file-create",
    "muggle-local-workflow-file-list",
    "muggle-local-workflow-file-list-available",
    "muggle-local-workflow-file-get",
    "muggle-local-workflow-file-update",
    "muggle-local-workflow-file-delete",
  ];

  return !noAuthTools.includes(toolName);
}
