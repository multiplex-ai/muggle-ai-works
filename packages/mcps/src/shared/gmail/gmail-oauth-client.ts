/**
 * Google OAuth for the Works-local Gmail grant, built on `google-auth-library`:
 * the loopback consent URL, the code-for-tokens exchange, and minting short-lived
 * access tokens from a stored refresh token with a small in-memory cache.
 */

import { OAuth2Client } from "google-auth-library";
import type { CodeChallengeMethod } from "google-auth-library";

import { getLogger } from "../logger.js";
import {
  GMAIL_ACCESS_TOKEN_REFRESH_SKEW_MS,
  GMAIL_INVALID_GRANT_ERROR_CODE,
  GMAIL_OAUTH_SCOPES,
  GMAIL_PKCE_CHALLENGE_METHOD,
} from "./gmail-constants.js";
import type {
  IGmailClientConfig,
  IGmailMintedAccessToken,
  IGmailPkce,
  IGmailTokenExchange,
} from "./gmail-types.js";

/** Google rejected the stored refresh token; the user must run `muggle gmail connect` again. */
export class GmailNeedsReconnectError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GmailNeedsReconnectError";
  }
}

/** Minted access tokens by project id, reused until shortly before expiry. */
const accessTokenCache = new Map<string, IGmailMintedAccessToken>();

function createOAuthClient(clientConfig: IGmailClientConfig, redirectUri?: string): OAuth2Client {
  return new OAuth2Client({
    clientId: clientConfig.clientId,
    clientSecret: clientConfig.clientSecret,
    redirectUri: redirectUri,
  });
}

/**
 * Generate a PKCE verifier/challenge pair for one consent flow.
 * @returns The secret verifier and its SHA-256 challenge.
 */
export async function generateGmailPkce(): Promise<IGmailPkce> {
  const { codeVerifier, codeChallenge } = await new OAuth2Client().generateCodeVerifierAsync();
  if (!codeVerifier || !codeChallenge) {
    throw new Error("Failed to generate a PKCE challenge for the Gmail consent flow.");
  }
  return { codeVerifier: codeVerifier, codeChallenge: codeChallenge };
}

/**
 * Build the Google consent URL for a loopback redirect.
 * @param params - The BYO client, the loopback `redirect_uri` the listener bound, the CSRF
 *   `state` the listener will verify, and the PKCE challenge the token exchange proves.
 * @returns The URL to open in the user's browser.
 */
export function buildGmailConsentUrl(params: {
  clientConfig: IGmailClientConfig;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}): string {
  return createOAuthClient(params.clientConfig, params.redirectUri).generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: [...GMAIL_OAUTH_SCOPES],
    state: params.state,
    code_challenge: params.codeChallenge,
    code_challenge_method: GMAIL_PKCE_CHALLENGE_METHOD as CodeChallengeMethod,
  });
}

function readEmailFromIdToken(idToken: string | null | undefined): string {
  const payloadSegment = idToken?.split(".")[1];
  if (!payloadSegment) {
    throw new Error("Google's consent response carried no id token; cannot read the connected email.");
  }
  try {
    const claims = JSON.parse(Buffer.from(payloadSegment, "base64url").toString("utf-8")) as { email?: string };
    if (!claims.email) {
      throw new Error("missing email claim");
    }
    return claims.email;
  } catch {
    throw new Error("Could not read the connected email from Google's consent response.");
  }
}

/**
 * Exchange a consent authorization code for a refresh token and the connected email.
 * @param params - The BYO client, the loopback `redirect_uri`, the captured code, and the
 *   PKCE `codeVerifier` that proves this exchange belongs to the consent that was started.
 * @returns The refresh token and the inbox the user consented to.
 * @throws When Google returns no refresh token (consent must force one).
 */
export async function exchangeGmailCode(params: {
  clientConfig: IGmailClientConfig;
  redirectUri: string;
  code: string;
  codeVerifier: string;
}): Promise<IGmailTokenExchange> {
  const client = createOAuthClient(params.clientConfig, params.redirectUri);
  const { tokens } = await client.getToken({
    code: params.code,
    codeVerifier: params.codeVerifier,
    redirect_uri: params.redirectUri,
  });
  if (!tokens.refresh_token) {
    throw new Error("Google returned no refresh token. Re-run consent and grant offline access.");
  }
  return { refreshToken: tokens.refresh_token, emailAddress: readEmailFromIdToken(tokens.id_token) };
}

function isInvalidGrant(error: unknown): boolean {
  const googleErrorBody = (error as { response?: { data?: { error?: string } } }).response?.data;
  if (googleErrorBody?.error === GMAIL_INVALID_GRANT_ERROR_CODE) {
    return true;
  }
  return error instanceof Error && error.message.includes(GMAIL_INVALID_GRANT_ERROR_CODE);
}

/**
 * Mint a fresh Gmail access token from a stored refresh token, caching it per project.
 * @param params - The project id, the BYO client, and the stored refresh token.
 * @returns The access token and its expiry.
 * @throws {GmailNeedsReconnectError} When Google rejects the refresh token.
 */
export async function mintGmailAccessToken(params: {
  projectId: string;
  clientConfig: IGmailClientConfig;
  refreshToken: string;
}): Promise<IGmailMintedAccessToken> {
  const cached = accessTokenCache.get(params.projectId);
  if (cached && cached.expiresAtMs - GMAIL_ACCESS_TOKEN_REFRESH_SKEW_MS > Date.now()) {
    return cached;
  }

  const client = createOAuthClient(params.clientConfig);
  client.setCredentials({ refresh_token: params.refreshToken });

  let token: string | null | undefined;
  try {
    ({ token } = await client.getAccessToken());
  } catch (error) {
    if (isInvalidGrant(error)) {
      accessTokenCache.delete(params.projectId);
      throw new GmailNeedsReconnectError(
        "Google rejected the stored Gmail grant. Reconnect with `muggle gmail connect`.",
      );
    }
    getLogger().warn("Failed to mint a Gmail access token", {
      projectId: params.projectId,
      error: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }

  if (!token) {
    throw new Error("Google returned no access token for the stored Gmail grant.");
  }

  const minted: IGmailMintedAccessToken = {
    accessToken: token,
    expiresAtMs: client.credentials.expiry_date ?? Date.now() + GMAIL_ACCESS_TOKEN_REFRESH_SKEW_MS,
  };
  accessTokenCache.set(params.projectId, minted);
  return minted;
}

/**
 * Drop cached access tokens.
 * @param projectId - Clear only this project's token; omit to clear all.
 */
export function clearGmailAccessTokenCache(projectId?: string): void {
  if (projectId === undefined) {
    accessTokenCache.clear();
    return;
  }
  accessTokenCache.delete(projectId);
}
