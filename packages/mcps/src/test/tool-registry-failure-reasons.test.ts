/**
 * Tests for what a remote tool tells the agent when the backend refuses a call or a run failed.
 *
 * A 402 used to reach the agent as INVALID_ARGUMENT with only prose, a 401 without a message as
 * "Authentication required. Please check your credentials.", and a failed run as its raw error string.
 */

import { describe, expect, it, vi } from "vitest";

const upstreamClientHolder = vi.hoisted(() => ({ promptServiceClient: undefined as unknown }));

const DASHBOARD_BASE = "https://www.muggle-ai.com/muggleTestV0/dashboard/projects";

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
  getDashboardBaseUrl: () => DASHBOARD_BASE,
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

// The real client stays importable so backend responses run through it end to end.
vi.mock("../mcp/e2e/upstream-client.js", async (importOriginal) => {
  const actualModule = await importOriginal<typeof import("../mcp/e2e/upstream-client.js")>();
  return { ...actualModule, getPromptServiceClient: () => upstreamClientHolder.promptServiceClient };
});

vi.mock("../shared/auth.js", () => ({
  getCallerCredentialsAsync: vi.fn(async () => ({ bearerToken: "test-token" })),
}));

import { McpErrorCode } from "../mcp/e2e/types.js";
import { PromptServiceClient } from "../mcp/e2e/upstream-client.js";
import { executeQaTool } from "../mcp/tools/e2e/tool-registry.js";

const PROJECT_ID = "11111111-1111-4111-8111-111111111111";
const RUNTIME_ID = "22222222-2222-4222-8222-222222222222";
const REPLAY_START_INPUT = {
  projectId: PROJECT_ID,
  useCaseId: "33333333-3333-4333-8333-333333333333",
  testCaseId: "44444444-4444-4444-8444-444444444444",
  testScriptId: "55555555-5555-4555-8555-555555555555",
  name: "Checkout replay",
};
const BALANCE_REFUSAL = {
  error: "INSUFFICIENT_BALANCE",
  code: "INSUFFICIENT_BALANCE",
  message: "Your wallet does not have enough tokens for this run.",
  payingWalletKind: "organization",
  organizationId: "org-1",
  organizationName: "Acme",
  topUpPath: "/billing",
  canViewerPurchase: true,
};

function answerUpstreamWith(statusCode: number, responseBody: unknown): void {
  const promptServiceClient = new PromptServiceClient();
  // The instance builds its own axios client; answer every request with the given backend response.
  (promptServiceClient as unknown as { httpClient: { request: () => Promise<unknown> } }).httpClient = {
    request: () => Promise.resolve({ status: statusCode, data: responseBody, headers: {} }),
  };
  upstreamClientHolder.promptServiceClient = promptServiceClient;
}

async function startReplay(): Promise<{ isError: boolean; output: Record<string, unknown> }> {
  const toolResult = await executeQaTool("muggle-remote-workflow-start-test-script-replay", REPLAY_START_INPUT, "c-1");
  return { isError: toolResult.isError === true, output: JSON.parse(toolResult.content) as Record<string, unknown> };
}

describe("an out-of-balance refusal", () => {
  it("reaches the agent as INSUFFICIENT_BALANCE with every fact but the message, and hands the top-up to the owner", async () => {
    answerUpstreamWith(402, BALANCE_REFUSAL);

    const { isError, output } = await startReplay();

    expect(isError).toBe(true);
    expect(output.error).toBe(McpErrorCode.INSUFFICIENT_BALANCE);
    expect(output.code).toBe("INSUFFICIENT_BALANCE");
    expect(output.details).toEqual({
      error: "INSUFFICIENT_BALANCE",
      code: "INSUFFICIENT_BALANCE",
      payingWalletKind: "organization",
      organizationId: "org-1",
      organizationName: "Acme",
      topUpPath: "/billing",
      canViewerPurchase: true,
    });
    expect(output.message).toContain(BALANCE_REFUSAL.message);
    expect(output.message).toContain("owner `wallet` request");
    expect(output.message).not.toContain("muggle-remote-wallet-topup");
  });

  it("sends a user who cannot buy for the organization to its owner instead of checkout", async () => {
    answerUpstreamWith(402, { ...BALANCE_REFUSAL, canViewerPurchase: false });

    const { output } = await startReplay();

    expect(output.message).toContain("ask them to top up");
    expect(output.message).not.toContain("muggle-remote-wallet-topup");
  });

  it("links an organization's wallet to that organization's billing page", async () => {
    answerUpstreamWith(402, BALANCE_REFUSAL);

    const { output } = await startReplay();

    const dashboardUrl = new URL(String(output.dashboardUrl));
    expect(`${dashboardUrl.origin}${dashboardUrl.pathname}`).toBe(
      "https://www.muggle-ai.com/muggleTestV0/dashboard/organization/billing",
    );
    expect(dashboardUrl.searchParams.get("orgId")).toBe("org-1");
  });

  it("links the viewer's billing page when an organization refusal names no organization id", async () => {
    answerUpstreamWith(402, { ...BALANCE_REFUSAL, organizationId: undefined });

    const { output } = await startReplay();

    expect(output.dashboardUrl).toBe("https://www.muggle-ai.com/muggleTestV0/dashboard/billing");
  });

  it("links a personal wallet to the viewer's billing page", async () => {
    answerUpstreamWith(402, { ...BALANCE_REFUSAL, payingWalletKind: "personal" });

    const { output } = await startReplay();

    expect(output.dashboardUrl).toBe("https://www.muggle-ai.com/muggleTestV0/dashboard/billing");
  });

  it("links the viewer's billing page when the refusal names no wallet kind", async () => {
    answerUpstreamWith(402, { ...BALANCE_REFUSAL, payingWalletKind: undefined });

    const { output } = await startReplay();

    expect(output.dashboardUrl).toBe("https://www.muggle-ai.com/muggleTestV0/dashboard/billing");
  });
});

describe("a project-cap refusal", () => {
  it("keeps the backend's code and the cap facts, with the owner as the next step", async () => {
    answerUpstreamWith(403, {
      error: "Forbidden",
      code: "PROJECT_TOKEN_CAP_REACHED",
      message: "This project used its 5000000 tokens for the month.",
      monthlyTokenCap: 5000000,
      tokensUsedThisMonth: 5000123,
    });

    const { output } = await startReplay();

    expect(output.error).toBe(McpErrorCode.FORBIDDEN);
    expect(output.code).toBe("PROJECT_TOKEN_CAP_REACHED");
    expect(output.details).toMatchObject({ monthlyTokenCap: 5000000, tokensUsedThisMonth: 5000123 });
    expect(output.message).toContain("Ask the project owner to raise");
    expect(output.dashboardUrl).toBeUndefined();
  });
});

describe("a rejected session", () => {
  it("reads as an expired sign-in naming the login tool when the body has no message", async () => {
    answerUpstreamWith(401, { error: "Unauthorized" });

    const { output } = await startReplay();

    expect(output.error).toBe(McpErrorCode.UNAUTHORIZED);
    expect(output.message).toBe("Your sign-in expired. Sign in again with `muggle-remote-auth-login`.");
  });

  it("reads the same for the backend's SESSION_EXPIRED code, whatever its message", async () => {
    answerUpstreamWith(401, { error: "Unauthorized", code: "SESSION_EXPIRED", message: "jwt expired" });

    const { output } = await startReplay();

    expect(output.code).toBe("SESSION_EXPIRED");
    expect(output.message).toBe("Your sign-in expired. Sign in again with `muggle-remote-auth-login`.");
  });

  it("keeps a message the backend did write, and still names the login tool", async () => {
    answerUpstreamWith(401, { message: "API key revoked" });

    const { output } = await startReplay();

    expect(output.message).toBe("API key revoked. Sign in again with `muggle-remote-auth-login`.");
  });
});

describe("a server error", () => {
  it("never carries the raw exception body as facts", async () => {
    answerUpstreamWith(500, { error: "TypeError: cannot read properties of undefined" });

    const { output } = await startReplay();

    expect(output.error).toBe(McpErrorCode.UPSTREAM_ERROR);
    expect(output.details).toBeUndefined();
  });
});

describe("a run read with a stored failure cause", () => {
  it("adds who fixes it, what happened and the next action beside the raw error", async () => {
    answerUpstreamWith(200, {
      id: "run-1",
      status: "FAILED",
      error: "net::ERR_NAME_NOT_RESOLVED at https://shop.invalid",
      failureCause: { code: "site-host-unresolvable", fixOwner: "you", facts: { host: "shop.invalid" } },
    });

    const toolResult = await executeQaTool(
      "muggle-remote-wf-get-ts-replay-latest-run",
      { workflowRuntimeId: RUNTIME_ID },
      "c-2",
    );
    const output = JSON.parse(toolResult.content) as Record<string, unknown>;

    expect(toolResult.isError).toBe(false);
    expect(output.error).toBe("net::ERR_NAME_NOT_RESOLVED at https://shop.invalid");
    expect(output.failureGuidance).toEqual({
      code: "site-host-unresolvable",
      whoFixes: "You",
      summary: "The site's domain does not exist, so the run could not reach it.",
      nextAction: "Correct the project URL with `muggle-remote-project-update`, then run again.",
      facts: { host: "shop.invalid" },
    });
  });

  it("reads a cause this build does not know as stopped on Muggle AI's side, with the report step", async () => {
    answerUpstreamWith(200, { id: "run-2", status: "FAILED", failureCause: { code: "brand-new-cause", fixOwner: "muggle" } });

    const toolResult = await executeQaTool(
      "muggle-remote-wf-get-ts-replay-latest-run",
      { workflowRuntimeId: RUNTIME_ID },
      "c-3",
    );
    const output = JSON.parse(toolResult.content) as { failureGuidance: Record<string, unknown> };

    expect(output.failureGuidance).toMatchObject({
      code: "brand-new-cause",
      whoFixes: "Muggle AI",
      summary: "The run stopped on Muggle AI's side.",
    });
    expect(output.failureGuidance.nextAction).toContain("muggle-remote-bug-report-create");
  });

  it("leaves a run without a failure cause unchanged", async () => {
    const runData = { id: "run-3", status: "COMPLETED" };
    answerUpstreamWith(200, runData);

    const toolResult = await executeQaTool(
      "muggle-remote-wf-get-ts-replay-latest-run",
      { workflowRuntimeId: RUNTIME_ID },
      "c-4",
    );

    expect(JSON.parse(toolResult.content)).toEqual(runData);
  });
});
