/**
 * `safeRefs` on a local run resolve at runner launch into `MUGGLE_SAFE_<FIELD>` variables in the spawned runner's
 * environment, and the launch log names the variables without their values.
 */
import { EventEmitter } from "node:events";
import * as fs from "fs/promises";
import * as os from "node:os";
import * as path from "path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const RUN_ID = "44444444-4444-4444-8444-444444444444";
const SENTINEL_VALUE = "sentinel-Zq7!value-never-leaks";

const harness = vi.hoisted(() => ({
  dataDir: "",
  spawnedEnvs: [] as NodeJS.ProcessEnv[],
  spawnedChildren: [] as unknown[],
  loggedCalls: [] as unknown[][],
}));

vi.mock("../shared/config.js", () => ({
  getConfig: () => ({ logLevel: "silent", localQa: { dataDir: harness.dataDir } }),
  getElectronAppDir: () => "/fake/electron",
  getElectronAppVersion: () => "0.0.0",
  resolveElectronAppPathOrNull: () => "/fake/electron/MuggleAI.exe",
}));

vi.mock("../shared/data-dir.js", () => ({ getDataDir: () => harness.dataDir }));

vi.mock("../shared/logger.js", () => {
  const record =
    (level: string) =>
    (...logArguments: unknown[]) => {
      harness.loggedCalls.push([level, ...logArguments]);
    };
  const recordingLogger = {
    info: record("info"),
    warn: record("warn"),
    error: record("error"),
    debug: record("debug"),
    child: () => recordingLogger,
  };
  return { getLogger: () => recordingLogger, createChildLogger: () => recordingLogger, resetLogger: () => undefined };
});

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

vi.mock("../mcp/local/services/index.js", () => ({
  getAuthService: () => ({
    getRenewedAuthStatus: async () => ({ authenticated: true, userId: "user-1" }),
    loadStoredAuth: () => ({ accessToken: "token", email: "user@example.com", userId: "user-1" }),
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
  spawn: (_command: string, _spawnArgs: string[], spawnOptions: { env: NodeJS.ProcessEnv }) => {
    const child = new FakeStudioProcess();
    harness.spawnedEnvs.push(spawnOptions.env);
    harness.spawnedChildren.push(child);
    return child;
  },
}));

import { executeTestGeneration } from "../mcp/local/services/execution-service.js";
import { putSecretSafeEntry, SecretSafeEntryKind } from "../mcp/local/services/secret-safe/index.js";

beforeEach(async () => {
  harness.dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "muggle-run-safe-refs-"));
  await fs.mkdir(path.join(harness.dataDir, "pkg"), { recursive: true });
  await fs.writeFile(
    path.join(harness.dataDir, "pkg", "package.json"),
    JSON.stringify({ name: "@muggleai/works", version: "0.0.0", muggleConfig: { electronAppVersion: "0.0.0" } }),
  );
  harness.spawnedEnvs = [];
  harness.spawnedChildren = [];
  harness.loggedCalls = [];
});

afterEach(async () => {
  await fs.rm(harness.dataDir, { recursive: true, force: true });
});

describe("safeRefs at runner launch", () => {
  it("sets MUGGLE_SAFE_<FIELD> in the runner env and logs only the variable names", async () => {
    const envPath = path.join(harness.dataDir, "app.env");
    await fs.writeFile(envPath, `LOGIN_PASSWORD=${SENTINEL_VALUE}\n`);
    putSecretSafeEntry({
      name: "devto_password",
      description: "dev.to password",
      kind: SecretSafeEntryKind.File,
      filePath: envPath,
      fileKey: "LOGIN_PASSWORD",
    });

    const runPromise = executeTestGeneration({
      testCase: {
        id: "tc-1",
        projectId: "proj-1",
        useCaseId: "uc-1",
        title: "Publish a post",
        description: "Sign in and publish",
        goal: "Post is live",
        expectedResult: "Post page",
        url: "https://dev.to",
      } as never,
      localUrl: "http://localhost:3000",
      cwd: "/repo",
      timeoutMs: 60_000,
      safeRefs: { login_password: "safe:devto_password" },
    });

    await vi.waitFor(() => expect(harness.spawnedChildren).toHaveLength(1));
    (harness.spawnedChildren[0] as FakeStudioProcess).exit(1);
    await runPromise;

    expect(harness.spawnedEnvs[0].MUGGLE_SAFE_LOGIN_PASSWORD).toBe(SENTINEL_VALUE);
    const spawnLog = harness.loggedCalls.find((logCall) => logCall[1] === "Spawning electron-app for local execution");
    expect(spawnLog?.[2]).toMatchObject({ safeEnvNames: ["MUGGLE_SAFE_LOGIN_PASSWORD"] });
    expect(JSON.stringify(harness.loggedCalls)).not.toContain(SENTINEL_VALUE);
  });

  it("fails the run before spawning when a ref names no safe entry", async () => {
    const runOutcome = await executeTestGeneration({
      testCase: {
        id: "tc-1",
        projectId: "proj-1",
        useCaseId: "uc-1",
        title: "Publish a post",
        description: "Sign in and publish",
        goal: "Post is live",
        expectedResult: "Post page",
        url: "https://dev.to",
      } as never,
      localUrl: "http://localhost:3000",
      cwd: "/repo",
      timeoutMs: 60_000,
      safeRefs: { login_password: "safe:absent" },
    }).catch((error: Error) => error);

    expect(harness.spawnedChildren).toHaveLength(0);
    expect(String(runOutcome instanceof Error ? runOutcome.message : JSON.stringify(runOutcome))).toContain("safe:absent");
  });
});
