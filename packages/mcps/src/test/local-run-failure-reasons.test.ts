/**
 * Tests for what the local execute tools tell the agent when a run cannot start or ends without passing.
 *
 * A dev server that was down used to surface only as the runner's raw exit output; an out-of-credit run's
 * own result carried neither its verdict nor the top-up; a run with no dashboard record said nothing.
 */

import * as net from "node:net";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../shared/config.js", () => ({
  getConfig: () => ({
    logLevel: "silent",
    serverName: "test",
    serverVersion: "0.0.0",
    e2e: {
      promptServiceBaseUrl: "http://test.invalid",
      requestTimeoutMs: 1000,
      workflowTimeoutMs: 1000,
    },
  }),
  getDashboardBaseUrl: () => "https://staging.muggle-ai.com/muggleTestV0/dashboard/projects",
}));

vi.mock("../shared/logger.js", () => {
  const noop = () => undefined;
  const fakeLogger = { info: noop, warn: noop, error: noop, debug: noop, verbose: noop, silly: noop, child: () => fakeLogger };
  return { getLogger: () => fakeLogger, createChildLogger: () => fakeLogger, resetLogger: noop };
});

const { mockExecuteTestGeneration, mockGetRunResult, mockResolveLlmSourceStatus } = vi.hoisted(() => ({
  mockExecuteTestGeneration: vi.fn(),
  mockGetRunResult: vi.fn(),
  mockResolveLlmSourceStatus: vi.fn(),
}));

vi.mock("../mcp/local/services/index.js", () => ({
  cancelExecution: vi.fn(),
  findRegeneratingTestCaseAsync: async () => null,
  executeReplay: vi.fn(),
  executeTestGeneration: mockExecuteTestGeneration,
  findRunCheckoutRefusal: async () => null,
  getAuthService: () => ({ getAuthStatus: () => ({ authenticated: true }) }),
  getStorageService: () => ({ getDataDir: () => "/tmp", getSessionsDir: () => "/tmp" }),
  getRunResultStorageService: () => ({ getRunResult: mockGetRunResult, getTestScript: vi.fn() }),
}));

vi.mock("../shared/llm-source/llm-source-service.js", () => ({
  resolveLlmSourceStatus: mockResolveLlmSourceStatus,
}));

vi.mock("../mcp/local/services/run-stack-gate.js", () => ({
  findRunStackRefusal: async () => null,
  findStackChangedDuringRun: async () => null,
  readServedStack: async () => [],
  recordServedStack: () => undefined,
  runUnderStackLease: async (params: { execute: () => Promise<unknown> }) => await params.execute(),
}));

import { LlmSource } from "../shared/llm-source/llm-source-types.js";
import { getTool } from "../mcp/tools/local/tool-registry.js";

const PROJECT_ID = "11111111-1111-4111-8111-111111111111";
const RUN_ID = "run-1";

let listeningServer: net.Server | undefined;

async function listenOnFreePortAsync(): Promise<number> {
  listeningServer = net.createServer((socket) => socket.end());
  await new Promise<void>((resolve) => listeningServer!.listen(0, "127.0.0.1", () => resolve()));
  return (listeningServer.address() as net.AddressInfo).port;
}

async function findClosedPortAsync(): Promise<number> {
  const probeServer = net.createServer();
  await new Promise<void>((resolve) => probeServer.listen(0, "127.0.0.1", () => resolve()));
  const closedPort = (probeServer.address() as net.AddressInfo).port;
  await new Promise<void>((resolve) => probeServer.close(() => resolve()));
  return closedPort;
}

function buildGenerationInput(localUrl: string): Record<string, unknown> {
  return {
    testCase: {
      id: "33333333-3333-4333-8333-333333333333",
      projectId: PROJECT_ID,
      useCaseId: "22222222-2222-4222-8222-222222222222",
      title: "Checkout",
      description: "Buy one item",
      goal: "Order confirmed",
      expectedResult: "Confirmation page",
      url: "https://shop.example.com",
    },
    localUrl: localUrl,
    cwd: "/work/repo",
    showUi: false,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockResolveLlmSourceStatus.mockReturnValue({ source: LlmSource.MuggleCredit });
});

afterEach(async () => {
  if (listeningServer) {
    await new Promise<void>((resolve) => listeningServer!.close(() => resolve()));
    listeningServer = undefined;
  }
});

describe("a local run whose dev server is down", () => {
  it("is refused before the runner launches, naming the URL and the fix", async () => {
    const localUrl = `http://localhost:${await findClosedPortAsync()}`;

    const toolResult = await getTool("muggle-local-execute-test-generation")!.execute({
      input: buildGenerationInput(localUrl),
      correlationId: "c-1",
    });

    expect(toolResult.isError).toBe(true);
    expect(toolResult.content).toBe(`${localUrl} is not responding. Start your dev server, then run again.`);
    expect(mockExecuteTestGeneration).not.toHaveBeenCalled();
  });

  it("launches when the dev server accepts a connection", async () => {
    const localUrl = `http://127.0.0.1:${await listenOnFreePortAsync()}`;
    mockExecuteTestGeneration.mockResolvedValue({ id: RUN_ID, testScriptId: "ts-1", status: "passed", executionTimeMs: 5 });

    const toolResult = await getTool("muggle-local-execute-test-generation")!.execute({
      input: buildGenerationInput(localUrl),
      correlationId: "c-2",
    });

    expect(mockExecuteTestGeneration).toHaveBeenCalledTimes(1);
    expect(toolResult.isError).toBe(false);
  });
});

describe("a local run that ran out of credit", () => {
  it("reports the Studio verdict and the top-up in its own result, plus the model-source switch on Muggle credit", async () => {
    const localUrl = `http://127.0.0.1:${await listenOnFreePortAsync()}`;
    mockExecuteTestGeneration.mockResolvedValue({ id: RUN_ID, testScriptId: "ts-1", status: "failed", executionTimeMs: 5 });
    mockGetRunResult.mockReturnValue({
      id: RUN_ID,
      status: "failed",
      studioReturnedResult: { status: "insufficient_balance" },
    });

    const toolResult = await getTool("muggle-local-execute-test-generation")!.execute({
      input: buildGenerationInput(localUrl),
      correlationId: "c-3",
    });

    expect(toolResult.content).toContain("**Studio Verdict:** Insufficient Balance (insufficient_balance)");
    expect(toolResult.content).toContain("**Out of balance:**");
    expect(toolResult.content).toContain("owner `wallet` request");
    expect(toolResult.content).not.toContain("muggle-remote-wallet-topup");
    expect(toolResult.content).toContain("**Model source:**");
  });

  it("drops the model-source line when the user already runs on their own model", async () => {
    const localUrl = `http://127.0.0.1:${await listenOnFreePortAsync()}`;
    mockResolveLlmSourceStatus.mockReturnValue({ source: LlmSource.AnthropicApiKey });
    mockExecuteTestGeneration.mockResolvedValue({ id: RUN_ID, testScriptId: "ts-1", status: "failed", executionTimeMs: 5 });
    mockGetRunResult.mockReturnValue({ id: RUN_ID, status: "failed", studioReturnedResult: { status: "insufficient_balance" } });

    const toolResult = await getTool("muggle-local-execute-test-generation")!.execute({
      input: buildGenerationInput(localUrl),
      correlationId: "c-4",
    });

    expect(toolResult.content).toContain("**Out of balance:**");
    expect(toolResult.content).not.toContain("**Model source:**");
  });

  it("names no top-up on a run that failed for any other reason", async () => {
    const localUrl = `http://127.0.0.1:${await listenOnFreePortAsync()}`;
    mockExecuteTestGeneration.mockResolvedValue({ id: RUN_ID, testScriptId: "ts-1", status: "failed", executionTimeMs: 5 });
    mockGetRunResult.mockReturnValue({ id: RUN_ID, status: "failed", studioReturnedResult: { status: "bug_detected" } });

    const toolResult = await getTool("muggle-local-execute-test-generation")!.execute({
      input: buildGenerationInput(localUrl),
      correlationId: "c-5",
    });

    expect(toolResult.content).toContain("**Studio Verdict:** Bug Detected (bug_detected)");
    expect(toolResult.content).not.toContain("**Out of balance:**");
    expect(mockResolveLlmSourceStatus).not.toHaveBeenCalled();
  });
});

describe("a local run whose dashboard record could not be created", () => {
  it("says the run will not appear on the dashboard, and why", async () => {
    const localUrl = `http://127.0.0.1:${await listenOnFreePortAsync()}`;
    mockExecuteTestGeneration.mockResolvedValue({ id: RUN_ID, testScriptId: "ts-1", status: "passed", executionTimeMs: 5 });
    mockGetRunResult.mockReturnValue({
      id: RUN_ID,
      status: "passed",
      dashboardRecordFailure: "Upstream connection error: ECONNREFUSED",
    });

    const toolResult = await getTool("muggle-local-execute-test-generation")!.execute({
      input: buildGenerationInput(localUrl),
      correlationId: "c-6",
    });

    expect(toolResult.content).toContain(
      "**Dashboard:** this run will not appear on the dashboard — its cloud run record could not be created (Upstream connection error: ECONNREFUSED).",
    );
  });
});
