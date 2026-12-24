/**
 * Tests for the upstream client's wallet routes outside the wallet prefix: a user's own balance and an
 * organization wallet's balance, purchase and settings pass, each for its own methods, while the debit and organization admin routes stay closed.
 */

import { describe, expect, it, vi } from "vitest";

vi.mock("../shared/config.js", () => ({
  getConfig: () => ({
    logLevel: "silent",
    serverName: "test",
    serverVersion: "0.0.0",
    e2e: { promptServiceBaseUrl: "http://test.invalid", requestTimeoutMs: 1000, workflowTimeoutMs: 5000 },
  }),
}));

vi.mock("../shared/logger.js", () => {
  const noop = () => undefined;
  const fakeLogger = { info: noop, warn: noop, error: noop, debug: noop, verbose: noop, silly: noop, child: () => fakeLogger };
  return { getLogger: () => fakeLogger, createChildLogger: () => fakeLogger, resetLogger: noop };
});

const ORGANIZATION_PATH = "/v1/protected/organizations/55555555-5555-4555-8555-555555555555";

const executeAsync = async (method: string, path: string) => {
  const { PromptServiceClient } = await import("../mcp/e2e/upstream-client.js");
  const client = new PromptServiceClient();
  // The instance builds its own axios client; answer every request it lets through.
  (client as unknown as { httpClient: { request: () => Promise<unknown> } }).httpClient = {
    request: () => Promise.resolve({ status: 200, data: {}, headers: {} }),
  };
  return client.execute({ method: method, path: path } as never, { bearerToken: "token" } as never, "correlation-1");
};

describe("upstream wallet routes", () => {
  it.each([
    ["GET", "/v1/protected/users/auth0%7Cuser-1/wallet/balance"],
    ["GET", `${ORGANIZATION_PATH}/wallet/balance`],
    ["POST", `${ORGANIZATION_PATH}/wallet/topup`],
    ["GET", `${ORGANIZATION_PATH}/wallet/settings`],
    ["PATCH", `${ORGANIZATION_PATH}/wallet/settings`],
  ])("lets %s %s through", async (method, path) => {
    await expect(executeAsync(method, path)).resolves.toMatchObject({ statusCode: 200 });
  });

  it.each([
    ["POST", "/v1/protected/users/auth0%7Cuser-1/wallet/balance/debit"],
    ["GET", "/v1/protected/users/auth0%7Cuser-1/profile"],
    ["GET", `${ORGANIZATION_PATH}/wallet/transactions`],
    ["POST", `${ORGANIZATION_PATH}/members`],
    ["GET", `${ORGANIZATION_PATH}/wallet/balance/extra`],
    ["GET", `${ORGANIZATION_PATH}/wallet/topup`],
    ["DELETE", `${ORGANIZATION_PATH}/wallet/settings`],
    ["POST", "/v1/protected/organizations/org-1/wallet/topup"],
  ])("keeps %s %s closed", async (method, path) => {
    await expect(executeAsync(method, path)).rejects.toThrow("is not allowed");
  });
});
