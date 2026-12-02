/** A local replay asks the backend whether its test case regenerates each run. */

import { beforeEach, describe, expect, it, vi } from "vitest";

import { RegeneratesEachRunReason } from "../mcp/local/services/regenerates-each-run-types.js";

const { mockExecuteUpstream } = vi.hoisted(() => ({ mockExecuteUpstream: vi.fn() }));

vi.mock("../shared/logger.js", () => {
  const noop = () => undefined;
  const fakeLogger = { info: noop, warn: noop, error: noop, debug: noop, verbose: noop, silly: noop, child: () => fakeLogger };
  return { getLogger: () => fakeLogger, createChildLogger: () => fakeLogger, resetLogger: noop };
});
vi.mock("../shared/auth.js", () => ({ getCallerCredentialsAsync: async () => ({ bearerToken: "token" }) }));
vi.mock("../mcp/e2e/upstream-client.js", () => ({ getPromptServiceClient: () => ({ execute: mockExecuteUpstream }) }));

import { findRegeneratingTestCaseAsync } from "../mcp/local/services/regenerates-each-run.js";

const TEST_CASE_RESPONSE = {
  id: "tc-register",
  projectId: "project-1",
  useCaseId: "uc-1",
  title: "Owner registers",
  description: "Sign up",
  goal: "Account created",
  expectedResult: "Dashboard",
  precondition: "Signed out",
  url: "https://app.example.com",
  status: "ACTIVE",
};

const findAsync = () => findRegeneratingTestCaseAsync({ testCaseId: "tc-register", correlationId: "c1" });

describe("findRegeneratingTestCaseAsync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns the test case to generate when the backend names a reason", async () => {
    mockExecuteUpstream.mockResolvedValue({
      data: { ...TEST_CASE_RESPONSE, regeneratesEachRunReason: RegeneratesEachRunReason.StartsFromFreshAccount },
    });

    expect(await findAsync()).toEqual({
      regeneratesEachRunReason: RegeneratesEachRunReason.StartsFromFreshAccount,
      testCase: {
        id: "tc-register",
        projectId: "project-1",
        useCaseId: "uc-1",
        title: "Owner registers",
        description: "Sign up",
        goal: "Account created",
        expectedResult: "Dashboard",
        precondition: "Signed out",
        url: "https://app.example.com",
      },
    });
    expect(mockExecuteUpstream).toHaveBeenCalledWith(
      { method: "GET", path: expect.stringMatching(/\/test-cases\/tc-register$/) },
      { bearerToken: "token" },
      "c1",
    );
  });

  it("lets the replay run when the backend names no reason", async () => {
    mockExecuteUpstream.mockResolvedValue({ data: { ...TEST_CASE_RESPONSE, regeneratesEachRunReason: null } });

    expect(await findAsync()).toBeNull();
  });

  it("lets the replay run against a backend that predates the field", async () => {
    mockExecuteUpstream.mockResolvedValue({ data: TEST_CASE_RESPONSE });

    expect(await findAsync()).toBeNull();
  });

  it("lets the replay run when the backend cannot be reached", async () => {
    mockExecuteUpstream.mockRejectedValue(new Error("offline"));

    expect(await findAsync()).toBeNull();
  });
});
