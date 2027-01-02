/**
 * A local generation or replay hands Studio the cloud run record it publishes its live steps to, beside the local
 * run id its session folder is keyed on, and runs exactly as before when that record could not be created.
 */
import { EventEmitter } from "node:events";
import * as fs from "fs/promises";
import * as os from "node:os";
import * as path from "path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";

const RUN_ID = "66666666-6666-4666-8666-666666666666";
const CLOUD_WORKFLOW_RUN_ID = "77777777-7777-4777-8777-777777777777";
const LOCAL_WORKFLOW_RUN_PATH = "/v1/protected/workflowRun/local";

const harness = vi.hoisted(() => ({
  dataDir: "",
  spawnedArgs: [] as string[][],
  spawnedChildren: [] as unknown[],
  upstreamExecute: vi.fn() as Mock,
  updateRunResult: vi.fn() as Mock,
}));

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

vi.mock("../shared/auth.js", () => ({ getCallerCredentialsAsync: async () => ({ bearerToken: "test-token" }) }));

vi.mock("../mcp/e2e/upstream-client.js", () => ({
  getPromptServiceClient: () => ({
    execute: (...upstreamArgs: unknown[]) => harness.upstreamExecute(...upstreamArgs),
  }),
}));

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
    updateRunResult: (...updateArgs: unknown[]) => harness.updateRunResult(...updateArgs),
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
  });

/** Reads the action script Studio was spawned with, then exits Studio with code 1. */
const readSpawnedActionParamsThenExitAsync = async (): Promise<Record<string, unknown>> => {
  await vi.waitFor(() => expect(harness.spawnedChildren).toHaveLength(1));
  const spawnedActionScript = JSON.parse(await fs.readFile(harness.spawnedArgs[0][1], "utf-8")) as {
    actionParams: Record<string, unknown>;
  };
  (harness.spawnedChildren[0] as FakeStudioProcess).exit(1);
  return spawnedActionScript.actionParams;
};

const upstreamPaths = () =>
  harness.upstreamExecute.mock.calls.map(([upstreamCall]) => (upstreamCall as { path: string }).path);

beforeEach(async () => {
  harness.dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "muggle-cloud-workflow-run-"));
  await fs.mkdir(path.join(harness.dataDir, "pkg"), { recursive: true });
  await fs.writeFile(
    path.join(harness.dataDir, "pkg", "package.json"),
    JSON.stringify({ name: "@muggleai/works", version: "0.0.0", muggleConfig: { electronAppVersion: "0.0.0" } }),
  );
  harness.spawnedArgs = [];
  harness.spawnedChildren = [];
  harness.updateRunResult = vi.fn();
  harness.upstreamExecute = vi.fn(async (upstreamCall: { path: string }) =>
    upstreamCall.path === LOCAL_WORKFLOW_RUN_PATH
      ? { statusCode: 201, data: { workflowRunId: CLOUD_WORKFLOW_RUN_ID, shortId: "R-1" }, headers: {} }
      : { statusCode: 200, data: { concluded: true }, headers: {} },
  );
});

afterEach(async () => {
  await fs.rm(harness.dataDir, { recursive: true, force: true });
});

describe.each([
  { runLabel: "generation", startRun: startGeneration },
  { runLabel: "replay", startRun: startReplay },
])("a local $runLabel", ({ startRun }) => {
  it("hands Studio the cloud run record beside the local run id, then concludes the record", async () => {
    const runPromise = startRun();
    const spawnedActionParams = await readSpawnedActionParamsThenExitAsync();
    await runPromise;

    expect(spawnedActionParams.cloudWorkflowRunId).toBe(CLOUD_WORKFLOW_RUN_ID);
    expect(spawnedActionParams.workflowRunId).toBe(RUN_ID);
    expect(harness.updateRunResult).not.toHaveBeenCalledWith(RUN_ID, expect.objectContaining({ dashboardRecordFailure: expect.anything() }));
    // Any Works process on the machine finds the run's live step trail from the local run id through this.
    expect(harness.updateRunResult).toHaveBeenCalledWith(
      RUN_ID,
      expect.objectContaining({ cloudWorkflowRunId: CLOUD_WORKFLOW_RUN_ID, launcherPid: process.pid }),
    );
    expect(upstreamPaths()).toEqual([
      LOCAL_WORKFLOW_RUN_PATH,
      `/v1/protected/workflowRun/${CLOUD_WORKFLOW_RUN_ID}/local/conclude`,
    ]);
  });

  it("runs without a cloud run record when it could not be created", async () => {
    harness.upstreamExecute = vi.fn(async () => {
      throw new Error("Upstream connection error: ECONNREFUSED");
    });

    const runPromise = startRun();
    const spawnedActionParams = await readSpawnedActionParamsThenExitAsync();
    const runOutcome = await runPromise;

    expect(spawnedActionParams).not.toHaveProperty("cloudWorkflowRunId");
    expect(spawnedActionParams.workflowRunId).toBe(RUN_ID);
    expect(runOutcome.status).toBe("failed");
    expect(upstreamPaths()).toEqual([LOCAL_WORKFLOW_RUN_PATH]);
    // The run report reads this to say the run will not appear on the dashboard, and why.
    expect(harness.updateRunResult).toHaveBeenCalledWith(
      RUN_ID,
      expect.objectContaining({ dashboardRecordFailure: "Upstream connection error: ECONNREFUSED" }),
    );
    expect(harness.updateRunResult).not.toHaveBeenCalledWith(
      RUN_ID,
      expect.objectContaining({ cloudWorkflowRunId: expect.anything() }),
    );
  });
});
