/**
 * Tests for the test case detection batch run status tool on the cloud E2E registry.
 *
 * Covers:
 *   - mapping a runtime id to the batch workflow's latest-run route
 *   - schema rejection of a missing runtime id
 */

import { describe, expect, it, vi } from "vitest";

vi.mock("../shared/config.js", () => ({
  getConfig: () => ({
    logLevel: "silent",
    serverName: "test",
    serverVersion: "0.0.0",
    e2e: { promptServiceBaseUrl: "http://test.invalid", requestTimeoutMs: 1000, workflowTimeoutMs: 1000 },
  }),
}));

vi.mock("../shared/logger.js", () => {
  const noop = () => undefined;
  const fakeLogger = { info: noop, warn: noop, error: noop, debug: noop, verbose: noop, silly: noop, child: () => fakeLogger };
  return { getLogger: () => fakeLogger, createChildLogger: () => fakeLogger, resetLogger: noop };
});

vi.mock("../mcp/e2e/upstream-client.js", () => ({
  getPromptServiceClient: () => ({ execute: vi.fn() }),
}));

vi.mock("../shared/auth.js", () => ({
  getCallerCredentialsAsync: vi.fn(async () => ({ bearerToken: "test-token" })),
}));

import { getQaToolByName } from "../mcp/tools/e2e/tool-registry.js";

const BATCH_LATEST_RUN_TOOL_NAME = "muggle-remote-wf-get-tc-detect-batch-latest-run";
const BATCH_WORKFLOW_RUNTIME_ID = "22222222-2222-4222-8222-222222222222";

describe(BATCH_LATEST_RUN_TOOL_NAME, () => {
  it("reads the batch runtime's latest run", () => {
    const tool = getQaToolByName(BATCH_LATEST_RUN_TOOL_NAME)!;
    const upstreamCall = tool.mapToUpstream(tool.inputSchema.parse({ workflowRuntimeId: BATCH_WORKFLOW_RUNTIME_ID }));

    expect(upstreamCall.method).toBe("GET");
    expect(upstreamCall.path).toBe(
      `/v1/protected/muggle-test/workflow/test-case/test-case-detection-batch/${BATCH_WORKFLOW_RUNTIME_ID}/run/latest`,
    );
    expect(upstreamCall.body).toBeUndefined();
  });

  it("rejects a call without a runtime id", () => {
    const tool = getQaToolByName(BATCH_LATEST_RUN_TOOL_NAME)!;

    expect(tool.inputSchema.safeParse({}).success).toBe(false);
  });
});
