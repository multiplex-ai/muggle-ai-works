/**
 * A Studio that exits cleanly before writing its generated script (its window closed mid-run) fails the run with a
 * reason naming the early exit and the run's measured duration, and every run removes its mutations file on the way out.
 */
import { EventEmitter } from "node:events";
import * as fs from "fs/promises";
import * as os from "node:os";
import * as path from "path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const RUN_ID = "55555555-5555-4555-8555-555555555555";
const STUDIO_RUN_DURATION_MS = 20;

const harness = vi.hoisted(() => ({ dataDir: "", spawnedArgs: [] as string[][], spawnedChildren: [] as unknown[] }));

vi.mock("../shared/config.js", () => ({
  getConfig: () => ({ logLevel: "silent", localQa: { dataDir: harness.dataDir } }),
  getElectronAppDir: () => "/fake/electron",
  getElectronAppVersion: () => "0.0.0",
  resolveElectronAppPathOrNull: () => "/fake/electron/MuggleAI.exe",
}));

vi.mock("../shared/logger.js", () => {
  const noop = () => undefined;
  const fakeLogger = { info: noop, warn: noop, error: noop, debug: noop, child: () => fakeLogger };
  return { getLogger: () => fakeLogger, createChildLogger: () => fakeLogger, resetLogger: noop };
});

// The service reads its own package.json for version metadata; point it at a stub in the test's data dir.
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
  spawn: (_command: string, spawnArgs: string[]) => {
    const child = new FakeStudioProcess();
    harness.spawnedArgs.push(spawnArgs);
    harness.spawnedChildren.push(child);
    return child;
  },
}));

// The machine's own local safe stays out of the run under test.
vi.mock("../mcp/local/services/run-answer/run-secret-entries.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../mcp/local/services/run-answer/run-secret-entries.js")>()),
  listSecretEntryMetadata: () => [],
}));

import { executeReplay, executeTestGeneration } from "../mcp/local/services/execution-service.js";

const MUTATIONS = ["Use the seeded buyer account"];

const startGeneration = () =>
  executeTestGeneration({
    testCase: {
      id: "tc-1",
      projectId: "proj-1",
      useCaseId: "uc-1",
      title: "Register a new account",
      description: "Register with a new address",
      goal: "Account is created",
      expectedResult: "Welcome page",
      url: "https://app.example.com",
    } as never,
    localUrl: "http://localhost:3000",
    cwd: "/repo",
    timeoutMs: 60_000,
    mutations: MUTATIONS,
  });

const startReplay = () =>
  executeReplay({
    testScript: {
      id: "ts-1",
      name: "Checkout",
      testCaseId: "tc-1",
      projectId: "proj-1",
      useCaseId: "uc-1",
      url: "https://app.example.com",
      actionScriptId: "as-1",
    } as never,
    actionScript: [],
    testCaseDescription: "Check out as the seeded buyer",
    localUrl: "http://localhost:3000",
    cwd: "/repo",
    timeoutMs: 60_000,
    mutations: MUTATIONS,
  });

/** Lets the Studio run for a measurable time, then exits it with `exitCode`; returns the mutations file it was handed. */
const exitStudioAsync = async (exitCode: number): Promise<string> => {
  await vi.waitFor(() => expect(harness.spawnedChildren).toHaveLength(1));
  const mutationsFilePath = harness.spawnedArgs[0][2];
  await fs.access(mutationsFilePath);
  await new Promise((resolve) => setTimeout(resolve, STUDIO_RUN_DURATION_MS));
  (harness.spawnedChildren[0] as FakeStudioProcess).exit(exitCode);
  return mutationsFilePath;
};

const isFilePresentAsync = async (filePath: string): Promise<boolean> =>
  fs.access(filePath).then(
    () => true,
    () => false,
  );

beforeEach(async () => {
  harness.dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "muggle-studio-early-exit-"));
  await fs.mkdir(path.join(harness.dataDir, "pkg"), { recursive: true });
  await fs.writeFile(
    path.join(harness.dataDir, "pkg", "package.json"),
    JSON.stringify({ name: "@muggleai/works", version: "0.0.0", muggleConfig: { electronAppVersion: "0.0.0" } }),
  );
  harness.spawnedArgs = [];
  harness.spawnedChildren = [];
});

afterEach(async () => {
  await fs.rm(harness.dataDir, { recursive: true, force: true });
});

describe("a Studio that exits cleanly before writing its generated script", () => {
  it("fails the generation with the early-exit reason and its measured duration", async () => {
    const runPromise = startGeneration();
    await exitStudioAsync(0);
    const runOutcome = await runPromise;

    expect(runOutcome.status).toBe("failed");
    expect(runOutcome.errorMessage).toContain(
      "Studio exited (code 0) before writing a generated script — was the window closed?",
    );
    expect(runOutcome.errorMessage).not.toContain("ENOENT");
    expect(runOutcome.executionTimeMs).toBeGreaterThan(0);
  });
});

describe("a run's mutations file", () => {
  it("is removed when a generation ends", async () => {
    const runPromise = startGeneration();
    const mutationsFilePath = await exitStudioAsync(1);
    await runPromise;

    expect(await isFilePresentAsync(mutationsFilePath)).toBe(false);
  });

  it("is removed when a replay ends", async () => {
    const runPromise = startReplay();
    const mutationsFilePath = await exitStudioAsync(1);
    await runPromise;

    expect(await isFilePresentAsync(mutationsFilePath)).toBe(false);
  });
});
