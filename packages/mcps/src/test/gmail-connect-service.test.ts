import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { completeGmailConnect } from "../shared/gmail/gmail-connect-service.js";
import { readGmailClientConfig } from "../shared/gmail/gmail-client-config-store.js";
import { readGmailGrant } from "../shared/gmail/gmail-grant-store.js";

describe("completeGmailConnect", () => {
  let dataDir: string;

  beforeEach(() => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "muggle-gmail-connect-svc-"));
  });

  afterEach(() => {
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it("stores the client, runs consent, exchanges the code, and stores the grant", async () => {
    const runConsent = vi.fn(async (_consentParams: { expectedState: string }) => ({
      code: "auth-code",
      redirectUri: "http://127.0.0.1:5123",
    }));
    const exchangeCode = vi.fn(async () => ({ refreshToken: "refresh-xyz", emailAddress: "user@gmail.com" }));

    const result = await completeGmailConnect(
      {
        projectId: "proj_1",
        clientConfig: { clientId: "client-123", clientSecret: "shh" },
        dataDirOverride: dataDir,
      },
      { runConsent: runConsent, exchangeCode: exchangeCode },
    );

    expect(result).toEqual({ projectId: "proj_1", emailAddress: "user@gmail.com" });
    expect(await readGmailClientConfig(dataDir)).toEqual({ clientId: "client-123", clientSecret: "shh" });
    expect(exchangeCode).toHaveBeenCalledWith({
      clientConfig: { clientId: "client-123", clientSecret: "shh" },
      redirectUri: "http://127.0.0.1:5123",
      code: "auth-code",
      codeVerifier: expect.any(String),
    });
    const [[consentCall]] = runConsent.mock.calls;
    expect(typeof consentCall.expectedState).toBe("string");
    expect(consentCall.expectedState.length).toBeGreaterThan(0);

    const grant = await readGmailGrant("proj_1", dataDir);
    expect(grant?.emailAddress).toBe("user@gmail.com");
    expect(grant?.refreshToken).toBe("refresh-xyz");
    expect(typeof grant?.connectedAt).toBe("number");
  });

  it("forwards the consent-URL sink and builds a consent URL for the bound redirect", async () => {
    const seen: string[] = [];
    const runConsent = vi.fn(
      async (consentParams: {
        buildConsentUrl: (redirectUri: string) => string;
        expectedState: string;
        onConsentUrl?: (consentUrl: string) => void;
      }) => {
        consentParams.onConsentUrl?.(consentParams.buildConsentUrl("http://127.0.0.1:7000"));
        return { code: "c", redirectUri: "http://127.0.0.1:7000" };
      },
    );

    await completeGmailConnect(
      {
        projectId: "proj_1",
        clientConfig: { clientId: "client-123", clientSecret: "shh" },
        onConsentUrl: (consentUrl) => seen.push(consentUrl),
        dataDirOverride: dataDir,
      },
      { runConsent: runConsent, exchangeCode: async () => ({ refreshToken: "r", emailAddress: "e@gmail.com" }) },
    );

    expect(seen).toHaveLength(1);
    expect(seen[0]).toContain("client-123");
    expect(seen[0]).toContain("redirect_uri=http%3A%2F%2F127.0.0.1%3A7000");
    expect(seen[0]).toContain("state=");
    expect(seen[0]).toContain("code_challenge=");
    expect(seen[0]).toContain("code_challenge_method=S256");
  });
});
