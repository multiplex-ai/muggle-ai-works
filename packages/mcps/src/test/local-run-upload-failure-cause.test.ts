/**
 * Tests that a failed local run's upload carries the summary step the backend resolves its failure cause from.
 */

import { describe, expect, it, vi } from "vitest";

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
}));

vi.mock("../shared/logger.js", () => {
  const noop = () => undefined;
  const fakeLogger = {
    info: noop,
    warn: noop,
    error: noop,
    debug: noop,
    verbose: noop,
    silly: noop,
    child: () => fakeLogger,
  };
  return { getLogger: () => fakeLogger, createChildLogger: () => fakeLogger, resetLogger: noop };
});

vi.mock("../mcp/e2e/upstream-client.js", () => ({
  getPromptServiceClient: () => ({ execute: vi.fn() }),
}));

vi.mock("../shared/auth.js", () => ({
  getCallerCredentialsAsync: vi.fn(async () => ({ bearerToken: "test-token" })),
}));

import { getQaToolByName } from "../mcp/tools/e2e/tool-registry.js";

// The summary step a failed local generation stores at studioReturnedResult.summaryStep.
const FAILED_RUN_SUMMARY_STEP = {
  isSummaryStep: true,
  briefExplanation: "The status page never loaded",
  comment: "Navigating to http://localhost:4599/ was refused, so the heading could not be read.",
  operation: { action: "halt" },
  structuredSummary: {
    summaryHeadline: "Status page unreachable",
    status: "goal_not_achievable",
    keyFindings: [{ label: "Navigation", detail: "Connection refused at http://localhost:4599/" }],
    failure: { reason: { text: "The page did not load", type: "flow_blocked" } },
    nextActions: [],
    confidence: 0.8,
  },
};

const FAILED_LOCAL_RUN_UPLOAD_INPUT = {
  projectId: "11111111-1111-4111-8111-111111111111",
  useCaseId: "22222222-2222-4222-8222-222222222222",
  testCaseId: "33333333-3333-4333-8333-333333333333",
  runType: "generation",
  runEnvironmentType: "local",
  productionUrl: "https://staging.example.com/",
  localExecutionContext: {
    originalUrl: "http://localhost:4599/",
    productionUrl: "https://staging.example.com/",
    runByUserId: "auth0|test",
    localExecutionCompletedAt: 1,
    uploadedAt: 2,
  },
  actionScript: [{ operation: { action: "navigate" } }],
  status: "failed",
  executionTimeMs: 42_000,
  errorMessage: "page.goto: net::ERR_CONNECTION_REFUSED at http://localhost:4599/",
};

function buildUploadBody(input: Record<string, unknown>): Record<string, unknown> {
  const tool = getQaToolByName("muggle-remote-local-run-upload")!;
  return tool.mapToUpstream(tool.inputSchema.parse(input)).body as Record<string, unknown>;
}

describe("muggle-remote-local-run-upload failure facts", () => {
  it("forwards a failed run's summary step verbatim", () => {
    const body = buildUploadBody({ ...FAILED_LOCAL_RUN_UPLOAD_INPUT, summaryStep: FAILED_RUN_SUMMARY_STEP });

    expect(body.summaryStep).toEqual(FAILED_RUN_SUMMARY_STEP);
    expect(body.status).toBe("failed");
    expect(body.errorMessage).toBe(FAILED_LOCAL_RUN_UPLOAD_INPUT.errorMessage);
  });

  it("omits the key for a run that never summarized, so older backends see today's body", () => {
    const body = buildUploadBody(FAILED_LOCAL_RUN_UPLOAD_INPUT);

    expect("summaryStep" in body).toBe(false);
  });

  it("tells the caller where the summary step lives on the run result", () => {
    const tool = getQaToolByName("muggle-remote-local-run-upload")!;
    const summaryStepSchema = (tool.inputSchema as unknown as { shape: Record<string, { description?: string }> }).shape
      .summaryStep;

    expect(summaryStepSchema.description).toContain("studioReturnedResult.summaryStep");
  });

  it("forwards the step a failed run stopped on and how it was ended", () => {
    const body = buildUploadBody({
      ...FAILED_LOCAL_RUN_UPLOAD_INPUT,
      summaryStep: FAILED_RUN_SUMMARY_STEP,
      failedStepIndex: 10,
      terminalOutcome: "timeout",
    });

    expect(body.failedStepIndex).toBe(10);
    expect(body.terminalOutcome).toBe("timeout");
  });

  it("omits both keys for a run that derived neither, so older backends see today's body", () => {
    const body = buildUploadBody(FAILED_LOCAL_RUN_UPLOAD_INPUT);

    expect("failedStepIndex" in body).toBe(false);
    expect("terminalOutcome" in body).toBe(false);
  });

  it("forwards a first-step index of 0", () => {
    const body = buildUploadBody({ ...FAILED_LOCAL_RUN_UPLOAD_INPUT, failedStepIndex: 0 });

    expect(body.failedStepIndex).toBe(0);
  });

  it("refuses an outcome the backend does not know", () => {
    const tool = getQaToolByName("muggle-remote-local-run-upload")!;

    expect(() => tool.inputSchema.parse({ ...FAILED_LOCAL_RUN_UPLOAD_INPUT, terminalOutcome: "exploded" })).toThrow();
  });
});

