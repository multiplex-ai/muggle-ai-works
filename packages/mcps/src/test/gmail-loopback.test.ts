import * as http from "node:http";

import { describe, expect, it, vi } from "vitest";

import { runGmailLoopbackConsent } from "../shared/gmail/gmail-loopback.js";

function get(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    http
      .get(url, (response) => {
        response.resume();
        response.on("end", () => resolve());
      })
      .on("error", reject);
  });
}

describe("runGmailLoopbackConsent", () => {
  it("opens the consent URL and resolves the captured code when the state matches", async () => {
    const openBrowser = vi.fn(async ({ url }: { url: string }) => {
      await get(`${url}/?code=auth-code-123&state=state-1&scope=gmail`);
      return { opened: true };
    });

    const result = await runGmailLoopbackConsent({
      buildConsentUrl: (redirectUri) => redirectUri,
      expectedState: "state-1",
      openBrowser: openBrowser,
    });

    expect(result.code).toBe("auth-code-123");
    expect(result.redirectUri).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(openBrowser).toHaveBeenCalledWith({ url: result.redirectUri });
  });

  it("reports the consent URL through onConsentUrl", async () => {
    const seen: string[] = [];
    await runGmailLoopbackConsent({
      buildConsentUrl: (redirectUri) => `${redirectUri}/consent`,
      expectedState: "state-1",
      onConsentUrl: (consentUrl) => seen.push(consentUrl),
      openBrowser: async ({ url }) => {
        await get(`${url.replace("/consent", "")}/?code=c&state=state-1`);
        return { opened: true };
      },
    });

    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatch(/\/consent$/);
  });

  it("rejects a redirect whose state does not match", async () => {
    await expect(
      runGmailLoopbackConsent({
        buildConsentUrl: (redirectUri) => redirectUri,
        expectedState: "state-1",
        openBrowser: async ({ url }) => {
          await get(`${url}/?code=injected&state=attacker-state`);
          return { opened: true };
        },
      }),
    ).rejects.toThrow(/state mismatch/i);
  });

  it("rejects a redirect that carries a code but no state", async () => {
    await expect(
      runGmailLoopbackConsent({
        buildConsentUrl: (redirectUri) => redirectUri,
        expectedState: "state-1",
        openBrowser: async ({ url }) => {
          await get(`${url}/?code=injected`);
          return { opened: true };
        },
      }),
    ).rejects.toThrow(/state mismatch/i);
  });

  it("rejects when consent is denied", async () => {
    await expect(
      runGmailLoopbackConsent({
        buildConsentUrl: (redirectUri) => redirectUri,
        expectedState: "state-1",
        openBrowser: async ({ url }) => {
          await get(`${url}/?error=access_denied`);
          return { opened: true };
        },
      }),
    ).rejects.toThrow(/denied: access_denied/);
  });

  it("times out when no redirect arrives", async () => {
    await expect(
      runGmailLoopbackConsent({
        buildConsentUrl: (redirectUri) => redirectUri,
        expectedState: "state-1",
        openBrowser: async () => ({ opened: false }),
        timeoutMs: 80,
      }),
    ).rejects.toThrow(/timed out/i);
  });
});
