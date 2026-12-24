/**
 * Tests for muggle-remote-wallet-low-balance-alert-get and -update: the personal alert setting and an
 * organization's wallet settings, each read and written in dollars.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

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

import { executeQaTool, getQaToolByName } from "../mcp/tools/e2e/tool-registry.js";

const GET_TOOL_NAME = "muggle-remote-wallet-low-balance-alert-get";
const UPDATE_TOOL_NAME = "muggle-remote-wallet-low-balance-alert-update";
const ORGANIZATION_ID = "55555555-5555-4555-8555-555555555555";
const PERSONAL_PATH = "/v1/protected/wallet/low-balance-alert";
const ORGANIZATION_SETTINGS_PATH = `/v1/protected/organizations/${ORGANIZATION_ID}/wallet/settings`;

const CUSTOM_PERSONAL_ALERT = {
  isEnabled: false,
  thresholdUsd: 7.5,
  thresholdTokens: 1_500_000,
  isDefault: false,
  defaultThresholdUsd: 5,
};

const DEFAULT_PERSONAL_ALERT = { ...CUSTOM_PERSONAL_ALERT, isEnabled: true, thresholdUsd: 5, isDefault: true };

const ORGANIZATION_SETTINGS = {
  lowBalanceLevelMode: "DEFAULT",
  fixedLevelTokens: null,
  fixedLevelUsd: null,
  resolvedLevelTokens: 4_000_000,
  resolvedLevelUsd: 20,
  isLowBalanceEmailEnabled: false,
  autoTopUp: { isEnabled: true, amountUsd: 100, savedCard: { brand: "visa", last4: "4242" } },
  purchase: { tokensPerUsd: 200_000, minAmountUsd: 100, maxAmountUsd: 100_000 },
};

function answerWith(...upstreamBodies: unknown[]): void {
  for (const upstreamBody of upstreamBodies) {
    mockExecute.mockResolvedValueOnce({ statusCode: 200, data: upstreamBody, headers: {} });
  }
}

function sentCalls(): Array<{ method: string; path: string; body?: unknown }> {
  return mockExecute.mock.calls.map((call) => call[0]);
}

async function runTool(toolName: string, input: unknown): Promise<{ isError: boolean; output: Record<string, unknown> }> {
  const toolResult = await executeQaTool(toolName, input, "test-correlation-id");
  return { isError: toolResult.isError === true, output: JSON.parse(toolResult.content as string) };
}

beforeEach(() => {
  mockExecute.mockReset();
});

describe(GET_TOOL_NAME, () => {
  it("reads the personal alert setting without an organization", () => {
    const call = getQaToolByName(GET_TOOL_NAME)!.mapToUpstream({});
    expect(call).toEqual({ method: "GET", path: PERSONAL_PATH });
  });

  it("reads the organization's wallet settings given its id", () => {
    const call = getQaToolByName(GET_TOOL_NAME)!.mapToUpstream({ organizationId: ORGANIZATION_ID });
    expect(call).toEqual({ method: "GET", path: ORGANIZATION_SETTINGS_PATH });
  });

  it("rejects an organizationId that is not a UUID", async () => {
    const { isError } = await runTool(GET_TOOL_NAME, { organizationId: "../members" });
    expect(isError).toBe(true);
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it("states the threshold is in dollars and names the update tool", () => {
    const description = getQaToolByName(GET_TOOL_NAME)!.description;
    expect(description).toContain("US dollars");
    expect(description).toContain("Response shape");
    expect(description).toContain(UPDATE_TOOL_NAME);
  });
});

describe(`${UPDATE_TOOL_NAME} on the personal wallet`, () => {
  it("puts both fields without reading when both are given", async () => {
    answerWith(DEFAULT_PERSONAL_ALERT);
    const { isError, output } = await runTool(UPDATE_TOOL_NAME, { isEnabled: true, thresholdUsd: 10 });
    expect(isError).toBe(false);
    expect(sentCalls()).toEqual([{ method: "PUT", path: PERSONAL_PATH, body: { isEnabled: true, thresholdUsd: 10 } }]);
    expect(output).toEqual(DEFAULT_PERSONAL_ALERT);
  });

  it("keeps the saved isEnabled when only the threshold changes", async () => {
    answerWith(CUSTOM_PERSONAL_ALERT, CUSTOM_PERSONAL_ALERT);
    await runTool(UPDATE_TOOL_NAME, { thresholdUsd: 12.5 });
    expect(sentCalls()).toEqual([
      { method: "GET", path: PERSONAL_PATH },
      { method: "PUT", path: PERSONAL_PATH, body: { isEnabled: false, thresholdUsd: 12.5 } },
    ]);
  });

  it("keeps a saved custom threshold when only isEnabled changes", async () => {
    answerWith(CUSTOM_PERSONAL_ALERT, CUSTOM_PERSONAL_ALERT);
    await runTool(UPDATE_TOOL_NAME, { isEnabled: true });
    expect(sentCalls()[1]).toEqual({ method: "PUT", path: PERSONAL_PATH, body: { isEnabled: true, thresholdUsd: 7.5 } });
  });

  it("keeps a default threshold following the default when only isEnabled changes", async () => {
    answerWith(DEFAULT_PERSONAL_ALERT, DEFAULT_PERSONAL_ALERT);
    await runTool(UPDATE_TOOL_NAME, { isEnabled: false });
    expect(sentCalls()[1]).toEqual({ method: "PUT", path: PERSONAL_PATH, body: { isEnabled: false, thresholdUsd: null } });
  });

  it("sends a null threshold to reset it to the default", async () => {
    answerWith(CUSTOM_PERSONAL_ALERT, DEFAULT_PERSONAL_ALERT);
    await runTool(UPDATE_TOOL_NAME, { thresholdUsd: null });
    expect(sentCalls()[1]).toEqual({ method: "PUT", path: PERSONAL_PATH, body: { isEnabled: false, thresholdUsd: null } });
  });

  it.each([{}, { thresholdUsd: 0 }, { thresholdUsd: -5 }])("rejects %j without calling upstream", async (input) => {
    const { isError } = await runTool(UPDATE_TOOL_NAME, input);
    expect(isError).toBe(true);
    expect(mockExecute).not.toHaveBeenCalled();
  });
});

describe(`${UPDATE_TOOL_NAME} on an organization wallet`, () => {
  it("reads the settings, then patches them whole with a FIXED level in dollars", async () => {
    const savedSettings = { ...ORGANIZATION_SETTINGS, lowBalanceLevelMode: "FIXED", fixedLevelUsd: 30, resolvedLevelUsd: 30 };
    answerWith(ORGANIZATION_SETTINGS, savedSettings);
    const { isError, output } = await runTool(UPDATE_TOOL_NAME, { organizationId: ORGANIZATION_ID, thresholdUsd: 30 });
    expect(isError).toBe(false);
    expect(sentCalls()).toEqual([
      { method: "GET", path: ORGANIZATION_SETTINGS_PATH },
      {
        method: "PATCH",
        path: ORGANIZATION_SETTINGS_PATH,
        body: {
          lowBalanceLevelMode: "FIXED",
          fixedLevelUsd: 30,
          isLowBalanceEmailEnabled: false,
          autoTopUp: { isEnabled: true, amountUsd: 100 },
        },
      },
    ]);
    expect(output).toEqual(savedSettings);
  });

  it("returns the organization to its DEFAULT level for a null threshold", async () => {
    const fixedSettings = {
      ...ORGANIZATION_SETTINGS,
      lowBalanceLevelMode: "FIXED",
      fixedLevelUsd: 30,
      autoTopUp: { isEnabled: false, amountUsd: null, savedCard: null },
    };
    answerWith(fixedSettings, ORGANIZATION_SETTINGS);
    await runTool(UPDATE_TOOL_NAME, { organizationId: ORGANIZATION_ID, thresholdUsd: null });
    expect(sentCalls()[1]).toEqual({
      method: "PATCH",
      path: ORGANIZATION_SETTINGS_PATH,
      body: {
        lowBalanceLevelMode: "DEFAULT",
        isLowBalanceEmailEnabled: false,
        autoTopUp: { isEnabled: false },
      },
    });
  });

  it("refuses isEnabled for an organization with a message naming thresholdUsd", async () => {
    const { isError, output } = await runTool(UPDATE_TOOL_NAME, {
      organizationId: ORGANIZATION_ID,
      isEnabled: false,
      thresholdUsd: 30,
    });
    expect(isError).toBe(true);
    expect(String(output.message)).toContain("isEnabled applies only to the personal low-balance alert");
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it("requires thresholdUsd for an organization", async () => {
    const { isError } = await runTool(UPDATE_TOOL_NAME, { organizationId: ORGANIZATION_ID });
    expect(isError).toBe(true);
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it("states the threshold is in dollars and that only Owners may change an organization's", () => {
    const description = getQaToolByName(UPDATE_TOOL_NAME)!.description;
    expect(description).toContain("US dollars");
    expect(description).toContain("only its Owners may change");
    expect(description).toContain("Response shape");
  });
});
