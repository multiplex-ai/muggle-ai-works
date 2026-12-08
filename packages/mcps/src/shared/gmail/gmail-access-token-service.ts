/**
 * Resolve a Works-local Gmail access token for a project: read the stored grant and
 * BYO client, then mint a short-lived token. The only Gmail surface Studio reads.
 */

import { readGmailClientConfig } from "./gmail-client-config-store.js";
import { readGmailGrant } from "./gmail-grant-store.js";
import { GmailNeedsReconnectError, mintGmailAccessToken } from "./gmail-oauth-client.js";
import { GmailAccessTokenStatus, type IGmailAccessTokenResolution } from "./gmail-types.js";

/**
 * Resolve a fresh access token for a project's Works-local Gmail grant.
 * @param params - The project id and an optional data dir override for testing.
 * @returns The outcome: a minted token, or why one could not be issued.
 */
export async function resolveGmailAccessToken(params: {
  projectId: string;
  dataDirOverride?: string;
}): Promise<IGmailAccessTokenResolution> {
  const grant = await readGmailGrant(params.projectId, params.dataDirOverride);
  if (!grant) {
    return { status: GmailAccessTokenStatus.NoGrant };
  }

  const clientConfig = await readGmailClientConfig(params.dataDirOverride);
  if (!clientConfig) {
    return { status: GmailAccessTokenStatus.NoClient, emailAddress: grant.emailAddress };
  }

  try {
    const minted = await mintGmailAccessToken({
      projectId: params.projectId,
      clientConfig: clientConfig,
      refreshToken: grant.refreshToken,
    });
    return {
      status: GmailAccessTokenStatus.Ok,
      emailAddress: grant.emailAddress,
      accessToken: minted.accessToken,
      expiresAtMs: minted.expiresAtMs,
    };
  } catch (error) {
    if (error instanceof GmailNeedsReconnectError) {
      return { status: GmailAccessTokenStatus.NeedsReconnect, emailAddress: grant.emailAddress };
    }
    throw error;
  }
}
