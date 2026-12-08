import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const oauthMocks = vi.hoisted(() => {
  class GmailNeedsReconnectError extends Error {}
  return { mint: vi.fn(), GmailNeedsReconnectError: GmailNeedsReconnectError };
});

vi.mock("../shared/gmail/gmail-oauth-client.js", () => ({
  mintGmailAccessToken: oauthMocks.mint,
  GmailNeedsReconnectError: oauthMocks.GmailNeedsReconnectError,
  clearGmailAccessTokenCache: vi.fn(),
}));

const { resolveGmailAccessToken } = await import("../shared/gmail/gmail-access-token-service.js");
const { writeGmailClientConfig } = await import("../shared/gmail/gmail-client-config-store.js");
const { upsertGmailGrant } = await import("../shared/gmail/gmail-grant-store.js");
const { GmailAccessTokenStatus } = await import("../shared/gmail/gmail-types.js");
const { clearGmailLocalKeyCache, GmailKeyUnavailableError } = await import("../shared/gmail/gmail-cipher.js");
const { setGmailKeyStore } = await import("../shared/gmail/gmail-key-store.js");
const { SecretSafeKeyStoreBackend } = await import("../mcp/local/services/secret-safe/secret-safe-types.js");
const { SecretSafeUnavailableError } = await import("../mcp/local/services/secret-safe/secret-safe-errors.js");
const { GMAIL_DIR_NAME, GMAIL_LOCAL_KEY_FILE_NAME } = await import("../shared/gmail/gmail-constants.js");

describe("resolveGmailAccessToken", () => {
  let dataDir: string;

  async function seedGrant(): Promise<void> {
    await upsertGmailGrant(
      "proj_1",
      { emailAddress: "user@gmail.com", refreshToken: "refresh-1", connectedAt: 1_700_000_000_000 },
      dataDir,
    );
  }

  beforeEach(() => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "muggle-gmail-token-svc-"));
    oauthMocks.mint.mockReset();
    clearGmailLocalKeyCache();
  });

  afterEach(() => {
    setGmailKeyStore(undefined);
    clearGmailLocalKeyCache();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it("reports no grant when the project has none", async () => {
    await writeGmailClientConfig({ clientId: "c", clientSecret: "s" }, dataDir);

    expect(await resolveGmailAccessToken({ projectId: "proj_1", dataDirOverride: dataDir })).toEqual({
      status: GmailAccessTokenStatus.NoGrant,
    });
    expect(oauthMocks.mint).not.toHaveBeenCalled();
  });

  it("reports no client when a grant exists but the BYO client is missing", async () => {
    await seedGrant();

    expect(await resolveGmailAccessToken({ projectId: "proj_1", dataDirOverride: dataDir })).toEqual({
      status: GmailAccessTokenStatus.NoClient,
      emailAddress: "user@gmail.com",
    });
    expect(oauthMocks.mint).not.toHaveBeenCalled();
  });

  it("mints a fresh token when a grant and client exist", async () => {
    await seedGrant();
    await writeGmailClientConfig({ clientId: "c", clientSecret: "s" }, dataDir);
    oauthMocks.mint.mockResolvedValue({ accessToken: "access-1", expiresAtMs: 2_000_000_000_000 });

    expect(await resolveGmailAccessToken({ projectId: "proj_1", dataDirOverride: dataDir })).toEqual({
      status: GmailAccessTokenStatus.Ok,
      emailAddress: "user@gmail.com",
      accessToken: "access-1",
      expiresAtMs: 2_000_000_000_000,
    });
    expect(oauthMocks.mint).toHaveBeenCalledWith({
      projectId: "proj_1",
      clientConfig: { clientId: "c", clientSecret: "s" },
      refreshToken: "refresh-1",
    });
  });

  it("reports needs-reconnect when Google rejects the refresh token", async () => {
    await seedGrant();
    await writeGmailClientConfig({ clientId: "c", clientSecret: "s" }, dataDir);
    oauthMocks.mint.mockRejectedValue(new oauthMocks.GmailNeedsReconnectError("rejected"));

    expect(await resolveGmailAccessToken({ projectId: "proj_1", dataDirOverride: dataDir })).toEqual({
      status: GmailAccessTokenStatus.NeedsReconnect,
      emailAddress: "user@gmail.com",
    });
  });

  it("rethrows unexpected minting errors", async () => {
    await seedGrant();
    await writeGmailClientConfig({ clientId: "c", clientSecret: "s" }, dataDir);
    oauthMocks.mint.mockRejectedValue(new Error("network down"));

    await expect(resolveGmailAccessToken({ projectId: "proj_1", dataDirOverride: dataDir })).rejects.toThrow(
      "network down",
    );
  });
  it("surfaces an unreachable encryption key instead of reporting no grant", async () => {
    await seedGrant();
    fs.rmSync(path.join(dataDir, GMAIL_DIR_NAME, GMAIL_LOCAL_KEY_FILE_NAME));
    clearGmailLocalKeyCache();
    setGmailKeyStore({
      backend: SecretSafeKeyStoreBackend.LibSecret,
      readDataKey: async () => {
        throw new SecretSafeUnavailableError("no D-Bus session");
      },
      writeDataKey: async () => {
        throw new SecretSafeUnavailableError("no D-Bus session");
      },
    });

    await expect(resolveGmailAccessToken({ projectId: "proj_1", dataDirOverride: dataDir })).rejects.toBeInstanceOf(
      GmailKeyUnavailableError,
    );
  });
});
