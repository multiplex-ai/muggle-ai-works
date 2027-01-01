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

const mockExecute = vi.fn();
vi.mock("../mcp/e2e/upstream-client.js", () => ({
  getPromptServiceClient: () => ({ execute: mockExecute }),
}));

vi.mock("../shared/auth.js", () => ({
  getCallerCredentialsAsync: vi.fn(async () => ({ bearerToken: "test-token" })),
}));

import { executeQaTool } from "../mcp/tools/e2e/tool-registry.js";

const PROJECT_ID = "11111111-1111-4111-8111-111111111111";
const TEST_CASE_ID = "33333333-3333-4333-8333-333333333333";

describe("cloud tool result text", () => {
  it("is compact JSON, since every indent is a token the calling model pays for", async () => {
    mockExecute.mockResolvedValueOnce({
      statusCode: 200,
      data: {
        runSettingsList: [
          {
            id: "rs-1920",
            projectId: PROJECT_ID,
            testCaseId: TEST_CASE_ID,
            laneType: "local",
            displayParams: { browserWindowWidth: 1920, browserWindowHeight: 1080 },
            producedByTestSpecVersion: 2,
          },
        ],
      },
      headers: {},
    });

    const result = await executeQaTool(
      "muggle-remote-run-settings-list",
      { projectId: PROJECT_ID, testCaseId: TEST_CASE_ID, runEnvironmentType: "local" },
      "test-correlation-id",
    );

    expect(result.isError).toBe(false);
    expect(result.content).toBe(JSON.stringify(JSON.parse(result.content)));
  });
});
