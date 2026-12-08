import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const oauthMocks = vi.hoisted(() => ({
  constructorArgs: [] as unknown[],
  generateAuthUrl: vi.fn(),
  generateCodeVerifierAsync: vi.fn(),
  getToken: vi.fn(),
  getAccessToken: vi.fn(),
  setCredentials: vi.fn(),
  credentials: {} as { refresh_token?: string; expiry_date?: number },
}));

vi.mock("google-auth-library", () => ({
  OAuth2Client: vi.fn().mockImplementation(function oAuth2ClientMock(args: unknown) {
    oauthMocks.constructorArgs.push(args);
    return {
      generateAuthUrl: oauthMocks.generateAuthUrl,
      generateCodeVerifierAsync: oauthMocks.generateCodeVerifierAsync,
      getToken: oauthMocks.getToken,
      getAccessToken: oauthMocks.getAccessToken,
      setCredentials: (credentials: { refresh_token?: string }) => {
        oauthMocks.credentials.refresh_token = credentials.refresh_token;
        oauthMocks.setCredentials(credentials);
      },
      get credentials() {
        return oauthMocks.credentials;
      },
    };
  }),
}));

const {
  GmailNeedsReconnectError,
  buildGmailConsentUrl,
  clearGmailAccessTokenCache,
  exchangeGmailCode,
  generateGmailPkce,
  mintGmailAccessToken,
} = await import("../shared/gmail/gmail-oauth-client.js");

const CLIENT = { clientId: "client-123", clientSecret: "shh" };

function idTokenWithEmail(email: string): string {
  const payload = Buffer.from(JSON.stringify({ email: email }), "utf-8").toString("base64url");
  return `header.${payload}.signature`;
}

beforeEach(() => {
  oauthMocks.constructorArgs = [];
  oauthMocks.generateAuthUrl.mockReset();
  oauthMocks.generateCodeVerifierAsync.mockReset();
  oauthMocks.getToken.mockReset();
  oauthMocks.getAccessToken.mockReset();
  oauthMocks.setCredentials.mockReset();
  oauthMocks.credentials = {};
  clearGmailAccessTokenCache();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("generateGmailPkce", () => {
  it("returns the verifier and challenge from the OAuth2Client", async () => {
    oauthMocks.generateCodeVerifierAsync.mockResolvedValue({ codeVerifier: "verifier-1", codeChallenge: "challenge-1" });

    expect(await generateGmailPkce()).toEqual({ codeVerifier: "verifier-1", codeChallenge: "challenge-1" });
  });
});

describe("buildGmailConsentUrl", () => {
  it("requests offline access, forced consent, the scope, state, and the S256 PKCE challenge", () => {
    oauthMocks.generateAuthUrl.mockReturnValue("https://accounts.google.com/consent");

    const url = buildGmailConsentUrl({
      clientConfig: CLIENT,
      redirectUri: "http://127.0.0.1:5123",
      state: "state-abc",
      codeChallenge: "challenge-abc",
    });

    expect(url).toBe("https://accounts.google.com/consent");
    expect(oauthMocks.constructorArgs[0]).toMatchObject({ clientId: "client-123", redirectUri: "http://127.0.0.1:5123" });
    expect(oauthMocks.generateAuthUrl).toHaveBeenCalledWith({
      access_type: "offline",
      prompt: "consent",
      scope: ["https://www.googleapis.com/auth/gmail.readonly", "openid", "email"],
      state: "state-abc",
      code_challenge: "challenge-abc",
      code_challenge_method: "S256",
    });
  });
});

describe("exchangeGmailCode", () => {
  it("forwards the code verifier and returns the refresh token and email", async () => {
    oauthMocks.getToken.mockResolvedValue({
      tokens: { refresh_token: "refresh-xyz", id_token: idTokenWithEmail("user@gmail.com") },
    });

    const result = await exchangeGmailCode({
      clientConfig: CLIENT,
      redirectUri: "http://127.0.0.1:5123",
      code: "abc",
      codeVerifier: "verifier-xyz",
    });

    expect(result).toEqual({ refreshToken: "refresh-xyz", emailAddress: "user@gmail.com" });
    expect(oauthMocks.getToken).toHaveBeenCalledWith({
      code: "abc",
      codeVerifier: "verifier-xyz",
      redirect_uri: "http://127.0.0.1:5123",
    });
  });

  it("throws when Google returns no refresh token", async () => {
    oauthMocks.getToken.mockResolvedValue({ tokens: { id_token: idTokenWithEmail("user@gmail.com") } });

    await expect(
      exchangeGmailCode({ clientConfig: CLIENT, redirectUri: "http://127.0.0.1:5123", code: "abc", codeVerifier: "v" }),
    ).rejects.toThrow(/no refresh token/i);
  });

  it("throws when the id token carries no email", async () => {
    oauthMocks.getToken.mockResolvedValue({ tokens: { refresh_token: "refresh-xyz", id_token: "header..sig" } });

    await expect(
      exchangeGmailCode({ clientConfig: CLIENT, redirectUri: "http://127.0.0.1:5123", code: "abc", codeVerifier: "v" }),
    ).rejects.toThrow(/connected email/i);
  });
});

describe("mintGmailAccessToken", () => {
  it("mints an access token and sets the refresh token on the client", async () => {
    oauthMocks.getAccessToken.mockImplementation(async () => {
      oauthMocks.credentials.expiry_date = 2_000_000_000_000;
      return { token: "access-1" };
    });

    const minted = await mintGmailAccessToken({ projectId: "proj_1", clientConfig: CLIENT, refreshToken: "refresh-1" });

    expect(minted).toEqual({ accessToken: "access-1", expiresAtMs: 2_000_000_000_000 });
    expect(oauthMocks.setCredentials).toHaveBeenCalledWith({ refresh_token: "refresh-1" });
  });

  it("reuses a cached token until shortly before expiry", async () => {
    oauthMocks.getAccessToken.mockImplementation(async () => {
      oauthMocks.credentials.expiry_date = Date.now() + 3_600_000;
      return { token: "access-cached" };
    });

    const first = await mintGmailAccessToken({ projectId: "proj_1", clientConfig: CLIENT, refreshToken: "refresh-1" });
    const second = await mintGmailAccessToken({ projectId: "proj_1", clientConfig: CLIENT, refreshToken: "refresh-1" });

    expect(second).toBe(first);
    expect(oauthMocks.getAccessToken).toHaveBeenCalledTimes(1);
  });

  it("re-mints once the cached token is within the refresh skew of expiry", async () => {
    oauthMocks.getAccessToken.mockImplementationOnce(async () => {
      oauthMocks.credentials.expiry_date = Date.now() + 1_000;
      return { token: "access-old" };
    });
    oauthMocks.getAccessToken.mockImplementationOnce(async () => {
      oauthMocks.credentials.expiry_date = Date.now() + 3_600_000;
      return { token: "access-new" };
    });

    await mintGmailAccessToken({ projectId: "proj_1", clientConfig: CLIENT, refreshToken: "refresh-1" });
    const second = await mintGmailAccessToken({ projectId: "proj_1", clientConfig: CLIENT, refreshToken: "refresh-1" });

    expect(second.accessToken).toBe("access-new");
    expect(oauthMocks.getAccessToken).toHaveBeenCalledTimes(2);
  });

  it("raises a typed needs-reconnect error on invalid_grant", async () => {
    oauthMocks.getAccessToken.mockRejectedValue({ response: { data: { error: "invalid_grant" } } });

    await expect(
      mintGmailAccessToken({ projectId: "proj_1", clientConfig: CLIENT, refreshToken: "refresh-dead" }),
    ).rejects.toBeInstanceOf(GmailNeedsReconnectError);
  });

  it("rethrows other errors unchanged", async () => {
    oauthMocks.getAccessToken.mockRejectedValue(new Error("network down"));

    await expect(
      mintGmailAccessToken({ projectId: "proj_1", clientConfig: CLIENT, refreshToken: "refresh-1" }),
    ).rejects.toThrow("network down");
  });

  it("throws when Google returns no access token", async () => {
    oauthMocks.getAccessToken.mockResolvedValue({ token: null });

    await expect(
      mintGmailAccessToken({ projectId: "proj_1", clientConfig: CLIENT, refreshToken: "refresh-1" }),
    ).rejects.toThrow(/no access token/i);
  });
});
