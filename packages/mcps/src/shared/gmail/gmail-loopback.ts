/**
 * Loopback-redirect broker for the Google consent flow.
 *
 * Binds an ephemeral `127.0.0.1` port, opens the consent URL built for that
 * redirect in the user's browser, captures the single `code` Google redirects
 * back, and resolves it. Google's recommended native-app flow: no copy-paste.
 */

import * as http from "node:http";
import { AddressInfo } from "node:net";

import { getLogger } from "../logger.js";
import { openBrowserUrl, type IBrowserOpenResult } from "../open-browser.js";
import { GMAIL_CONSENT_SUCCESS_HTML, GMAIL_CONSENT_TIMEOUT_MS } from "./gmail-constants.js";

/** Opens a URL in the user's browser; matches `openBrowserUrl`, overridable in tests. */
type BrowserOpener = (options: { url: string }) => Promise<IBrowserOpenResult>;

/**
 * Run the loopback consent flow and capture the authorization code.
 * @param params - `buildConsentUrl` turns the bound redirect uri into the Google
 *   consent URL; `expectedState` is the CSRF token the redirect must echo back;
 *   `onConsentUrl` (optional) receives the URL for display; `openBrowser` and
 *   `timeoutMs` are overridable for testing.
 * @returns The captured code and the redirect uri it was issued for.
 * @throws When the state does not match, consent is denied, or the listener times out.
 */
export function runGmailLoopbackConsent(params: {
  buildConsentUrl: (redirectUri: string) => string;
  expectedState: string;
  onConsentUrl?: (consentUrl: string) => void;
  openBrowser?: BrowserOpener;
  timeoutMs?: number;
}): Promise<{ code: string; redirectUri: string }> {
  const openBrowser = params.openBrowser ?? openBrowserUrl;
  const timeoutMs = params.timeoutMs ?? GMAIL_CONSENT_TIMEOUT_MS;

  return new Promise((resolve, reject) => {
    let redirectUri = "";
    let isSettled = false;
    const server = http.createServer();

    const settle = (complete: () => void): void => {
      if (isSettled) {
        return;
      }
      isSettled = true;
      clearTimeout(timer);
      server.close();
      complete();
    };

    const timer = setTimeout(
      () => settle(() => reject(new Error("Timed out waiting for the Google consent redirect."))),
      timeoutMs,
    );

    server.on("request", (request, response) => {
      const requestUrl = new URL(request.url ?? "/", redirectUri);
      const consentError = requestUrl.searchParams.get("error");
      const code = requestUrl.searchParams.get("code");
      if (!consentError && !code) {
        response.writeHead(404).end();
        return;
      }
      if (consentError) {
        response.writeHead(200, { "content-type": "text/html" });
        response.end(GMAIL_CONSENT_SUCCESS_HTML);
        settle(() => reject(new Error(`Google consent was denied: ${consentError}`)));
        return;
      }
      if (requestUrl.searchParams.get("state") !== params.expectedState) {
        response.writeHead(400, { "content-type": "text/plain" });
        response.end("OAuth state mismatch.");
        settle(() => reject(new Error("OAuth state mismatch; aborting Gmail consent.")));
        return;
      }
      response.writeHead(200, { "content-type": "text/html" });
      response.end(GMAIL_CONSENT_SUCCESS_HTML);
      settle(() => resolve({ code: code as string, redirectUri: redirectUri }));
    });

    server.on("error", (error) => settle(() => reject(error)));

    server.listen(0, "127.0.0.1", () => {
      const port = (server.address() as AddressInfo).port;
      redirectUri = `http://127.0.0.1:${port}`;
      const consentUrl = params.buildConsentUrl(redirectUri);
      params.onConsentUrl?.(consentUrl);
      void openBrowser({ url: consentUrl }).then((result) => {
        if (!result.opened) {
          getLogger().warn("Could not open the browser for Gmail consent", { consentUrl: consentUrl });
        }
      });
    });
  });
}
