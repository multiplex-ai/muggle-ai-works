/**
 * Orchestrates `muggle gmail connect`: store the BYO client, run loopback consent,
 * exchange the code for a refresh token, and store the grant for the project.
 */

import * as crypto from "node:crypto";

import { writeGmailClientConfig } from "./gmail-client-config-store.js";
import { GMAIL_STATE_BYTES } from "./gmail-constants.js";
import { upsertGmailGrant } from "./gmail-grant-store.js";
import { runGmailLoopbackConsent } from "./gmail-loopback.js";
import {
  buildGmailConsentUrl,
  clearGmailAccessTokenCache,
  exchangeGmailCode,
  generateGmailPkce,
} from "./gmail-oauth-client.js";
import type { IGmailClientConfig, IGmailConnectResult } from "./gmail-types.js";

/** Seams the connect flow depends on, overridable in tests. */
export interface IGmailConnectServiceDeps {
  /** Runs the loopback consent flow and returns the captured code. */
  runConsent: typeof runGmailLoopbackConsent;
  /** Exchanges a code for a refresh token and the connected email. */
  exchangeCode: typeof exchangeGmailCode;
}

const defaultDeps: IGmailConnectServiceDeps = {
  runConsent: runGmailLoopbackConsent,
  exchangeCode: exchangeGmailCode,
};

/**
 * Complete a Gmail connection for one project.
 * @param params - The project id and BYO client, an optional consent-URL sink, a
 *   consent timeout, and a data dir override for testing.
 * @param deps - Loopback and exchange seams, defaulted to the real implementations.
 * @returns The project and the inbox that was connected.
 */
export async function completeGmailConnect(
  params: {
    projectId: string;
    clientConfig: IGmailClientConfig;
    onConsentUrl?: (consentUrl: string) => void;
    timeoutMs?: number;
    dataDirOverride?: string;
  },
  deps: IGmailConnectServiceDeps = defaultDeps,
): Promise<IGmailConnectResult> {
  await writeGmailClientConfig(params.clientConfig, params.dataDirOverride);

  const state = crypto.randomBytes(GMAIL_STATE_BYTES).toString("base64url");
  const { codeVerifier, codeChallenge } = await generateGmailPkce();

  const { code, redirectUri } = await deps.runConsent({
    buildConsentUrl: (redirect) =>
      buildGmailConsentUrl({
        clientConfig: params.clientConfig,
        redirectUri: redirect,
        state: state,
        codeChallenge: codeChallenge,
      }),
    expectedState: state,
    onConsentUrl: params.onConsentUrl,
    timeoutMs: params.timeoutMs,
  });

  const { refreshToken, emailAddress } = await deps.exchangeCode({
    clientConfig: params.clientConfig,
    redirectUri: redirectUri,
    code: code,
    codeVerifier: codeVerifier,
  });

  await upsertGmailGrant(
    params.projectId,
    { emailAddress: emailAddress, refreshToken: refreshToken, connectedAt: Date.now() },
    params.dataDirOverride,
  );
  clearGmailAccessTokenCache(params.projectId);

  return { projectId: params.projectId, emailAddress: emailAddress };
}
