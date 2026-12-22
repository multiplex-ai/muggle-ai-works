import * as fs from "fs";
import * as os from "os";
import * as path from "path";

import axios, { AxiosError, type AxiosResponse } from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const dataDirHolder = vi.hoisted(() => ({ path: "" }));

vi.mock("../shared/data-dir.js", () => ({
  getDataDir: () => dataDirHolder.path,
}));

import { getApiKeyFilePath, saveApiKey } from "../shared/api-key.js";
import {
  getCallerCredentials,
  getCallerCredentialsAsync,
  performApiKeyLogin,
  resolveEffectiveAuthStatusAsync,
  verifyApiKeyAsync,
} from "../shared/auth.js";
import { getActiveRuntimeTarget, getConfig, resetConfig } from "../shared/config.js";
import {
  API_KEY_LOCAL_RUN_UNSUPPORTED_MESSAGE,
  LOCAL_RUN_NOT_AUTHENTICATED_MESSAGE,
  MUGGLE_API_KEY_ENV_VAR,
} from "../shared/credential-source-constants.js";
import { resolveApiKey, resolveLocalRunAuthErrorMessage } from "../shared/credential-source.js";
import { ApiKeyVerdict, CredentialSource } from "../shared/credential-source-types.js";
import { resetAuthService } from "../mcp/local/services/auth-service.js";
import { getQaToolByName } from "../mcp/tools/e2e/tool-registry.js";

const ENVIRONMENT_API_KEY = "env-api-key";
const FILE_API_KEY = "file-api-key";
const SESSION_ACCESS_TOKEN = "session-access-token";

/**
 * Write a live OAuth session that expires in an hour.
 */
function writeLiveSession(): void {
  const sessionFilePath = getConfig().localQa.oauthSessionFilePath;
  fs.mkdirSync(path.dirname(sessionFilePath), { recursive: true });
  fs.writeFileSync(
    sessionFilePath,
    JSON.stringify({
      accessToken: SESSION_ACCESS_TOKEN,
      refreshToken: "refresh-token",
      expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      email: "user@example.com",
      userId: "auth0|user-1",
      runtimeTarget: getActiveRuntimeTarget(),
    }),
  );
}

/**
 * Make the backend's API-key check fail with an HTTP status.
 * @param httpStatus - Status the backend answers with.
 */
function rejectApiKeyCheckWith(httpStatus: number): ReturnType<typeof vi.spyOn> {
  const failure = new AxiosError("request failed", "ERR_BAD_REQUEST", undefined, undefined, {
    status: httpStatus,
  } as AxiosResponse);
  return vi.spyOn(axios, "get").mockRejectedValue(failure);
}

/**
 * Make the backend accept the API-key check.
 */
function acceptApiKeyCheck(): ReturnType<typeof vi.spyOn> {
  return vi.spyOn(axios, "get").mockResolvedValue({ status: 200, data: [] });
}

/**
 * Invoke the muggle-remote-auth-status tool's handler.
 */
async function callAuthStatusTool(): Promise<Record<string, unknown>> {
  const authStatusTool = getQaToolByName("muggle-remote-auth-status");
  if (!authStatusTool?.localHandler) {
    throw new Error("muggle-remote-auth-status has no local handler");
  }
  return (await authStatusTool.localHandler({})) as Record<string, unknown>;
}

beforeEach(() => {
  dataDirHolder.path = fs.mkdtempSync(path.join(os.tmpdir(), "muggle-credential-source-"));
  vi.stubEnv(MUGGLE_API_KEY_ENV_VAR, "");
  resetConfig();
  resetAuthService();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(dataDirHolder.path, { recursive: true, force: true });
  resetConfig();
  resetAuthService();
});

describe("resolveApiKey", () => {
  it("prefers MUGGLE_API_KEY over api-key.json", () => {
    saveApiKey({ apiKey: FILE_API_KEY, apiKeyId: "key-1" });
    vi.stubEnv(MUGGLE_API_KEY_ENV_VAR, ENVIRONMENT_API_KEY);

    expect(resolveApiKey()).toEqual({ apiKey: ENVIRONMENT_API_KEY, source: CredentialSource.ApiKeyEnv });
  });

  it("ignores a blank MUGGLE_API_KEY and falls back to api-key.json", () => {
    saveApiKey({ apiKey: FILE_API_KEY, apiKeyId: "key-1" });
    vi.stubEnv(MUGGLE_API_KEY_ENV_VAR, "   ");

    expect(resolveApiKey()).toEqual({ apiKey: FILE_API_KEY, source: CredentialSource.ApiKeyFile });
  });

  it("returns null when neither source holds a key", () => {
    expect(resolveApiKey()).toBeNull();
  });
});

describe("getCallerCredentials", () => {
  it("signs with MUGGLE_API_KEY even when an OAuth session exists", async () => {
    writeLiveSession();
    vi.stubEnv(MUGGLE_API_KEY_ENV_VAR, ENVIRONMENT_API_KEY);

    expect(getCallerCredentials()).toEqual({ apiKey: ENVIRONMENT_API_KEY });
    expect(await getCallerCredentialsAsync()).toEqual({ apiKey: ENVIRONMENT_API_KEY });
  });

  it("falls back to the OAuth access token when no API key resolves", () => {
    writeLiveSession();

    expect(getCallerCredentials()).toEqual({ bearerToken: SESSION_ACCESS_TOKEN });
  });
});

describe("verifyApiKeyAsync", () => {
  it("sends the key as x-api-key and reports Accepted on success", async () => {
    const getSpy = acceptApiKeyCheck();

    expect(await verifyApiKeyAsync(ENVIRONMENT_API_KEY)).toBe(ApiKeyVerdict.Accepted);
    expect(getSpy.mock.calls[0]?.[1]).toMatchObject({ headers: { "x-api-key": ENVIRONMENT_API_KEY } });
  });

  it.each([401, 403])("reports Rejected on HTTP %i", async (httpStatus) => {
    rejectApiKeyCheckWith(httpStatus);

    expect(await verifyApiKeyAsync(ENVIRONMENT_API_KEY)).toBe(ApiKeyVerdict.Rejected);
  });

  it("reports Unreachable on a server error or network failure", async () => {
    rejectApiKeyCheckWith(503);
    expect(await verifyApiKeyAsync(ENVIRONMENT_API_KEY)).toBe(ApiKeyVerdict.Unreachable);

    vi.spyOn(axios, "get").mockRejectedValue(new Error("ECONNREFUSED"));
    expect(await verifyApiKeyAsync(ENVIRONMENT_API_KEY)).toBe(ApiKeyVerdict.Unreachable);
  });
});

describe("resolveEffectiveAuthStatusAsync", () => {
  it("reports an accepted environment key as authenticated and verified", async () => {
    vi.stubEnv(MUGGLE_API_KEY_ENV_VAR, ENVIRONMENT_API_KEY);
    acceptApiKeyCheck();

    expect(await resolveEffectiveAuthStatusAsync()).toMatchObject({
      authenticated: true,
      credentialSource: CredentialSource.ApiKeyEnv,
      isVerified: true,
      isApiKeyRejected: false,
    });
  });

  it("reports a rejected key as not authenticated", async () => {
    saveApiKey({ apiKey: FILE_API_KEY, apiKeyId: "key-1" });
    rejectApiKeyCheckWith(401);

    expect(await resolveEffectiveAuthStatusAsync()).toMatchObject({
      authenticated: false,
      credentialSource: CredentialSource.ApiKeyFile,
      isApiKeyRejected: true,
    });
  });

  it("keeps a key authenticated but unverified when the backend is unreachable", async () => {
    vi.stubEnv(MUGGLE_API_KEY_ENV_VAR, ENVIRONMENT_API_KEY);
    vi.spyOn(axios, "get").mockRejectedValue(new Error("ETIMEDOUT"));

    expect(await resolveEffectiveAuthStatusAsync()).toMatchObject({
      authenticated: true,
      credentialSource: CredentialSource.ApiKeyEnv,
      isVerified: false,
    });
  });

  it("reports the OAuth session when no API key resolves, without calling the key check", async () => {
    writeLiveSession();
    const getSpy = acceptApiKeyCheck();

    expect(await resolveEffectiveAuthStatusAsync()).toMatchObject({
      authenticated: true,
      credentialSource: CredentialSource.OAuthSession,
      email: "user@example.com",
    });
    expect(getSpy).not.toHaveBeenCalled();
  });

  it("reports no credential when nothing is stored", async () => {
    expect(await resolveEffectiveAuthStatusAsync()).toMatchObject({
      authenticated: false,
      credentialSource: CredentialSource.None,
    });
  });
});

describe("performApiKeyLogin", () => {
  it("stores an accepted key in api-key.json", async () => {
    acceptApiKeyCheck();

    const loginResult = await performApiKeyLogin(FILE_API_KEY);

    expect(loginResult).toEqual({ verdict: ApiKeyVerdict.Accepted, apiKeyFilePath: getApiKeyFilePath() });
    expect(resolveApiKey()).toEqual({ apiKey: FILE_API_KEY, source: CredentialSource.ApiKeyFile });
  });

  it("stores nothing when the key is rejected", async () => {
    rejectApiKeyCheckWith(401);

    expect(await performApiKeyLogin(FILE_API_KEY)).toEqual({ verdict: ApiKeyVerdict.Rejected });
    expect(fs.existsSync(getApiKeyFilePath())).toBe(false);
  });

  it("stores nothing when the backend is unreachable", async () => {
    vi.spyOn(axios, "get").mockRejectedValue(new Error("ECONNREFUSED"));

    expect(await performApiKeyLogin(FILE_API_KEY)).toEqual({ verdict: ApiKeyVerdict.Unreachable });
    expect(fs.existsSync(getApiKeyFilePath())).toBe(false);
  });
});

describe("muggle-remote-auth-status with an API key", () => {
  it("reports a key-only agent as logged in with its credential source", async () => {
    vi.stubEnv(MUGGLE_API_KEY_ENV_VAR, ENVIRONMENT_API_KEY);
    acceptApiKeyCheck();

    const authStatus = await callAuthStatusTool();

    expect(authStatus).toMatchObject({
      authenticated: true,
      credentialSource: CredentialSource.ApiKeyEnv,
      isVerified: true,
    });
    expect(authStatus.message).toContain("muggle-remote-workflow-start-");
  });

  it("reports a rejected key as not logged in", async () => {
    vi.stubEnv(MUGGLE_API_KEY_ENV_VAR, ENVIRONMENT_API_KEY);
    rejectApiKeyCheckWith(403);

    expect(await callAuthStatusTool()).toMatchObject({
      authenticated: false,
      credentialSource: CredentialSource.ApiKeyEnv,
    });
  });
});

describe("resolveLocalRunAuthErrorMessage", () => {
  it("names the API-key limit when only a key is available", () => {
    vi.stubEnv(MUGGLE_API_KEY_ENV_VAR, ENVIRONMENT_API_KEY);

    expect(resolveLocalRunAuthErrorMessage()).toBe(API_KEY_LOCAL_RUN_UNSUPPORTED_MESSAGE);
  });

  it("asks for sign-in when no credential is available", () => {
    expect(resolveLocalRunAuthErrorMessage()).toBe(LOCAL_RUN_NOT_AUTHENTICATED_MESSAGE);
  });
});
