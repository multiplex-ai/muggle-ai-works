/**
 * Tests for binding a local replay's accounts before Studio launches.
 *
 * Seen live: every local replay of a registration script after its generation typed the email the
 * generation had already registered, so sign-up answered "The user already exists" on each run.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const executeMock = vi.fn();

vi.mock("../mcp/e2e/upstream-client.js", () => ({
  getPromptServiceClient: () => ({ execute: executeMock }),
}));

vi.mock("../shared/auth.js", () => ({
  getCallerCredentialsAsync: async () => ({ bearerToken: "token" }),
}));

vi.mock("../shared/logger.js", () => {
  const noop = () => undefined;
  const fakeLogger = { info: noop, warn: noop, error: noop, debug: noop, child: () => fakeLogger };
  return { getLogger: () => fakeLogger, createChildLogger: () => fakeLogger, resetLogger: noop };
});

const { bindLocalReplayActionScriptAsync } = await import("../mcp/local/services/local-replay-accounts.js");

const recordedActionScript = [
  { operation: { action: "secretInput", secretId: "secret-email-v3" } },
  { operation: { action: "secretInput", secretId: "secret-password-v3" } },
];
const boundActionScript = [
  { operation: { action: "secretInput", secretId: "secret-email-v9" } },
  { operation: { action: "secretInput", secretId: "secret-password-v9" } },
];

const bindAsync = () =>
  bindLocalReplayActionScriptAsync({
    projectId: "proj-1",
    testCaseId: "tc-register",
    testScriptId: "script-register",
    recordedActionScript: recordedActionScript,
    correlationId: "corr-1",
  });

describe("bindLocalReplayActionScriptAsync", () => {
  beforeEach(() => {
    executeMock.mockReset();
  });

  it("replays a registration with the freshly minted account the backend bound", async () => {
    executeMock.mockResolvedValue({
      statusCode: 200,
      headers: {},
      data: {
        actionScriptSteps: boundActionScript,
        secretIdReplacements: { "secret-email-v3": "secret-email-v9", "secret-password-v3": "secret-password-v9" },
      },
    });

    expect(await bindAsync()).toEqual(boundActionScript);
    expect(executeMock).toHaveBeenCalledWith(
      {
        method: "POST",
        path: "/v1/protected/muggle-test/projects/proj-1/test-chaining/test-cases/tc-register/local-replay-accounts",
        body: { testScriptId: "script-register" },
      },
      { bearerToken: "token" },
      "corr-1",
    );
  });

  it("replays the recording as made when the backend swaps nothing", async () => {
    executeMock.mockResolvedValue({
      statusCode: 200,
      headers: {},
      data: { actionScriptSteps: recordedActionScript, secretIdReplacements: {} },
    });

    expect(await bindAsync()).toBe(recordedActionScript);
  });

  it("replays the recording as made when the backend cannot bind the accounts", async () => {
    executeMock.mockRejectedValue(new Error("Request failed with status code 404"));

    expect(await bindAsync()).toBe(recordedActionScript);
  });
});
