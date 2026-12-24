/**
 * Tests for the local tool registry after the studio took over publishing.
 *
 * The studio publishes each run during execution and carries the cloud
 * identifiers back on the run result, so:
 *   - the `muggle-local-publish-test-script` tool no longer exists, and
 *   - `muggle-local-run-result-get` surfaces the studio's cloud refs.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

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
  const fakeLogger = {
    info: noop,
    warn: noop,
    error: noop,
    debug: noop,
    verbose: noop,
    silly: noop,
    child: () => fakeLogger,
  };
  return {
    getLogger: () => fakeLogger,
    createChildLogger: () => fakeLogger,
    resetLogger: noop,
  };
});

const mockGetRunResult = vi.fn();

vi.mock("../mcp/local/services/index.js", () => ({
  cancelExecution: vi.fn(),
  findRegeneratingTestCaseAsync: async () => null,
  executeReplay: vi.fn(),
  executeTestGeneration: vi.fn(),
  getAuthService: () => ({ getAuthStatus: () => ({ authenticated: true }) }),
  getStorageService: () => ({
    getDataDir: () => "/tmp",
    getSessionsDir: () => "/tmp",
  }),
  getRunResultStorageService: () => ({
    getRunResult: mockGetRunResult,
    getTestScript: vi.fn(),
  }),
}));

import { getTool } from "../mcp/tools/local/tool-registry.js";

const RUN_ID = "11111111-1111-4111-8111-111111111111";

describe("local tool registry — studio publishes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("no longer exposes the publish tool", () => {
    expect(getTool("muggle-local-publish-test-script")).toBeUndefined();
  });

  it("surfaces the studio's cloud refs from muggle-local-run-result-get", async () => {
    mockGetRunResult.mockReturnValue({
      id: RUN_ID,
      runType: "generation",
      status: "passed",
      cloudTestCaseId: "tc-1",
      executionTimeMs: 1234,
      viewUrl: "https://www.muggle-ai.com/run/abc",
      cloudTestScriptId: "cloud-ts-1",
      cloudActionScriptId: "cloud-as-1",
    });

    const tool = getTool("muggle-local-run-result-get");
    expect(tool).toBeDefined();

    const result = await tool!.execute({
      input: { runId: RUN_ID },
      correlationId: "test-corr",
    } as never);

    expect(result.isError).toBe(false);
    expect(result.content).toContain("https://www.muggle-ai.com/run/abc");
    expect(result.content).toContain("cloud-ts-1");
    expect(result.content).toContain("cloud-as-1");
    expect(result.data).toMatchObject({
      viewUrl: "https://www.muggle-ai.com/run/abc",
      cloudTestScriptId: "cloud-ts-1",
      cloudActionScriptId: "cloud-as-1",
    });
    expect(result.content).not.toContain("**Dashboard:**");
  });

  it("reports a failed generation's stopped-at step and terminal outcome under the upload's field names", async () => {
    mockGetRunResult.mockReturnValue({
      id: RUN_ID,
      runType: "generation",
      status: "failed",
      cloudTestCaseId: "tc-1",
      executionTimeMs: 300000,
      errorMessage: "Run stopped: it exceeded its 300000ms time limit.",
      studioReturnedResult: { status: "goal_not_achievable", steps: [{}, {}, {}, {}, {}] },
    });

    const result = await getTool("muggle-local-run-result-get")!.execute({
      input: { runId: RUN_ID },
      correlationId: "test-corr",
    } as never);

    expect(result.content).toContain("**Failed step:** 5 (failedStepIndex 4)");
    expect(result.content).toContain("**Terminal outcome:** timeout");
    expect(result.data).toMatchObject({ failedStepIndex: 4, terminalOutcome: "timeout" });
  });

  it("reports no failure facts for a run that passed", async () => {
    mockGetRunResult.mockReturnValue({
      id: RUN_ID,
      runType: "generation",
      status: "passed",
      cloudTestCaseId: "tc-1",
      executionTimeMs: 1234,
      viewUrl: "https://www.muggle-ai.com/run/abc",
      studioReturnedResult: { status: "success", steps: [{}, {}] },
    });

    const result = await getTool("muggle-local-run-result-get")!.execute({
      input: { runId: RUN_ID },
      correlationId: "test-corr",
    } as never);

    expect(result.content).not.toContain("**Failed step:**");
    expect(result.data).not.toHaveProperty("failedStepIndex");
    expect(result.data).not.toHaveProperty("terminalOutcome");
  });

  it("surfaces the runSettings record the run was recorded against", async () => {
    mockGetRunResult.mockReturnValue({
      id: RUN_ID,
      runType: "generation",
      status: "passed",
      cloudTestCaseId: "tc-1",
      executionTimeMs: 1234,
      viewUrl: "https://www.muggle-ai.com/run/abc",
      cloudRunSettingsId: "rs-390",
    });

    const result = await getTool("muggle-local-run-result-get")!.execute({
      input: { runId: RUN_ID },
      correlationId: "test-corr",
    } as never);

    expect(result.content).toContain("**Cloud Run Settings ID:** rs-390");
  });

  it("labels a bug_detected verdict as Bug Detected on a failed run", async () => {
    mockGetRunResult.mockReturnValue({
      id: RUN_ID,
      runType: "generation",
      status: "failed",
      cloudTestCaseId: "tc-1",
      executionTimeMs: 1234,
      studioReturnedResult: { status: "bug_detected" },
    });

    const result = await getTool("muggle-local-run-result-get")!.execute({
      input: { runId: RUN_ID },
      correlationId: "test-corr",
    } as never);

    expect(result.content).toContain("**Status:** failed");
    expect(result.content).toContain("**Studio Verdict:** Bug Detected (bug_detected)");
  });

  it("shows a replay's verdict read from the studio's cloud refs sidecar", async () => {
    mockGetRunResult.mockReturnValue({
      id: RUN_ID,
      runType: "replay",
      status: "failed",
      cloudTestCaseId: "tc-1",
      viewUrl: "https://www.muggle-ai.com/run/abc",
      studioReturnedResult: { viewUrl: "https://www.muggle-ai.com/run/abc", status: "bug_detected" },
    });

    const result = await getTool("muggle-local-run-result-get")!.execute({
      input: { runId: RUN_ID },
      correlationId: "test-corr",
    } as never);

    expect(result.content).toContain("**Studio Verdict:** Bug Detected (bug_detected)");
  });

  it("labels an insufficient_balance verdict as a billing stop, not a failed test", async () => {
    mockGetRunResult.mockReturnValue({
      id: RUN_ID,
      runType: "replay",
      status: "failed",
      cloudTestCaseId: "tc-1",
      studioReturnedResult: { status: "insufficient_balance" },
    });

    const result = await getTool("muggle-local-run-result-get")!.execute({
      input: { runId: RUN_ID },
      correlationId: "test-corr",
    } as never);

    expect(result.content).toContain("**Studio Verdict:** Insufficient Balance (insufficient_balance)");
  });

  const _readResultContent = async (storedRunResult: Record<string, unknown>): Promise<string> => {
    mockGetRunResult.mockReturnValue({ id: RUN_ID, cloudTestCaseId: "tc-1", executionTimeMs: 1234, ...storedRunResult });
    const result = await getTool("muggle-local-run-result-get")!.execute({
      input: { runId: RUN_ID },
      correlationId: "test-corr",
    } as never);
    return result.content;
  };

  it("reads a failed generation's verdict from its summary, never from the script's lifecycle status", async () => {
    const content = await _readResultContent({
      runType: "generation",
      status: "failed",
      studioReturnedResult: {
        status: "active",
        steps: [],
        summaryStep: { structuredSummary: { status: "goal_unachievable" } },
      },
    });

    expect(content).toContain("**Studio Verdict:** Goal Not Achievable (goal_unachievable)");
    expect(content).not.toContain("Passed");
  });

  it("prefers the verdict the studio reported over the run summary", async () => {
    const content = await _readResultContent({
      runType: "generation",
      status: "failed",
      studioReturnedResult: {
        status: "goal_not_achievable",
        summaryStep: { structuredSummary: { status: "bug_detected" } },
      },
    });

    expect(content).toContain("**Studio Verdict:** Goal Not Achievable (goal_not_achievable)");
  });

  it("prints no verdict for a recorded script with only its lifecycle status", async () => {
    const content = await _readResultContent({
      runType: "generation",
      status: "failed",
      studioReturnedResult: { status: "active", steps: [] },
    });

    expect(content).not.toContain("**Studio Verdict:**");
  });

  it("never prints a passing verdict on a run that did not pass", async () => {
    const content = await _readResultContent({
      runType: "generation",
      status: "failed",
      studioReturnedResult: { status: "active", summaryStep: { structuredSummary: { status: "success" } } },
    });

    expect(content).not.toContain("**Studio Verdict:**");
  });

  it("labels a passed run's success verdict as Passed", async () => {
    const content = await _readResultContent({
      runType: "generation",
      status: "passed",
      studioReturnedResult: { status: "success", summaryStep: { structuredSummary: { status: "success" } } },
    });

    expect(content).toContain("**Studio Verdict:** Passed (success)");
  });

  it("shows an unrecognized verdict verbatim and omits the line without one", async () => {
    mockGetRunResult.mockReturnValueOnce({
      id: RUN_ID,
      runType: "generation",
      status: "failed",
      cloudTestCaseId: "tc-1",
      studioReturnedResult: { status: "novel_verdict" },
    });
    mockGetRunResult.mockReturnValueOnce({
      id: RUN_ID,
      runType: "replay",
      status: "passed",
      cloudTestCaseId: "tc-1",
      studioReturnedResult: { viewUrl: "https://www.muggle-ai.com/run/abc" },
    });

    const tool = getTool("muggle-local-run-result-get")!;
    const unrecognized = await tool.execute({ input: { runId: RUN_ID }, correlationId: "test-corr" } as never);
    const withoutVerdict = await tool.execute({ input: { runId: RUN_ID }, correlationId: "test-corr" } as never);

    expect(unrecognized.content).toContain("**Studio Verdict:** novel_verdict");
    expect(withoutVerdict.content).not.toContain("**Studio Verdict:**");
  });

  it("links an unpublished run to its test case on the MCP's lane", async () => {
    mockGetRunResult.mockReturnValue({
      id: RUN_ID,
      runType: "generation",
      status: "failed",
      projectId: "p-1",
      cloudTestCaseId: "tc-1",
      executionTimeMs: 1234,
    });

    const result = await getTool("muggle-local-run-result-get")!.execute({
      input: { runId: RUN_ID },
      correlationId: "test-corr",
    } as never);

    const expectedUrl =
      "https://staging.muggle-ai.com/muggleTestV0/dashboard/projects/p-1/scripts?modal=script-details&testCaseId=tc-1";
    expect(result.content).toContain(`**Dashboard:** ${expectedUrl}`);
    expect(result.data).toMatchObject({ dashboardUrl: expectedUrl });
  });
});
