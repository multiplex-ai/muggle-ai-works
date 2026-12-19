/**
 * Auth service for Auth0 authentication in local E2E acceptance execution.
 * Supports Device Code flow for user authentication.
 */

import * as fs from "fs";
import * as path from "path";

import { getActiveRuntimeTarget, getConfig } from "../../../shared/config.js";
import { getLogger } from "../../../shared/logger.js";
import { openBrowserUrl } from "../../../shared/open-browser.js";
import type {
  IAuthStatus,
  IDeviceCodePollResult,
  IDeviceCodeResponse,
  IStoredAuth,
  ITokenResponse,
} from "../types/index.js";
import { DeviceCodePollStatus } from "../types/index.js";
import {
  DEVICE_CODE_DENIED_MESSAGE,
  DEVICE_CODE_EXPIRED_MESSAGE,
  LOGIN_WAIT_TIMEOUT_MESSAGE,
} from "./auth-service-constants.js";
import { isStoredAuthForRuntimeTarget, extractJwtIssuer } from "./stored-auth-target.js";

/** Default timeout for waiting on browser login completion. */
const DEFAULT_LOGIN_WAIT_TIMEOUT_MS = 120000;

/**
 * Service for handling Auth0 authentication.
 */
export class AuthService {
  /** Path to the OAuth session file. */
  private readonly oauthSessionFilePath: string;

  /** Path to the pending device code file. */
  private readonly pendingDeviceCodePath: string;

  /**
   * Create a new AuthService.
   */
  constructor() {
    const config = getConfig();
    this.oauthSessionFilePath = config.localQa.oauthSessionFilePath;
    this.pendingDeviceCodePath = path.join(
      path.dirname(config.localQa.oauthSessionFilePath),
      "pending-device-code.json",
    );
  }

  /**
   * Get current authentication status.
   */
  getAuthStatus(): IAuthStatus {
    const logger = getLogger();
    const storedAuth = this.loadStoredAuth();

    if (!storedAuth) {
      logger.debug("No stored auth found");
      return { authenticated: false };
    }

    const now = new Date();
    const expiresAt = new Date(storedAuth.expiresAt);
    const isExpired = now >= expiresAt;

    logger.debug("Auth status checked", {
      email: storedAuth.email,
      isExpired: isExpired,
      expiresAt: storedAuth.expiresAt,
    });

    return {
      authenticated: !isExpired,
      email: storedAuth.email,
      userId: storedAuth.userId,
      expiresAt: storedAuth.expiresAt,
      isExpired: isExpired,
    };
  }

  /**
   * Get authentication status after renewing a lapsed access token from the stored refresh token.
   * Prefer this over getAuthStatus() wherever the answer decides whether the user must log in again.
   * @returns Status reflecting the renewed token, or the lapsed one when renewal fails.
   */
  async getRenewedAuthStatus(): Promise<IAuthStatus> {
    await this.getValidAccessToken();
    return this.getAuthStatus();
  }

  /**
   * Start the device code flow.
   * @param options.forceNewSession - Clear existing Auth0 browser session before login to allow account switching.
   */
  async startDeviceCodeFlow(options?: { forceNewSession?: boolean }): Promise<IDeviceCodeResponse> {
    const logger = getLogger();
    const config = getConfig();
    const { domain, clientId, audience, scopes } = config.localQa.auth0;

    logger.info("Starting device code flow");

    const url = `https://${domain}/oauth/device/code`;
    const body = new URLSearchParams({
      client_id: clientId,
      scope: scopes.join(" "),
      audience: audience,
    });

    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
    });

    if (!response.ok) {
      const errorText = await response.text();
      logger.error("Device code request failed", {
        status: response.status,
        error: errorText,
      });
      throw new Error(`Failed to start device code flow: ${response.status} ${errorText}`);
    }

    const deviceCodeResponse = (await response.json()) as {
      device_code: string;
      user_code: string;
      verification_uri: string;
      verification_uri_complete: string;
      expires_in: number;
      interval: number;
    };

    logger.info("Device code flow started", {
      userCode: deviceCodeResponse.user_code,
      verificationUri: deviceCodeResponse.verification_uri,
      expiresIn: deviceCodeResponse.expires_in,
    });

    this.storePendingDeviceCode({
      deviceCode: deviceCodeResponse.device_code,
      userCode: deviceCodeResponse.user_code,
      expiresAt: new Date(Date.now() + deviceCodeResponse.expires_in * 1000).toISOString(),
    });

    let browserUrl = deviceCodeResponse.verification_uri_complete;

    if (options?.forceNewSession) {
      // A stale local token would otherwise mask the account switch; pollDeviceCode()
      // rewrites it with the new identity once authorization completes.
      this.logout();

      // The device flow has no prompt=select_account, so unless the Auth0 browser
      // session is cleared first the verification page silently reuses the live SSO
      // session. returnTo MUST be in the app's Auth0 Allowed Logout URLs — otherwise
      // Auth0 renders a generic error page and the session is left intact, so the
      // caller must finish login in a fresh/incognito browser instead.
      const logoutUrl = new URL(`https://${domain}/v2/logout`);
      logoutUrl.searchParams.set("client_id", clientId);
      logoutUrl.searchParams.set("returnTo", deviceCodeResponse.verification_uri_complete);
      browserUrl = logoutUrl.toString();
      logger.info("Force new session: cleared local token, opening logout-redirect URL", {
        logoutUrl: browserUrl,
      });
    }

    const browserOpenResult = await openBrowserUrl({
      url: browserUrl,
    });

    if (browserOpenResult.opened) {
      logger.info("Browser opened for device code login");
    } else {
      logger.warn("Failed to open browser for device code login", {
        error: browserOpenResult.error,
        url: browserUrl,
      });
    }

    return {
      deviceCode: deviceCodeResponse.device_code,
      userCode: deviceCodeResponse.user_code,
      verificationUri: deviceCodeResponse.verification_uri,
      verificationUriComplete: deviceCodeResponse.verification_uri_complete,
      expiresIn: deviceCodeResponse.expires_in,
      interval: deviceCodeResponse.interval,
      browserOpened: browserOpenResult.opened,
      browserOpenError: browserOpenResult.error,
    };
  }

  /**
   * Store a pending device code for later retrieval.
   */
  private storePendingDeviceCode(params: {
    deviceCode: string;
    userCode: string;
    expiresAt: string;
  }): void {
    const logger = getLogger();

    const dir = path.dirname(this.pendingDeviceCodePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    fs.writeFileSync(this.pendingDeviceCodePath, JSON.stringify(params, null, 2), {
      encoding: "utf-8",
      mode: 0o600,
    });

    logger.debug("Pending device code stored", { userCode: params.userCode });
  }

  /**
   * Get the pending device code if one exists and is not expired.
   */
  getPendingDeviceCode(): string | null {
    const logger = getLogger();

    if (!fs.existsSync(this.pendingDeviceCodePath)) {
      logger.debug("No pending device code found");
      return null;
    }

    try {
      const content = fs.readFileSync(this.pendingDeviceCodePath, "utf-8");
      const pendingDeviceCodeData = JSON.parse(content) as {
        deviceCode: string;
        userCode: string;
        expiresAt: string;
      };

      const now = new Date();
      const expiresAt = new Date(pendingDeviceCodeData.expiresAt);

      if (now >= expiresAt) {
        logger.debug("Pending device code expired");
        this.clearPendingDeviceCode();
        return null;
      }

      return pendingDeviceCodeData.deviceCode;
    } catch (error) {
      logger.warn("Failed to read pending device code", {
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  }

  /**
   * Clear the pending device code file.
   */
  private clearPendingDeviceCode(): void {
    const logger = getLogger();

    if (fs.existsSync(this.pendingDeviceCodePath)) {
      try {
        fs.unlinkSync(this.pendingDeviceCodePath);
        logger.debug("Pending device code cleared");
      } catch (error) {
        logger.warn("Failed to clear pending device code", {
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  /**
   * Poll for device code authorization completion.
   */
  async pollDeviceCode(deviceCode: string): Promise<IDeviceCodePollResult> {
    const logger = getLogger();
    const config = getConfig();
    const { domain, clientId } = config.localQa.auth0;

    logger.debug("Polling for device code authorization");

    const url = `https://${domain}/oauth/token`;
    const body = new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:device_code",
      client_id: clientId,
      device_code: deviceCode,
    });

    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: body.toString(),
      });

      if (response.ok) {
        const tokenData = (await response.json()) as {
          access_token: string;
          refresh_token?: string;
          token_type: string;
          expires_in: number;
        };

        const tokenResponse: ITokenResponse = {
          accessToken: tokenData.access_token,
          refreshToken: tokenData.refresh_token,
          tokenType: tokenData.token_type,
          expiresIn: tokenData.expires_in,
        };

        const userInfo = await this.getUserInfo(tokenResponse.accessToken);

        await this.storeAuth({
          tokenResponse: tokenResponse,
          email: userInfo.email,
          userId: userInfo.sub,
        });

        this.clearPendingDeviceCode();

        logger.info("Device code authorization complete", { email: userInfo.email });

        return {
          status: DeviceCodePollStatus.Complete,
          message: "Authentication successful!",
          email: userInfo.email,
        };
      }

      const errorData = (await response.json()) as { error: string; error_description?: string };

      if (errorData.error === "authorization_pending") {
        logger.debug("Authorization pending");
        return {
          status: DeviceCodePollStatus.Pending,
          message: "Waiting for user to complete authorization...",
        };
      }

      if (errorData.error === "slow_down") {
        logger.debug("Polling too fast");
        return {
          status: DeviceCodePollStatus.Pending,
          message: "Polling too fast, slowing down...",
        };
      }

      // Both codes are final: the pending code can never complete, so a later poll must start a new sign-in.
      if (errorData.error === "expired_token") {
        logger.warn("Device code expired");
        this.clearPendingDeviceCode();
        return {
          status: DeviceCodePollStatus.Expired,
          message: DEVICE_CODE_EXPIRED_MESSAGE,
        };
      }

      if (errorData.error === "access_denied") {
        logger.warn("Access denied");
        this.clearPendingDeviceCode();
        return {
          status: DeviceCodePollStatus.Denied,
          message: DEVICE_CODE_DENIED_MESSAGE,
          error: errorData.error_description ?? errorData.error,
        };
      }

      logger.error("Unexpected error during polling", { error: errorData });
      return {
        status: DeviceCodePollStatus.Error,
        message: errorData.error_description ?? errorData.error,
        error: errorData.error,
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error("Poll request failed", { error: errorMessage });
      return {
        status: DeviceCodePollStatus.Error,
        message: `Poll request failed: ${errorMessage}`,
        error: errorMessage,
      };
    }
  }

  /**
   * Poll for device code authorization until completion or timeout.
   */
  async waitForDeviceCodeAuthorization(params: {
    deviceCode: string;
    intervalSeconds: number;
    timeoutMs?: number;
  }): Promise<IDeviceCodePollResult> {
    const logger = getLogger();
    const timeoutMs = params.timeoutMs ?? DEFAULT_LOGIN_WAIT_TIMEOUT_MS;
    const pollIntervalMs = Math.max(params.intervalSeconds, 1) * 1000;
    const startedAt = Date.now();

    logger.info("Waiting for device code authorization", {
      timeoutMs: timeoutMs,
      pollIntervalMs: pollIntervalMs,
    });

    while (Date.now() - startedAt < timeoutMs) {
      const pollResult = await this.pollDeviceCode(params.deviceCode);

      if (pollResult.status !== DeviceCodePollStatus.Pending) {
        return pollResult;
      }

      const remainingMs = timeoutMs - (Date.now() - startedAt);
      if (remainingMs <= 0) {
        break;
      }

      await sleep({ durationMs: Math.min(pollIntervalMs, remainingMs) });
    }

    return {
      status: DeviceCodePollStatus.Pending,
      message: LOGIN_WAIT_TIMEOUT_MESSAGE,
    };
  }

  /**
   * Get user info from Auth0.
   */
  private async getUserInfo(accessToken: string): Promise<{ email?: string; sub?: string }> {
    const logger = getLogger();
    const config = getConfig();
    const { domain } = config.localQa.auth0;

    const url = `https://${domain}/userinfo`;

    try {
      const response = await fetch(url, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      });

      if (!response.ok) {
        logger.warn("Failed to get user info", { status: response.status });
        return {};
      }

      const userInfoData = (await response.json()) as { email?: string; sub?: string };
      return userInfoData;
    } catch (error) {
      logger.warn("User info request failed", {
        error: error instanceof Error ? error.message : String(error),
      });
      return {};
    }
  }

  /**
   * Store authentication tokens.
   */
  private async storeAuth(params: {
    tokenResponse: ITokenResponse;
    email?: string;
    userId?: string;
  }): Promise<void> {
    const { tokenResponse, email, userId } = params;
    const logger = getLogger();

    const expiresAt = new Date(Date.now() + tokenResponse.expiresIn * 1000).toISOString();

    const storedAuth: IStoredAuth = {
      accessToken: tokenResponse.accessToken,
      refreshToken: tokenResponse.refreshToken,
      expiresAt: expiresAt,
      email: email,
      userId: userId,
      runtimeTarget: getActiveRuntimeTarget(),
    };

    const dir = path.dirname(this.oauthSessionFilePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    fs.writeFileSync(this.oauthSessionFilePath, JSON.stringify(storedAuth, null, 2), {
      encoding: "utf-8",
      mode: 0o600,
    });

    logger.info("Auth stored successfully", { email: email, expiresAt: expiresAt });
  }

  /**
   * Load stored authentication for the active runtime target.
   * @returns Stored auth, or null when it is absent, unreadable, or was issued for another target.
   */
  loadStoredAuth(): IStoredAuth | null {
    const logger = getLogger();

    if (!fs.existsSync(this.oauthSessionFilePath)) {
      return null;
    }

    try {
      const content = fs.readFileSync(this.oauthSessionFilePath, "utf-8");
      const storedAuth = JSON.parse(content) as IStoredAuth;
      const activeRuntimeTarget = getActiveRuntimeTarget();
      const config = getConfig();
      const expectedAuth0Domain = config.localQa.auth0.domain;
      const tokenIssuer = extractJwtIssuer(storedAuth.accessToken);

      if (
        !isStoredAuthForRuntimeTarget({
          storedRuntimeTarget: storedAuth.runtimeTarget,
          activeRuntimeTarget: activeRuntimeTarget,
          tokenIssuer: tokenIssuer,
          expectedAuth0Domain: expectedAuth0Domain,
        })
      ) {
        logger.warn("Ignoring stored auth issued for a different runtime target", {
          storedRuntimeTarget: storedAuth.runtimeTarget ?? "unrecorded",
          activeRuntimeTarget: activeRuntimeTarget,
          tokenIssuer: tokenIssuer ?? "undecodable",
          expectedAuth0Domain: expectedAuth0Domain,
        });
        return null;
      }

      return storedAuth;
    } catch (error) {
      logger.error("Failed to load stored auth", {
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  }

  /**
   * Get the current access token (if valid).
   * Does not auto-refresh - use getValidAccessToken() for that.
   */
  getAccessToken(): string | null {
    const storedAuth = this.loadStoredAuth();

    if (!storedAuth) {
      return null;
    }

    const now = new Date();
    const expiresAt = new Date(storedAuth.expiresAt);

    if (now >= expiresAt) {
      return null;
    }

    return storedAuth.accessToken;
  }

  /**
   * Check if the access token is expired or about to expire.
   * Uses a 5-minute buffer for safety.
   */
  isAccessTokenExpired(): boolean {
    const storedAuth = this.loadStoredAuth();

    if (!storedAuth) {
      return true;
    }

    const now = new Date();
    const expiresAt = new Date(storedAuth.expiresAt);
    const bufferMs = 5 * 60 * 1000;

    return now.getTime() >= expiresAt.getTime() - bufferMs;
  }

  /**
   * Refresh the access token using the stored refresh token.
   * @returns New access token or null if refresh failed.
   */
  async refreshAccessToken(): Promise<string | null> {
    const logger = getLogger();
    const storedAuth = this.loadStoredAuth();

    if (!storedAuth?.refreshToken) {
      logger.debug("No refresh token available");
      return null;
    }

    const config = getConfig();
    const { domain, clientId } = config.localQa.auth0;

    logger.info("Refreshing access token");

    const url = `https://${domain}/oauth/token`;
    const body = new URLSearchParams({
      grant_type: "refresh_token",
      client_id: clientId,
      refresh_token: storedAuth.refreshToken,
    });

    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: body.toString(),
      });

      if (!response.ok) {
        const errorText = await response.text();
        logger.error("Token refresh failed", {
          status: response.status,
          error: errorText,
        });
        return null;
      }

      const tokenData = (await response.json()) as {
        access_token: string;
        refresh_token?: string;
        token_type: string;
        expires_in: number;
      };

      const newExpiresAt = new Date(Date.now() + tokenData.expires_in * 1000).toISOString();

      const updatedAuth: IStoredAuth = {
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token ?? storedAuth.refreshToken,
        expiresAt: newExpiresAt,
        email: storedAuth.email,
        userId: storedAuth.userId,
        runtimeTarget: storedAuth.runtimeTarget ?? getActiveRuntimeTarget(),
      };

      const dir = path.dirname(this.oauthSessionFilePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }

      fs.writeFileSync(this.oauthSessionFilePath, JSON.stringify(updatedAuth, null, 2), {
        encoding: "utf-8",
        mode: 0o600,
      });

      logger.info("Access token refreshed", { expiresAt: newExpiresAt });

      return tokenData.access_token;
    } catch (error) {
      logger.error("Token refresh request failed", {
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  }

  /**
   * Get a valid access token, refreshing if necessary.
   * This is the preferred method for getting an access token for API calls.
   * @returns Valid access token or null if not authenticated or refresh failed.
   */
  async getValidAccessToken(): Promise<string | null> {
    const logger = getLogger();
    const storedAuth = this.loadStoredAuth();

    if (!storedAuth) {
      logger.debug("No stored auth, cannot get valid token");
      return null;
    }

    // Check if token is strictly expired (past expiresAt)
    const now = new Date();
    const expiresAt = new Date(storedAuth.expiresAt);
    const isStrictlyExpired = now >= expiresAt;

    // In the buffer zone we still attempt a proactive refresh, but a failure there
    // is non-fatal — the unexpired token is returned as-is.
    if (!isStrictlyExpired && !this.isAccessTokenExpired()) {
      return storedAuth.accessToken;
    }

    // Token is in buffer zone or expired - try to refresh
    if (!isStrictlyExpired) {
      logger.debug("Access token in buffer zone, attempting proactive refresh");
    } else {
      logger.info("Access token expired, attempting refresh");
    }

    const refreshedToken = await this.refreshAccessToken();

    if (refreshedToken) {
      return refreshedToken;
    }

    // If refresh failed but token isn't strictly expired, still use it
    if (!isStrictlyExpired) {
      logger.warn("Token refresh failed, but token not yet expired - using existing token");
      return storedAuth.accessToken;
    }

    logger.warn("Token refresh failed and token is expired, user needs to re-authenticate");
    return null;
  }

  /**
   * Clear stored authentication (logout).
   */
  logout(): boolean {
    const logger = getLogger();

    if (!fs.existsSync(this.oauthSessionFilePath)) {
      logger.debug("No auth to clear");
      return false;
    }

    try {
      fs.unlinkSync(this.oauthSessionFilePath);
      logger.info("Auth cleared successfully");
      return true;
    } catch (error) {
      logger.error("Failed to clear auth", {
        error: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }
}

/** Cached service instance. */
let serviceInstance: AuthService | null = null;

/**
 * Get the singleton AuthService instance.
 */
export function getAuthService(): AuthService {
  serviceInstance ??= new AuthService();
  return serviceInstance;
}

/**
 * Reset the service (for testing).
 */
export function resetAuthService(): void {
  serviceInstance = null;
}

/**
 * Sleep for the requested duration.
 */
function sleep(params: { durationMs: number }): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(() => {
      resolve();
    }, params.durationMs);
  });
}
