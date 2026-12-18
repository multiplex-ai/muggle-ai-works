/** A local replay of a test case the backend says cannot be replayed generates its script instead. */

import { beforeEach, describe, expect, it, vi } from "vitest";

import { RegeneratesEachRunReason } from "../mcp/local/services/regenerates-each-run-types.js";
import { REGENERATES_EACH_RUN_EXPLANATIONS } from "../mcp/local/services/regenerates-each-run-constants.js";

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

const { mockExecuteTestGeneration, mockExecuteReplay, mockFindRegeneratingTestCase } = vi.hoisted(() => ({
  mockExecuteTestGeneration: vi.fn(),
  mockExecuteReplay: vi.fn(),
  mockFindRegeneratingTestCase: vi.fn(),
}));

vi.mock("../mcp/local/services/index.js", async () => {
  const { REGENERATES_EACH_RUN_EXPLANATIONS: explanations } = await import(
    "../mcp/local/services/regenerates-each-run-constants.js"
  );
  return {
    cancelExecution: vi.fn(),
    collectBugReportClientContext: vi.fn(),
    executeReplay: mockExecuteReplay,
    executeTestGeneration: mockExecuteTestGeneration,
    findRegeneratingTestCaseAsync: mockFindRegeneratingTestCase,
    findRunCheckoutRefusal: async () => null,
    getAuthService: () => ({ getAuthStatus: () => ({ authenticated: true }) }),
    getStorageService: () => ({ getDataDir: () => "/tmp", getSessionsDir: () => "/tmp" }),
    getRunResultStorageService: () => ({ getRunResult: vi.fn(), getTestScript: vi.fn() }),
    recordTelemetryEvent: vi.fn(),
    REGENERATES_EACH_RUN_EXPLANATIONS: explanations,
  };
});

vi.mock("../mcp/local/services/local-url-probe.js", () => ({
  findUnreachableLocalUrlAsync: async () => null,
}));

vi.mock("../mcp/local/services/run-stack-gate.js", () => ({
  findRunStackRefusal: async () => null,
  findStackChangedDuringRun: async () => null,
  readServedStack: async () => [],
  recordServedStack: () => undefined,
  runUnderStackLease: async (params: { execute: () => Promise<unknown> }) => await params.execute(),
}));

import { getTool } from "../mcp/tools/local/tool-registry.js";

const PROJECT_ID = "11111111-1111-4111-8111-111111111111";
const USE_CASE_ID = "22222222-2222-4222-8222-222222222222";
const TEST_CASE_ID = "33333333-3333-4333-8333-333333333333";
const PASSED_RUN = { id: "run-1", testScriptId: "ts-new", status: "passed", executionTimeMs: 10 };

const REGISTRATION_TEST_CASE = {
  id: TEST_CASE_ID,
  projectId: PROJECT_ID,
  useCaseId: USE_CASE_ID,
  title: "Owner registers",
  description: "Sign up with a freshly generated managed profile",
  goal: "The account is created",
  expectedResult: "Dashboard",
  url: "https://app.example.com",
};

const REPLAY_INPUT = {
  testScript: {
    id: "44444444-4444-4444-8444-444444444444",
    name: "Owner registers",
    testCaseId: TEST_CASE_ID,
    actionScriptId: "55555555-5555-4555-8555-555555555555",
    projectId: PROJECT_ID,
    useCaseId: USE_CASE_ID,
    runSettingsId: "rs-local",
  },
  actionScript: [],
  testCaseDescription: "Sign up with a freshly generated managed profile",
  localUrl: "http://localhost:3999",
  cwd: "/work/repo",
  freshSession: true,
  lightMode: true,
};

const replayAsync = () =>
  getTool("muggle-local-execute-replay")!.execute({ input: REPLAY_INPUT, correlationId: "c1" });

describe("muggle-local-execute-replay for a test case that regenerates each run", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockExecuteTestGeneration.mockResolvedValue(PASSED_RUN);
    mockExecuteReplay.mockResolvedValue(PASSED_RUN);
  });

  it("generates a test case that starts from a fresh account instead of replaying its recording", async () => {
    mockFindRegeneratingTestCase.mockResolvedValue({
      testCase: REGISTRATION_TEST_CASE,
      regeneratesEachRunReason: RegeneratesEachRunReason.StartsFromFreshAccount,
    });

    const result = await replayAsync();

    expect(mockFindRegeneratingTestCase).toHaveBeenCalledWith({ testCaseId: TEST_CASE_ID, correlationId: "c1" });
    expect(mockExecuteReplay).not.toHaveBeenCalled();
    expect(mockExecuteTestGeneration).toHaveBeenCalledWith(
      expect.objectContaining({
        testCase: REGISTRATION_TEST_CASE,
        localUrl: "http://localhost:3999",
        freshSession: true,
        runSettingsId: "rs-local",
        isLightMode: true,
      }),
    );
    expect(result.content).toContain(
      `**Run method:** generation — ${REGENERATES_EACH_RUN_EXPLANATIONS[RegeneratesEachRunReason.StartsFromFreshAccount]}`,
    );
    expect(result.isError).toBe(false);
  });

  it("replays a test case the backend lets replay", async () => {
    mockFindRegeneratingTestCase.mockResolvedValue(null);

    const result = await replayAsync();

    expect(mockExecuteTestGeneration).not.toHaveBeenCalled();
    expect(mockExecuteReplay).toHaveBeenCalledWith(expect.objectContaining({ actionScript: [] }));
    expect(result.content).not.toContain("**Run method:**");
  });
});
