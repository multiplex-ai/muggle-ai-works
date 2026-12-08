/**
 * Type definitions for the Works-local Gmail grant: a user's own Google OAuth client,
 * a locally held refresh token keyed by Muggle Test project, and short-lived access tokens.
 */

/** A user's own ("bring your own") Google OAuth client. */
export interface IGmailClientConfig {
  /** OAuth 2.0 client id from the user's Google Cloud project. */
  clientId: string;
  /** OAuth 2.0 client secret paired with `clientId`. */
  clientSecret: string;
}

/** A granted Gmail inbox for one Muggle Test project. */
export interface IGmailGrant {
  /** The inbox the user consented to. */
  emailAddress: string;
  /** Long-lived Google refresh token; never leaves this machine. */
  refreshToken: string;
  /** When consent completed, epoch milliseconds. */
  connectedAt: number;
}

/**
 * Decrypted contents of the grant store, keyed by Muggle Test project id.
 *
 * Output shape: `{ version: 1, grants: { "proj_123": { emailAddress, refreshToken, connectedAt } } }`
 */
export interface IGmailGrantStore {
  /** Schema version of the decrypted store. */
  version: number;
  /** Grants by Muggle Test project id. */
  grants: Record<string, IGmailGrant>;
}

/** On-disk envelope wrapping an AES-256-GCM ciphertext as owner-only JSON. */
export interface IGmailEncryptedFile {
  /** The cipher envelope produced by `encryptGmailPayload`. */
  data: string;
}

/** A stored grant without its refresh token, safe to list. */
export interface IGmailGrantSummary {
  /** Muggle Test project id the grant belongs to. */
  projectId: string;
  /** The connected inbox. */
  emailAddress: string;
  /** When consent completed, epoch milliseconds. */
  connectedAt: number;
}

/** Outcome kind of resolving a Works-local access token for a project. */
export enum GmailAccessTokenStatus {
  /** A fresh access token was minted. */
  Ok = "ok",
  /** No local grant exists for the project. */
  NoGrant = "no-grant",
  /** A grant exists but the BYO client config needed to mint is missing. */
  NoClient = "no-client",
  /** Google rejected the refresh token; the user must reconnect. */
  NeedsReconnect = "needs-reconnect",
}

/**
 * Result of resolving a Works-local access token for a project.
 *
 * Output shape: `{ status: "ok", emailAddress, accessToken, expiresAtMs }`
 */
export interface IGmailAccessTokenResolution {
  /** Which outcome occurred. */
  status: GmailAccessTokenStatus;
  /** Connected inbox, present for `Ok` and `NeedsReconnect`. */
  emailAddress?: string;
  /** Short-lived Gmail access token, present only for `Ok`. */
  accessToken?: string;
  /** Access-token expiry, epoch milliseconds, present only for `Ok`. */
  expiresAtMs?: number;
}

/** A PKCE pair: the secret verifier kept by the caller and the challenge sent to Google. */
export interface IGmailPkce {
  /** Secret the token exchange proves possession of; never leaves this machine. */
  codeVerifier: string;
  /** SHA-256 challenge derived from the verifier, placed in the consent URL. */
  codeChallenge: string;
}

/** Tokens and identity obtained from exchanging a consent authorization code. */
export interface IGmailTokenExchange {
  /** Long-lived refresh token to store. */
  refreshToken: string;
  /** Connected inbox, read from the id token's `email` claim. */
  emailAddress: string;
}

/** A freshly minted short-lived access token. */
export interface IGmailMintedAccessToken {
  /** The access token. */
  accessToken: string;
  /** Expiry, epoch milliseconds. */
  expiresAtMs: number;
}

/** Outcome of a completed `muggle gmail connect`. */
export interface IGmailConnectResult {
  /** The project the grant was stored under. */
  projectId: string;
  /** The inbox that was connected. */
  emailAddress: string;
}
