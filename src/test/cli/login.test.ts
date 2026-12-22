import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("../../../packages/mcps/src/index.js", async () => {
  const credentialSourceTypes = await vi.importActual<object>(
    "../../../packages/mcps/src/shared/credential-source-types.js",
  );
  const credentialSourceConstants = await vi.importActual<object>(
    "../../../packages/mcps/src/shared/credential-source-constants.js",
  );
  const credentialSource = await vi.importActual<{ isApiKeyCredentialSource: unknown }>(
    "../../../packages/mcps/src/shared/credential-source.js",
  );
  return {
    ...credentialSourceTypes,
    ...credentialSourceConstants,
    isApiKeyCredentialSource: credentialSource.isApiKeyCredentialSource,
    assertDeviceCodeClientProvisioned: vi.fn(),
    getActiveRuntimeTarget: vi.fn(() => "production"),
    getConfig: vi.fn(() => ({ e2e: { promptServiceBaseUrl: "https://promptservice.muggle-ai.com" } })),
    getLogger: vi.fn(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() })),
    hasApiKey: vi.fn(),
    performApiKeyLogin: vi.fn(),
    performLogin: vi.fn(),
    performLogout: vi.fn(),
    resolveApiKey: vi.fn(),
    resolveEffectiveAuthStatusAsync: vi.fn(),
  };
});

import { loginCommand, logoutCommand, statusCommand } from "../../cli/login.js";
import {
  ApiKeyVerdict,
  CredentialSource,
  hasApiKey,
  performApiKeyLogin,
  performLogin,
  performLogout,
  resolveApiKey,
  resolveEffectiveAuthStatusAsync,
} from "../../../packages/mcps/src/index.js";

const mockedHasApiKey = vi.mocked(hasApiKey);
const mockedPerformApiKeyLogin = vi.mocked(performApiKeyLogin);
const mockedPerformLogin = vi.mocked(performLogin);
const mockedPerformLogout = vi.mocked(performLogout);
const mockedResolveApiKey = vi.mocked(resolveApiKey);
const mockedResolveEffectiveAuthStatus = vi.mocked(resolveEffectiveAuthStatusAsync);

describe("loginCommand", () => {
  let logSpy: ReturnType<typeof vi.spyOn>;
  let errSpy: ReturnType<typeof vi.spyOn>;
  let exitSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    logSpy = vi.spyOn(console, "log").mockImplementation(() => undefined);
    errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    exitSpy = vi.spyOn(process, "exit").mockImplementation(((): never => undefined as never));
  });

  afterEach(() => {
    logSpy.mockRestore();
    errSpy.mockRestore();
    exitSpy.mockRestore();
  });

  it("prints success details and default 90d expiry when login succeeds", async () => {
    mockedPerformLogin.mockResolvedValue({
      success: true,
      credentials: { email: "a@b.com", apiKey: "k" },
    } as never);

    await loginCommand({});

    expect(mockedPerformLogin).toHaveBeenCalledWith(undefined, "90d");
    const out = logSpy.mock.calls.map((c) => String(c[0])).join("\n");
    expect(out).toContain("Login successful");
    expect(out).toContain("a@b.com");
    expect(out).toContain("API key created");
    expect(exitSpy).not.toHaveBeenCalled();
  });

  it("passes through key name and custom expiry", async () => {
    mockedPerformLogin.mockResolvedValue({ success: true, credentials: {} } as never);
    await loginCommand({ keyName: "ci", keyExpiry: "1y" });
    expect(mockedPerformLogin).toHaveBeenCalledWith("ci", "1y");
  });

  it("reports error and device code, then exits 1 on failure", async () => {
    mockedPerformLogin.mockResolvedValue({
      success: false,
      error: "denied",
      deviceCodeResponse: {
        verificationUriComplete: "https://verify/abc",
        userCode: "WXYZ",
      },
    } as never);

    await loginCommand({});

    const err = errSpy.mock.calls.map((c) => String(c[0])).join("\n");
    expect(err).toContain("Login failed");
    expect(err).toContain("denied");
    const out = logSpy.mock.calls.map((c) => String(c[0])).join("\n");
    expect(out).toContain("https://verify/abc");
    expect(out).toContain("WXYZ");
    expect(exitSpy).toHaveBeenCalledWith(1);
  });
});

describe("logoutCommand", () => {
  let logSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    logSpy = vi.spyOn(console, "log").mockImplementation(() => undefined);
  });

  afterEach(() => logSpy.mockRestore());

  it("clears credentials", async () => {
    await logoutCommand();
    expect(mockedPerformLogout).toHaveBeenCalledOnce();
    expect(logSpy.mock.calls.map((c) => String(c[0])).join("\n")).toContain("cleared");
  });
});

describe("statusCommand", () => {
  let logSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    logSpy = vi.spyOn(console, "log").mockImplementation(() => undefined);
  });

  afterEach(() => logSpy.mockRestore());

  it("prints authenticated details including expired token note and api key", async () => {
    mockedResolveEffectiveAuthStatus.mockResolvedValue({
      authenticated: true,
      credentialSource: CredentialSource.OAuthSession,
      isVerified: true,
      isApiKeyRejected: false,
      email: "u@e.com",
      userId: "uid-1",
      expiresAt: "2020-01-01T00:00:00Z",
      isExpired: true,
    });
    mockedHasApiKey.mockReturnValue(true);

    await statusCommand();

    const out = logSpy.mock.calls.map((c) => String(c[0])).join("\n");
    expect(out).toContain("Authenticated");
    expect(out).toContain("u@e.com");
    expect(out).toContain("uid-1");
    expect(out).toContain("expired");
    expect(out).toContain("API Key: Yes");
  });

  it("prints not-authenticated guidance", async () => {
    mockedResolveEffectiveAuthStatus.mockResolvedValue({
      authenticated: false,
      credentialSource: CredentialSource.None,
      isVerified: false,
      isApiKeyRejected: false,
    });
    mockedHasApiKey.mockReturnValue(false);

    await statusCommand();

    const out = logSpy.mock.calls.map((c) => String(c[0])).join("\n");
    expect(out).toContain("Not authenticated");
    expect(out).toContain("muggle login");
  });
});

describe("loginCommand with an API key", () => {
  let logSpy: ReturnType<typeof vi.spyOn>;
  let errSpy: ReturnType<typeof vi.spyOn>;
  let exitSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    logSpy = vi.spyOn(console, "log").mockImplementation(() => undefined);
    errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    exitSpy = vi.spyOn(process, "exit").mockImplementation(((): never => undefined as never));
  });

  afterEach(() => {
    logSpy.mockRestore();
    errSpy.mockRestore();
    exitSpy.mockRestore();
  });

  it("verifies and stores the key without starting the device-code flow", async () => {
    mockedPerformApiKeyLogin.mockResolvedValue({
      verdict: ApiKeyVerdict.Accepted,
      apiKeyFilePath: "/home/u/.muggle-ai/api-key.json",
    });

    await loginCommand({ apiKey: "  key-1  " });

    expect(mockedPerformApiKeyLogin).toHaveBeenCalledWith("key-1");
    expect(mockedPerformLogin).not.toHaveBeenCalled();
    expect(logSpy.mock.calls.map((c) => String(c[0])).join("\n")).toContain("API key verified and stored");
    expect(exitSpy).not.toHaveBeenCalled();
  });

  it("exits 1 when the backend rejects the key", async () => {
    mockedPerformApiKeyLogin.mockResolvedValue({ verdict: ApiKeyVerdict.Rejected });

    await loginCommand({ apiKey: "bad-key" });

    expect(errSpy.mock.calls.map((c) => String(c[0])).join("\n")).toContain("API key rejected");
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it("exits 1 when the backend cannot be reached to verify the key", async () => {
    mockedPerformApiKeyLogin.mockResolvedValue({ verdict: ApiKeyVerdict.Unreachable });

    await loginCommand({ apiKey: "key-1" });

    expect(errSpy.mock.calls.map((c) => String(c[0])).join("\n")).toContain("Could not reach Muggle AI");
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it("reads the key from standard input with --api-key-stdin", async () => {
    mockedPerformApiKeyLogin.mockResolvedValue({ verdict: ApiKeyVerdict.Accepted, apiKeyFilePath: "/k.json" });
    const stdinSpy = vi
      .spyOn(process.stdin, Symbol.asyncIterator)
      .mockImplementation(async function* () {
        yield Buffer.from("piped-key\n");
      } as never);

    await loginCommand({ apiKeyStdin: true });

    expect(mockedPerformApiKeyLogin).toHaveBeenCalledWith("piped-key");
    stdinSpy.mockRestore();
  });

  it("exits 1 without calling the backend when the key is empty", async () => {
    await loginCommand({ apiKey: "   " });

    expect(mockedPerformApiKeyLogin).not.toHaveBeenCalled();
    expect(exitSpy).toHaveBeenCalledWith(1);
  });
});

describe("logoutCommand with MUGGLE_API_KEY set", () => {
  let logSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    logSpy = vi.spyOn(console, "log").mockImplementation(() => undefined);
  });

  afterEach(() => logSpy.mockRestore());

  it("warns that the environment key still signs requests", async () => {
    mockedResolveApiKey.mockReturnValue({ apiKey: "k", source: CredentialSource.ApiKeyEnv });

    await logoutCommand();

    expect(logSpy.mock.calls.map((c) => String(c[0])).join("\n")).toContain("MUGGLE_API_KEY is still set");
  });
});

describe("statusCommand with an API key", () => {
  let logSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    logSpy = vi.spyOn(console, "log").mockImplementation(() => undefined);
  });

  afterEach(() => logSpy.mockRestore());

  it("prints the API-key credential source and the local-run limit", async () => {
    mockedResolveEffectiveAuthStatus.mockResolvedValue({
      authenticated: true,
      credentialSource: CredentialSource.ApiKeyEnv,
      isVerified: true,
      isApiKeyRejected: false,
    });
    mockedHasApiKey.mockReturnValue(false);

    await statusCommand();

    const out = logSpy.mock.calls.map((c) => String(c[0])).join("\n");
    expect(out).toContain("Credential source: api-key-env");
    expect(out).toContain("Local browser runs need 'muggle login'");
  });

  it("explains a rejected key", async () => {
    mockedResolveEffectiveAuthStatus.mockResolvedValue({
      authenticated: false,
      credentialSource: CredentialSource.ApiKeyFile,
      isVerified: false,
      isApiKeyRejected: true,
    });

    await statusCommand();

    expect(logSpy.mock.calls.map((c) => String(c[0])).join("\n")).toContain("was rejected");
  });
});
