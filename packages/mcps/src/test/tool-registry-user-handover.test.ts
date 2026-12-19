/**
 * The local tools around a handover to the person at the computer: the execute tools pass the handover time limit
 * on, send progress only to a call that asked for it, and report the outcome; the run-result tools show the wait.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

import { UserHandoverOutcomeEnum, UserHandoverStateEnum } from "../mcp/local/services/studio-user-handover-types.js";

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

const { mockExecuteTestGeneration, mockExecuteReplay, mockGetRunResult, mockListRunResults } = vi.hoisted(() => ({
  mockExecuteTestGeneration: vi.fn(),
  mockExecuteReplay: vi.fn(),
  mockGetRunResult: vi.fn(),
  mockListRunResults: vi.fn(),
}));

vi.mock("../shared/preferences-service.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../shared/preferences-service.js")>()),
  resolvePreferences: () => ({}),
}));

vi.mock("../mcp/local/services/index.js", () => ({
  cancelExecution: vi.fn(),
  findRegeneratingTestCaseAsync: async () => null,
  executeReplay: mockExecuteReplay,
  executeTestGeneration: mockExecuteTestGeneration,
  findRunCheckoutRefusal: async () => null,
  getAuthService: () => ({ getAuthStatus: () => ({ authenticated: true }) }),
  getStorageService: () => ({ getDataDir: () => "/tmp", getSessionsDir: () => "/tmp" }),
  getRunResultStorageService: () => ({
    getRunResult: mockGetRunResult,
    getTestScript: vi.fn(),
    listRunResults: mockListRunResults,
  }),
}));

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

import { executeTool, getTool } from "../mcp/tools/local/tool-registry.js";

const PROJECT_ID = "11111111-1111-4111-8111-111111111111";
const USE_CASE_ID = "22222222-2222-4222-8222-222222222222";
const TEST_CASE_ID = "33333333-3333-4333-8333-333333333333";
const RUN_ID = "66666666-6666-4666-8666-666666666666";
const INSTRUCTION = "Type the security code X texted you, then click Resume";
const WAITING_LINE = `Waiting for you in the Muggle Test window: ${INSTRUCTION}`;
const RESUMED_LINE = "Handover at step 3: Resumed after the person acted in the Muggle Test window";
const WAITING_HANDOVER = {
  state: UserHandoverStateEnum.Waiting,
  instruction: INSTRUCTION,
  stepNumber: 3,
  startedAt: "2026-12-07T10:00:00.000Z",
};
const RESUMED_HANDOVER = { ...WAITING_HANDOVER, state: UserHandoverStateEnum.Ended, outcome: UserHandoverOutcomeEnum.Resumed };
const STORED_RUN = {
  id: RUN_ID,
  runType: "generation",
  status: "passed",
  cloudTestCaseId: TEST_CASE_ID,
  projectId: PROJECT_ID,
  useCaseId: USE_CASE_ID,
  localUrl: "http://localhost:3999",
  productionUrl: "https://app.example.com",
  localExecutionContext: {},
  createdAt: "2026-12-07T10:00:00.000Z",
  updatedAt: "2026-12-07T10:05:00.000Z",
};

const GENERATION_INPUT = {
  testCase: {
    id: TEST_CASE_ID,
    projectId: PROJECT_ID,
    useCaseId: USE_CASE_ID,
    title: "Sign in by phone",
    description: "Sign in with the seeded phone number",
    goal: "Home timeline loads",
    expectedResult: "Home timeline",
    url: "https://app.example.com",
  },
  localUrl: "http://localhost:3999",
  cwd: "/work/repo",
};

const REPLAY_INPUT = {
  testScript: {
    id: "44444444-4444-4444-8444-444444444444",
    name: "Sign in by phone",
    testCaseId: TEST_CASE_ID,
    actionScriptId: "55555555-5555-4555-8555-555555555555",
    projectId: PROJECT_ID,
    useCaseId: USE_CASE_ID,
  },
  actionScript: [],
  testCaseDescription: "Sign in with the seeded phone number",
  localUrl: "http://localhost:3999",
  cwd: "/work/repo",
};

const runWithHandover = async (executeParams: { onUserHandover?: (userHandover: unknown) => void }) => {
  executeParams.onUserHandover?.(WAITING_HANDOVER);
  executeParams.onUserHandover?.(RESUMED_HANDOVER);
  return { id: RUN_ID, testScriptId: "ts-1", status: "passed", executionTimeMs: 10 };
};

beforeEach(() => {
  vi.clearAllMocks();
  mockExecuteTestGeneration.mockImplementation(runWithHandover);
  mockExecuteReplay.mockImplementation(runWithHandover);
  mockGetRunResult.mockReturnValue({ ...STORED_RUN, userHandover: RESUMED_HANDOVER });
});

describe("the execute tools around a handover", () => {
  it("sends a generation's progress updates to a call that asked for them, and reports the outcome", async () => {
    const reportProgress = vi.fn(async (_progressMessage: string) => undefined);

    const toolResult = await getTool("muggle-local-execute-test-generation")!.execute({
      input: { ...GENERATION_INPUT, userHandoverTimeoutSeconds: 600 },
      correlationId: "c1",
      reportProgress: reportProgress,
    });

    expect(mockExecuteTestGeneration).toHaveBeenCalledWith(expect.objectContaining({ userHandoverTimeoutSeconds: 600 }));
    expect(reportProgress.mock.calls).toEqual([[WAITING_LINE], [RESUMED_LINE]]);
    expect(toolResult.content).toContain(RESUMED_LINE);
  });

  it("sends a replay's progress updates to a call that asked for them", async () => {
    const reportProgress = vi.fn(async (_progressMessage: string) => undefined);

    const toolResult = await getTool("muggle-local-execute-replay")!.execute({
      input: { ...REPLAY_INPUT, userHandoverTimeoutSeconds: 60 },
      correlationId: "c2",
      reportProgress: reportProgress,
    });

    expect(mockExecuteReplay).toHaveBeenCalledWith(expect.objectContaining({ userHandoverTimeoutSeconds: 60 }));
    expect(reportProgress.mock.calls).toEqual([[WAITING_LINE], [RESUMED_LINE]]);
    expect(toolResult.content).toContain(RESUMED_LINE);
  });

  it("passes a caller's progress reporter through executeTool", async () => {
    const reportProgress = vi.fn(async (_progressMessage: string) => undefined);

    await executeTool("muggle-local-execute-test-generation", GENERATION_INPUT, "c5", reportProgress);

    expect(reportProgress.mock.calls).toEqual([[WAITING_LINE], [RESUMED_LINE]]);
  });

  it("sends nothing and fails nothing for a call that asked for no progress", async () => {
    const toolResult = await getTool("muggle-local-execute-replay")!.execute({ input: REPLAY_INPUT, correlationId: "c3" });

    const { onUserHandover } = mockExecuteReplay.mock.calls[0][0] as { onUserHandover: (...args: unknown[]) => void };
    expect(() => onUserHandover({ state: "waiting", instruction: "Type the code", stepNumber: 1, startedAt: "t" }, "run-1")).not.toThrow();
    expect(toolResult.isError).toBe(false);
  });

  it("adds no handover line for a run that had none", async () => {
    mockGetRunResult.mockReturnValue(STORED_RUN);

    const toolResult = await getTool("muggle-local-execute-test-generation")!.execute({
      input: GENERATION_INPUT,
      correlationId: "c4",
    });

    expect(toolResult.content).not.toContain("Handover");
    expect(toolResult.content).not.toContain("Waiting for you");
  });

  it("tells the agent an attended run may wait for the person", () => {
    for (const toolName of ["muggle-local-execute-test-generation", "muggle-local-execute-replay"]) {
      expect(getTool(toolName)!.description).toContain(
        "may ask the person to act in the Muggle Test window (e.g. type a code their phone received) and waits for them; the run time limit does not count that wait.",
      );
    }
  });
});

describe("the run-result tools around a handover", () => {
  it("show the waiting line while Studio waits for the person", async () => {
    const waitingRun = { ...STORED_RUN, status: "pending", userHandover: WAITING_HANDOVER };
    mockGetRunResult.mockReturnValue(waitingRun);
    mockListRunResults.mockReturnValue([waitingRun]);

    const runResultGet = await getTool("muggle-local-run-result-get")!.execute({ input: { runId: RUN_ID }, correlationId: "c5" });
    const runResultList = await getTool("muggle-local-run-result-list")!.execute({ input: {}, correlationId: "c6" });

    expect(runResultGet.content).toContain(WAITING_LINE);
    expect(runResultList.content).toContain(`- **${RUN_ID}** - generation - pending (0ms) - ${WAITING_LINE}`);
  });

  it("show the handover outcome after the wait", async () => {
    mockListRunResults.mockReturnValue([{ ...STORED_RUN, userHandover: RESUMED_HANDOVER }]);

    const runResultGet = await getTool("muggle-local-run-result-get")!.execute({ input: { runId: RUN_ID }, correlationId: "c7" });
    const runResultList = await getTool("muggle-local-run-result-list")!.execute({ input: {}, correlationId: "c8" });

    expect(runResultGet.content).toContain(RESUMED_LINE);
    expect(runResultGet.content).not.toContain("Waiting for you");
    expect(runResultList.content).toContain(RESUMED_LINE);
  });
});
