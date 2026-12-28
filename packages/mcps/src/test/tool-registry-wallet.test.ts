/**
 * Tests for the wallet tools that read a balance and auto top-up settings, and the organization
 * wallet tools: each maps to its prompt-service route, and the balance reads carry the billing page.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const DASHBOARD_BASE = "https://staging.muggle-ai.com/muggleTestV0/dashboard/projects";

vi.mock("../shared/config.js", () => ({
  getConfig: () => ({
    logLevel: "silent",
    serverName: "test",
    serverVersion: "0.0.0",
    e2e: { promptServiceBaseUrl: "http://test.invalid", requestTimeoutMs: 1000, workflowTimeoutMs: 1000 },
  }),
  getDashboardBaseUrl: () => DASHBOARD_BASE,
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

const mockResolveLocalRunIdentity = vi.fn();
vi.mock("../shared/local-run-identity.js", () => ({
  resolveLocalRunIdentityAsync: () => mockResolveLocalRunIdentity(),
}));

import { getQaToolByName, executeQaTool } from "../mcp/tools/e2e/tool-registry.js";
import {
  ORGANIZATION_WALLET_BALANCE_GET_TOOL_NAME,
  ORGANIZATION_WALLET_SETTINGS_GET_TOOL_NAME,
  ORGANIZATION_WALLET_SETTINGS_UPDATE_TOOL_NAME,
  ORGANIZATION_WALLET_TOP_UP_TOOL_NAME,
  WALLET_AUTO_TOP_UP_GET_TOOL_NAME,
  WALLET_BALANCE_GET_TOOL_NAME,
} from "../mcp/tools/e2e/tool-name-constants.js";

const ORGANIZATION_ID = "55555555-5555-4555-8555-555555555555";
const ORGANIZATION_WALLET_PATH = `/v1/protected/organizations/${ORGANIZATION_ID}/wallet`;
const BILLING_RETURN_URL = "https://staging.muggle-ai.com/muggleTestV0/dashboard/billing";

async function runToolAsync(toolName: string, input: unknown): Promise<Record<string, unknown>> {
  const toolResult = await executeQaTool(toolName, input, "test-correlation-id");
  expect(toolResult.isError).toBe(false);
  return JSON.parse(toolResult.content as string);
}

function mapToolInput(toolName: string, input: unknown) {
  const tool = getQaToolByName(toolName)!;
  return tool.mapToUpstream(tool.inputSchema.parse(input));
}

beforeEach(() => {
  mockExecute.mockReset();
  mockResolveLocalRunIdentity.mockReset();
});

describe("muggle-remote-wallet-balance-get", () => {
  it("reads the signed-in user's own balance and links the personal billing page", async () => {
    mockResolveLocalRunIdentity.mockResolvedValue({ userId: "auth0|user-1", email: "user@example.com" });
    mockExecute.mockResolvedValueOnce({ statusCode: 200, data: { balance: 4200000 }, headers: {} });

    const output = await runToolAsync(WALLET_BALANCE_GET_TOOL_NAME, {});

    expect(mockExecute).toHaveBeenCalledWith(
      { method: "GET", path: "/v1/protected/users/auth0%7Cuser-1/wallet/balance" },
      { bearerToken: "test-token" },
      "test-correlation-id",
    );
    expect(output).toEqual({
      balance: 4200000,
      dashboardUrl: "https://staging.muggle-ai.com/muggleTestV0/dashboard/billing",
    });
  });

  it("reads the credential's account even when the agent passes another user id", async () => {
    mockResolveLocalRunIdentity.mockResolvedValue({ userId: "auth0|user-1", email: "user@example.com" });
    mockExecute.mockResolvedValueOnce({ statusCode: 200, data: { balance: 0 }, headers: {} });

    await runToolAsync(WALLET_BALANCE_GET_TOOL_NAME, { userId: "auth0|someone-else" });

    expect(mockExecute.mock.calls[0][0].path).toBe("/v1/protected/users/auth0%7Cuser-1/wallet/balance");
  });

  it("reports an error and makes no call when no one is signed in", async () => {
    mockResolveLocalRunIdentity.mockRejectedValue(new Error("Not authenticated. Please run muggle-remote-auth-login first."));

    const toolResult = await executeQaTool(WALLET_BALANCE_GET_TOOL_NAME, {}, "test-correlation-id");

    expect(toolResult.isError).toBe(true);
    expect(mockExecute).not.toHaveBeenCalled();
  });
});

describe("muggle-remote-wallet-auto-topup-get", () => {
  it("reads the personal auto top-up settings", () => {
    expect(mapToolInput(WALLET_AUTO_TOP_UP_GET_TOOL_NAME, {})).toEqual({
      method: "GET",
      path: "/v1/protected/wallet/auto-topup",
    });
  });
});

describe("muggle-remote-organization-wallet-balance-get", () => {
  it("reads the organization's balance and links its billing page", async () => {
    mockExecute.mockResolvedValueOnce({ statusCode: 200, data: { tokenBalance: 9000000 }, headers: {} });

    const output = await runToolAsync(ORGANIZATION_WALLET_BALANCE_GET_TOOL_NAME, { organizationId: ORGANIZATION_ID });

    expect(mockExecute.mock.calls[0][0]).toEqual({ method: "GET", path: `${ORGANIZATION_WALLET_PATH}/balance` });
    expect(output).toEqual({
      tokenBalance: 9000000,
      dashboardUrl: `https://staging.muggle-ai.com/muggleTestV0/dashboard/organization/billing?orgId=${ORGANIZATION_ID}`,
    });
  });

  it("rejects an organizationId that is not a UUID", () => {
    const tool = getQaToolByName(ORGANIZATION_WALLET_BALANCE_GET_TOOL_NAME)!;
    expect(tool.inputSchema.safeParse({ organizationId: "acme" }).success).toBe(false);
  });
});

describe("muggle-remote-organization-wallet-settings-get", () => {
  it("reads the organization's token settings", () => {
    expect(mapToolInput(ORGANIZATION_WALLET_SETTINGS_GET_TOOL_NAME, { organizationId: ORGANIZATION_ID })).toEqual({
      method: "GET",
      path: `${ORGANIZATION_WALLET_PATH}/settings`,
    });
  });

  it("names the low-balance level in dollars as well as tokens", () => {
    const description = getQaToolByName(ORGANIZATION_WALLET_SETTINGS_GET_TOOL_NAME)!.description;
    expect(description).toContain("fixedLevelUsd, resolvedLevelUsd, fixedLevelTokens, resolvedLevelTokens");
  });
});

describe("muggle-remote-organization-wallet-topup", () => {
  it("posts the amount and the return URLs under the names the backend reads", () => {
    expect(
      mapToolInput(ORGANIZATION_WALLET_TOP_UP_TOOL_NAME, {
        organizationId: ORGANIZATION_ID,
        amountUsd: 200,
        checkoutSuccessCallback: BILLING_RETURN_URL,
        checkoutCancelCallback: BILLING_RETURN_URL,
      }),
    ).toEqual({
      method: "POST",
      path: `${ORGANIZATION_WALLET_PATH}/topup`,
      body: { amountUsd: 200, successUrl: BILLING_RETURN_URL, cancelUrl: BILLING_RETURN_URL },
    });
  });

  it("rejects an amount that is not whole dollars", () => {
    const tool = getQaToolByName(ORGANIZATION_WALLET_TOP_UP_TOOL_NAME)!;
    const parseOutcome = tool.inputSchema.safeParse({
      organizationId: ORGANIZATION_ID,
      amountUsd: 150.5,
      checkoutSuccessCallback: BILLING_RETURN_URL,
      checkoutCancelCallback: BILLING_RETURN_URL,
    });
    expect(parseOutcome.success).toBe(false);
  });
});

describe("muggle-remote-organization-wallet-settings-update", () => {
  it("patches the full settings without the organization id", () => {
    expect(
      mapToolInput(ORGANIZATION_WALLET_SETTINGS_UPDATE_TOOL_NAME, {
        organizationId: ORGANIZATION_ID,
        lowBalanceLevelMode: "FIXED",
        fixedLevelTokens: 2000000,
        isLowBalanceEmailEnabled: true,
        autoTopUp: { isEnabled: true, amountUsd: 100 },
      }),
    ).toEqual({
      method: "PATCH",
      path: `${ORGANIZATION_WALLET_PATH}/settings`,
      body: {
        lowBalanceLevelMode: "FIXED",
        fixedLevelTokens: 2000000,
        isLowBalanceEmailEnabled: true,
        autoTopUp: { isEnabled: true, amountUsd: 100 },
      },
    });
  });

  it("leaves the optional level and amount out when turning auto top-up off", () => {
    const upstreamCall = mapToolInput(ORGANIZATION_WALLET_SETTINGS_UPDATE_TOOL_NAME, {
      organizationId: ORGANIZATION_ID,
      lowBalanceLevelMode: "DEFAULT",
      isLowBalanceEmailEnabled: true,
      autoTopUp: { isEnabled: false },
    });
    expect(JSON.parse(JSON.stringify(upstreamCall.body))).toEqual({
      lowBalanceLevelMode: "DEFAULT",
      isLowBalanceEmailEnabled: true,
      autoTopUp: { isEnabled: false },
    });
  });

  it("rejects a low-balance level mode the backend does not know", () => {
    const tool = getQaToolByName(ORGANIZATION_WALLET_SETTINGS_UPDATE_TOOL_NAME)!;
    const parseOutcome = tool.inputSchema.safeParse({
      organizationId: ORGANIZATION_ID,
      lowBalanceLevelMode: "PERCENT",
      isLowBalanceEmailEnabled: true,
      autoTopUp: { isEnabled: false },
    });
    expect(parseOutcome.success).toBe(false);
  });
});
