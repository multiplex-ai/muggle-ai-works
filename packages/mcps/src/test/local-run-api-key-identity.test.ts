/**
 * A local run on a machine whose only credential is an API key hands Studio the key owner's identity, with no
 * user token, and stops before Studio starts when the backend rejects the key.
 */
import { EventEmitter } from "node:events";
import * as fs from "fs/promises";
import * as os from "node:os";
import * as path from "path";

import axios, { AxiosError, type AxiosResponse } from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const RUN_ID = "88888888-8888-4888-8888-888888888888";
const PROMPT_SERVICE_BASE_URL = "https://prompt.example.test";
const KEY_OWNER_ID = "auth0|key-owner";
const KEY_OWNER_EMAIL = "key-owner@example.com";

const harness = vi.hoisted(() => ({
  dataDir: "",
  spawnedArgs: [] as string[][],
  spawnedChildren: [] as unknown[],
}));

vi.mock("../shared/config.js", () => ({
  getConfig: () => ({
    logLevel: "silent",
    localQa: { dataDir: harness.dataDir },
    e2e: { promptServiceBaseUrl: PROMPT_SERVICE_BASE_URL },
  }),
  getElectronAppDir: () => "/fake/electron",
  getElectronAppVersion: () => "0.0.0",
  resolveElectronAppPathOrNull: () => "/fake/electron/MuggleAI.exe",
}));

vi.mock("../shared/data-dir.js", () => ({ getDataDir: () => harness.dataDir }));

vi.mock("../shared/logger.js", () => {
  const noop = () => undefined;
  const fakeLogger = { info: noop, warn: noop, error: noop, debug: noop, child: () => fakeLogger };
  return { getLogger: () => fakeLogger, createChildLogger: () => fakeLogger, resetLogger: noop };
});

vi.mock("../shared/auth.js", () => ({ getCallerCredentialsAsync: async () => ({ apiKey: "test-key" }) }));

vi.mock("../mcp/e2e/upstream-client.js", () => ({
  getPromptServiceClient: () => ({
    execute: async () => ({ statusCode: 200, data: {}, headers: {} }),
  }),
}));

vi.mock("node:url", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:url")>();
  return {
    ...actual,
    fileURLToPath: (url: string | URL) =>
      String(url).includes("execution-service")
        ? path.join(harness.dataDir, "pkg", "dist", "mcp", "execution-service.js")
        : actual.fileURLToPath(url),
  };
});

vi.mock("../shared/llm-env-service.js", () => ({
  applyLlmEnvOverrides: (env: NodeJS.ProcessEnv) => ({ env: env, appliedNames: [] }),
}));

vi.mock("../mcp/local/services/local-execution-lock.js", () => ({
  acquireLocalExecutionLock: async () => ({ release: async () => undefined }),
}));

// No OAuth session exists: the API key is the machine's only credential.
vi.mock("../mcp/local/services/index.js", () => ({
  getAuthService: () => ({
    getRenewedAuthStatus: async () => ({ authenticated: false }),
    loadStoredAuth: () => null,
  }),
  getRunResultStorageService: () => ({
    createRunResult: () => ({ id: RUN_ID }),
    createTestScript: () => ({ id: "local-ts-1" }),
    updateRunResult: vi.fn(),
    updateTestScript: vi.fn(),
  }),
  getStorageService: () => ({ getSessionsDir: () => path.join(harness.dataDir, "sessions") }),
}));

class FakeStudioProcess extends EventEmitter {
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  kill = vi.fn(() => true);

  exit(code: number): void {
    this.emit("close", code, null);
  }
}

vi.mock("child_process", () => ({
  spawn: (_command: string, spawnArgs: string[]) => {
    const child = new FakeStudioProcess();
    harness.spawnedArgs.push(spawnArgs);
    harness.spawnedChildren.push(child);
    return child;
  },
}));

import { executeReplay } from "../mcp/local/services/execution-service.js";
import { API_KEY_REJECTED_LOCAL_RUN_MESSAGE, MUGGLE_API_KEY_ENV_VAR } from "../shared/credential-source-constants.js";

let apiKeyCounter = 0;

const startReplay = () =>
  executeReplay({
    testScript: {
      id: "ts-1",
      name: "Greet the visitor",
      testCaseId: "tc-1",
      projectId: "proj-1",
      useCaseId: "uc-1",
      url: "https://app.example.com",
      actionScriptId: "as-1",
    } as never,
    actionScript: [],
    testCaseDescription: "Fill the greeting form",
    localUrl: "http://localhost:3000",
    cwd: "/repo",
    timeoutMs: 60_000,
  });

/** Reads the auth file and action script Studio was spawned with, then exits Studio with code 1. */
const readSpawnedFilesThenExitAsync = async (): Promise<{ authContent: Record<string, unknown>; actionScriptText: string }> => {
  await vi.waitFor(() => expect(harness.spawnedChildren).toHaveLength(1));
  const [, scriptFilePath, , authFilePath] = harness.spawnedArgs[0];
  const authContent = JSON.parse(await fs.readFile(authFilePath, "utf-8")) as Record<string, unknown>;
  const actionScriptText = await fs.readFile(scriptFilePath, "utf-8");
  (harness.spawnedChildren[0] as FakeStudioProcess).exit(1);
  return { authContent: authContent, actionScriptText: actionScriptText };
};

beforeEach(async () => {
  harness.dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "muggle-api-key-local-run-"));
  await fs.mkdir(path.join(harness.dataDir, "pkg"), { recursive: true });
  await fs.writeFile(
    path.join(harness.dataDir, "pkg", "package.json"),
    JSON.stringify({ name: "@muggleai/works", version: "0.0.0", muggleConfig: { electronAppVersion: "0.0.0" } }),
  );
  harness.spawnedArgs = [];
  harness.spawnedChildren = [];
  apiKeyCounter += 1;
  vi.stubEnv(MUGGLE_API_KEY_ENV_VAR, `local-run-key-${apiKeyCounter}`);
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await fs.rm(harness.dataDir, { recursive: true, force: true });
});

describe("a local replay with only an API key", () => {
  it("hands Studio the key owner's identity and no user token", async () => {
    const accountLookup = vi.spyOn(axios, "get").mockResolvedValue({
      status: 200,
      data: { profile: { auth0UserId: KEY_OWNER_ID, email: KEY_OWNER_EMAIL } },
    });

    const runPromise = startReplay();
    const { authContent, actionScriptText } = await readSpawnedFilesThenExitAsync();
    await runPromise;

    expect(authContent).toEqual({ accessToken: "", email: KEY_OWNER_EMAIL, userId: KEY_OWNER_ID });
    expect(actionScriptText).toContain(KEY_OWNER_ID);
    expect(accountLookup).toHaveBeenCalledTimes(1);
  });

  it("stops before Studio starts when the backend rejects the key", async () => {
    vi.spyOn(axios, "get").mockRejectedValue(
      new AxiosError("unauthorized", "ERR_BAD_REQUEST", undefined, undefined, { status: 401 } as AxiosResponse),
    );

    await expect(startReplay()).rejects.toThrow(API_KEY_REJECTED_LOCAL_RUN_MESSAGE);
    expect(harness.spawnedChildren).toHaveLength(0);
  });
});
