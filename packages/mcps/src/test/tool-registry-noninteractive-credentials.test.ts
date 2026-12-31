/**
 * An execute call whose launch carries no interactive field, or any value but true, never asks the person: no secret
 * entry page, no host form, whatever the run waits for. Its report carries the credential line the calling agent acts
 * on. Only an explicit interactive opt-in, as muggle-browser-task passes, returns at the wait with the request.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  InputRequestKindEnum,
  UserHandoverOutcomeEnum,
  UserHandoverStateEnum,
} from "../mcp/local/services/studio-user-handover-types.js";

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

const { mockExecuteTestGeneration, mockExecuteReplay, mockGetRunResult, mockOpenSecretEntryAsync } = vi.hoisted(() => ({
  mockExecuteTestGeneration: vi.fn(),
  mockExecuteReplay: vi.fn(),
  mockGetRunResult: vi.fn(),
  mockOpenSecretEntryAsync: vi.fn(),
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
    listRunResults: vi.fn(),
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

vi.mock("../mcp/local/services/input-request/input-request-secret-entry.js", () => ({
  openInputRequestSecretEntryAsync: mockOpenSecretEntryAsync,
}));

vi.mock("../mcp/local/services/mcp-temp-dir.js", () => ({
  ensureMcpTempDirAsync: async () => "/muggle-temp",
}));

vi.mock("../mcp/local/services/run-answer/run-secret-entries.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../mcp/local/services/run-answer/run-secret-entries.js")>()),
  listSecretEntryMetadata: () => [],
}));

import { getTool } from "../mcp/tools/local/tool-registry.js";

const RUN_ID = "66666666-6666-4666-8666-666666666666";
const CARD_HANDOVER_ID = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const WAITING_CARD_HANDOVER = {
  state: UserHandoverStateEnum.Waiting,
  instruction: "Enter the card for the booking",
  stepNumber: 5,
  startedAt: "2026-12-12T10:00:00.000Z",
  handoverId: CARD_HANDOVER_ID,
  inputRequest: { kind: InputRequestKindEnum.PaymentCard, prompt: "Card to pay the booking", site: "golfnow.com" },
};
const NOT_INTERACTIVE_CARD_HANDOVER = {
  ...WAITING_CARD_HANDOVER,
  state: UserHandoverStateEnum.Ended,
  outcome: UserHandoverOutcomeEnum.NotInteractive,
};
const STORED_RUN = {
  id: RUN_ID,
  runType: "generation",
  status: "passed",
  localUrl: "http://localhost:3999",
  productionUrl: "https://golfnow.com",
  localExecutionContext: {},
  createdAt: "2026-12-12T10:00:00.000Z",
  updatedAt: "2026-12-12T10:05:00.000Z",
};

const GENERATION_INPUT = {
  testCase: {
    id: "33333333-3333-4333-8333-333333333333",
    projectId: "11111111-1111-4111-8111-111111111111",
    useCaseId: "22222222-2222-4222-8222-222222222222",
    title: "Book a tee time",
    description: "Book the earliest tee time, stop before payment",
    goal: "Card entered, booking not submitted",
    expectedResult: "Card entered",
    url: "https://golfnow.com",
  },
  localUrl: "http://localhost:3999",
  cwd: "/work/repo",
};

const REPLAY_INPUT = {
  testScript: {
    id: "44444444-4444-4444-8444-444444444444",
    name: "Book a tee time",
    testCaseId: "33333333-3333-4333-8333-333333333333",
    actionScriptId: "55555555-5555-4555-8555-555555555555",
    projectId: "11111111-1111-4111-8111-111111111111",
    useCaseId: "22222222-2222-4222-8222-222222222222",
  },
  actionScript: [],
  testCaseDescription: "Book the earliest tee time, stop before payment",
  localUrl: "http://localhost:3999",
  cwd: "/work/repo",
};

type HandoverRecord = Record<string, unknown>;
type ExecuteParams = { onUserHandover?: (userHandover: HandoverRecord, runId: string) => void };

const runThroughHandovers = (handoverRecords: HandoverRecord[]) => async (executeParams: ExecuteParams) => {
  for (const handoverRecord of handoverRecords) executeParams.onUserHandover?.(handoverRecord, RUN_ID);
  return { id: RUN_ID, testScriptId: "ts-1", status: "failed", executionTimeMs: 10 };
};

beforeEach(() => {
  vi.clearAllMocks();
  mockOpenSecretEntryAsync.mockResolvedValue({ entryUrl: "http://127.0.0.1:53121/#entry", isBrowserOpened: true });
  mockGetRunResult.mockReturnValue({ ...STORED_RUN, status: "failed", userHandover: NOT_INTERACTIVE_CARD_HANDOVER });
});

describe("an execute call with no interactive opt-in", () => {
  it("never opens the secret entry page or a host form at a card step, and reports the missing card", async () => {
    mockExecuteTestGeneration.mockImplementation(runThroughHandovers([NOT_INTERACTIVE_CARD_HANDOVER]));
    const requestHostForm = vi.fn();

    const toolResult = await getTool("muggle-local-execute-test-generation")!.execute({
      input: GENERATION_INPUT,
      correlationId: "c1",
      requestHostForm: requestHostForm,
    });

    expect(mockExecuteTestGeneration).toHaveBeenCalledWith(expect.objectContaining({ isInteractive: undefined }));
    expect(mockOpenSecretEntryAsync).not.toHaveBeenCalled();
    expect(requestHostForm).not.toHaveBeenCalled();
    expect(toolResult.isError).toBe(true);
    expect(toolResult.content).toContain(
      "**Credentials:** Step 5 needs a payment card for golfnow.com: no card was given (needs_account).",
    );
  });

  it("blocks for the run's end and opens nothing even when an older Studio still reports a waiting account request", async () => {
    const accountHandover = {
      ...WAITING_CARD_HANDOVER,
      stepNumber: 2,
      handoverId: "a1b2c3d4-0000-4000-8000-000000000002",
      inputRequest: { kind: InputRequestKindEnum.Account, prompt: "Sign in to GolfNow", site: "golfnow.com" },
    };
    mockExecuteReplay.mockImplementation(runThroughHandovers([accountHandover, WAITING_CARD_HANDOVER]));

    const toolResult = await getTool("muggle-local-execute-replay")!.execute({ input: REPLAY_INPUT, correlationId: "c2" });

    expect(mockOpenSecretEntryAsync).not.toHaveBeenCalled();
    expect(toolResult.content).toContain("## Test Replay Failed");
  });

  it("reads a malformed interactive value as off instead of refusing the call", async () => {
    mockExecuteTestGeneration.mockImplementation(runThroughHandovers([WAITING_CARD_HANDOVER]));
    const requestHostForm = vi.fn();

    const toolResult = await getTool("muggle-local-execute-test-generation")!.execute({
      input: { ...GENERATION_INPUT, interactive: "true" },
      correlationId: "c3",
      requestHostForm: requestHostForm,
    });

    expect(mockExecuteTestGeneration).toHaveBeenCalledWith(expect.objectContaining({ isInteractive: undefined }));
    expect(mockOpenSecretEntryAsync).not.toHaveBeenCalled();
    expect(requestHostForm).not.toHaveBeenCalled();
    expect(toolResult.content).toContain("## Test Generation Failed");
  });

  it("reports the site's rejection of the account it was given from Studio's summary", async () => {
    mockExecuteReplay.mockImplementation(runThroughHandovers([]));
    mockGetRunResult.mockReturnValue({
      ...STORED_RUN,
      runType: "replay",
      status: "failed",
      studioReturnedResult: {
        status: "goal_unachievable",
        summaryStep: {
          structuredSummary: {
            status: "goal_unachievable",
            failure: { reason: { text: "golfnow.com said \"Incorrect password\"", type: "invalid_credentials" } },
          },
        },
      },
    });

    const toolResult = await getTool("muggle-local-execute-replay")!.execute({ input: REPLAY_INPUT, correlationId: "c4" });

    expect(toolResult.content).toContain(
      '**Credentials:** The site rejected the account given (invalid_credentials). golfnow.com said "Incorrect password". Fix the account attached to the project',
    );
  });
});

describe("an execute call with the explicit interactive opt-in", () => {
  it("returns at the wait with the request, opening Muggle Works' secret entry for the card", async () => {
    mockExecuteTestGeneration.mockImplementation((executeParams: ExecuteParams) => {
      executeParams.onUserHandover?.(WAITING_CARD_HANDOVER, RUN_ID);
      return new Promise(() => undefined);
    });
    mockGetRunResult.mockReturnValue({ ...STORED_RUN, status: "running", userHandover: WAITING_CARD_HANDOVER });
    mockOpenSecretEntryAsync.mockResolvedValue({ entryUrl: "http://127.0.0.1:53121/#entry", isBrowserOpened: true });

    const toolResult = await getTool("muggle-local-execute-test-generation")!.execute({
      input: { ...GENERATION_INPUT, interactive: true },
      correlationId: "c5",
    });

    expect(mockExecuteTestGeneration).toHaveBeenCalledWith(expect.objectContaining({ isInteractive: true }));
    expect(mockOpenSecretEntryAsync).toHaveBeenCalledTimes(1);
    expect(toolResult.content).toContain("Muggle Works opened its secret entry in the person's browser");
  });
});
