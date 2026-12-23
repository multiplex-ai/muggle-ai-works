import * as fs from "fs";
import * as os from "os";
import * as path from "path";

import axios, { AxiosError, type AxiosResponse } from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const dataDirHolder = vi.hoisted(() => ({ path: "" }));

vi.mock("../shared/data-dir.js", () => ({
  getDataDir: () => dataDirHolder.path,
}));

import { saveApiKey } from "../shared/api-key.js";
import { getActiveRuntimeTarget, getConfig, resetConfig } from "../shared/config.js";
import {
  API_KEY_REJECTED_LOCAL_RUN_MESSAGE,
  LOCAL_RUN_IDENTITY_PATH,
  LOCAL_RUN_IDENTITY_UNREACHABLE_MESSAGE,
  LOCAL_RUN_INCOMPLETE_SESSION_MESSAGE,
  LOCAL_RUN_NOT_AUTHENTICATED_MESSAGE,
  MUGGLE_API_KEY_ENV_VAR,
} from "../shared/credential-source-constants.js";
import { CredentialSource } from "../shared/credential-source-types.js";
import { resolveLocalRunIdentityAsync } from "../shared/local-run-identity.js";
import { resetAuthService } from "../mcp/local/services/auth-service.js";

const SESSION_ACCESS_TOKEN = "session-access-token";
const SESSION_USER_ID = "auth0|session-user";
const KEY_OWNER_ID = "auth0|key-owner";
const KEY_OWNER_EMAIL = "key-owner@example.com";

let apiKeyCounter = 0;

/** A key no earlier test looked up, so the per-process account cache never answers for it. */
function nextApiKey(): string {
  apiKeyCounter += 1;
  return `identity-key-${apiKeyCounter}`;
}

/**
 * Write a live OAuth session that expires in an hour.
 * @param sessionFields - Fields that replace the session's defaults.
 */
function writeLiveSession(sessionFields: Record<string, unknown> = {}): void {
  const sessionFilePath = getConfig().localQa.oauthSessionFilePath;
  fs.mkdirSync(path.dirname(sessionFilePath), { recursive: true });
  fs.writeFileSync(
    sessionFilePath,
    JSON.stringify({
      accessToken: SESSION_ACCESS_TOKEN,
      refreshToken: "refresh-token",
      expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      email: "session-user@example.com",
      userId: SESSION_USER_ID,
      runtimeTarget: getActiveRuntimeTarget(),
      ...sessionFields,
    }),
  );
}

/** Make the backend name the key's owner. */
function answerAccountLookup(): ReturnType<typeof vi.spyOn> {
  return vi.spyOn(axios, "get").mockResolvedValue({
    status: 200,
    data: { profile: { auth0UserId: KEY_OWNER_ID, email: KEY_OWNER_EMAIL } },
  });
}

/**
 * Make the backend's account lookup fail with an HTTP status.
 * @param httpStatus - Status the backend answers with.
 */
function failAccountLookupWith(httpStatus: number): ReturnType<typeof vi.spyOn> {
  const failure = new AxiosError("request failed", "ERR_BAD_REQUEST", undefined, undefined, {
    status: httpStatus,
  } as AxiosResponse);
  return vi.spyOn(axios, "get").mockRejectedValue(failure);
}

beforeEach(() => {
  dataDirHolder.path = fs.mkdtempSync(path.join(os.tmpdir(), "muggle-local-run-identity-"));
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

describe("resolveLocalRunIdentityAsync with an API key", () => {
  it("names the key's owner with no user token, asking the backend with the key", async () => {
    const apiKey = nextApiKey();
    vi.stubEnv(MUGGLE_API_KEY_ENV_VAR, apiKey);
    const accountLookup = answerAccountLookup();

    expect(await resolveLocalRunIdentityAsync()).toEqual({
      userId: KEY_OWNER_ID,
      email: KEY_OWNER_EMAIL,
      accessToken: "",
      credentialSource: CredentialSource.ApiKeyEnv,
    });
    expect(accountLookup).toHaveBeenCalledWith(
      `${getConfig().e2e.promptServiceBaseUrl}${LOCAL_RUN_IDENTITY_PATH}`,
      expect.objectContaining({ headers: { "x-api-key": apiKey } }),
    );
  });

  it("uses the environment key over a live OAuth session, as every other call does", async () => {
    writeLiveSession();
    vi.stubEnv(MUGGLE_API_KEY_ENV_VAR, nextApiKey());
    answerAccountLookup();

    expect(await resolveLocalRunIdentityAsync()).toMatchObject({
      userId: KEY_OWNER_ID,
      credentialSource: CredentialSource.ApiKeyEnv,
    });
  });

  it("uses the saved key when no environment key is set", async () => {
    saveApiKey({ apiKey: nextApiKey(), apiKeyId: "key-1" });
    answerAccountLookup();

    expect(await resolveLocalRunIdentityAsync()).toMatchObject({
      userId: KEY_OWNER_ID,
      credentialSource: CredentialSource.ApiKeyFile,
    });
  });

  it("looks a key's account up once per process", async () => {
    vi.stubEnv(MUGGLE_API_KEY_ENV_VAR, nextApiKey());
    const accountLookup = answerAccountLookup();

    await resolveLocalRunIdentityAsync();
    await resolveLocalRunIdentityAsync();

    expect(accountLookup).toHaveBeenCalledTimes(1);
  });

  it.each([401, 403])("names the rejected key when the backend answers %i", async (httpStatus) => {
    vi.stubEnv(MUGGLE_API_KEY_ENV_VAR, nextApiKey());
    failAccountLookupWith(httpStatus);

    await expect(resolveLocalRunIdentityAsync()).rejects.toThrow(API_KEY_REJECTED_LOCAL_RUN_MESSAGE);
  });

  it("names the backend when it fails", async () => {
    vi.stubEnv(MUGGLE_API_KEY_ENV_VAR, nextApiKey());
    failAccountLookupWith(503);

    await expect(resolveLocalRunIdentityAsync()).rejects.toThrow(
      `${LOCAL_RUN_IDENTITY_UNREACHABLE_MESSAGE} ${getConfig().e2e.promptServiceBaseUrl}.`,
    );
  });

  it("names the backend when it cannot be reached", async () => {
    vi.stubEnv(MUGGLE_API_KEY_ENV_VAR, nextApiKey());
    vi.spyOn(axios, "get").mockRejectedValue(new AxiosError("connect ECONNREFUSED", "ECONNREFUSED"));

    await expect(resolveLocalRunIdentityAsync()).rejects.toThrow(LOCAL_RUN_IDENTITY_UNREACHABLE_MESSAGE);
  });

  it("refuses an account lookup that names no account", async () => {
    vi.stubEnv(MUGGLE_API_KEY_ENV_VAR, nextApiKey());
    vi.spyOn(axios, "get").mockResolvedValue({ status: 200, data: { profile: {} } });

    await expect(resolveLocalRunIdentityAsync()).rejects.toThrow(LOCAL_RUN_IDENTITY_UNREACHABLE_MESSAGE);
  });

  it("asks again after a failed lookup", async () => {
    vi.stubEnv(MUGGLE_API_KEY_ENV_VAR, nextApiKey());
    failAccountLookupWith(503);
    await expect(resolveLocalRunIdentityAsync()).rejects.toThrow();

    vi.restoreAllMocks();
    answerAccountLookup();

    expect(await resolveLocalRunIdentityAsync()).toMatchObject({ userId: KEY_OWNER_ID });
  });
});

describe("resolveLocalRunIdentityAsync without an API key", () => {
  it("names the OAuth session's user with its access token", async () => {
    writeLiveSession();
    const accountLookup = vi.spyOn(axios, "get");

    expect(await resolveLocalRunIdentityAsync()).toEqual({
      userId: SESSION_USER_ID,
      email: "session-user@example.com",
      accessToken: SESSION_ACCESS_TOKEN,
      credentialSource: CredentialSource.OAuthSession,
    });
    expect(accountLookup).not.toHaveBeenCalled();
  });

  it("asks for sign-in when no credential is available", async () => {
    await expect(resolveLocalRunIdentityAsync()).rejects.toThrow(LOCAL_RUN_NOT_AUTHENTICATED_MESSAGE);
  });

  it("asks to re-authenticate when the session lacks the user's email", async () => {
    writeLiveSession({ email: undefined });

    await expect(resolveLocalRunIdentityAsync()).rejects.toThrow(LOCAL_RUN_INCOMPLETE_SESSION_MESSAGE);
  });
});
