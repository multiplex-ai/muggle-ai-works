import { beforeEach, describe, expect, it, vi } from "vitest";

// Load the real tool registry without the package.json / cloud client / auth
// side effects, the same stubs the tool-surface test uses.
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
  const fake = { info: noop, warn: noop, error: noop, debug: noop, verbose: noop, silly: noop, child: () => fake };
  return { getLogger: () => fake, createChildLogger: () => fake, resetLogger: noop };
});

vi.mock("../mcp/e2e/upstream-client.js", () => ({ getPromptServiceClient: () => ({ execute: vi.fn() }) }));
vi.mock("../shared/auth.js", () => ({ getCallerCredentialsAsync: vi.fn(async () => ({ bearerToken: "test-token" })) }));

const gmailMocks = vi.hoisted(() => ({ resolve: vi.fn() }));

vi.mock("../shared/gmail/index.js", () => ({
  GmailAccessTokenStatus: {
    Ok: "ok",
    NoGrant: "no-grant",
    NoClient: "no-client",
    NeedsReconnect: "needs-reconnect",
  },
  resolveGmailAccessToken: gmailMocks.resolve,
}));

const { getTool } = await import("../mcp/tools/local/tool-registry.js");
const { getLocalQaTools } = await import("../mcp/local/index.js");

const TOOL_NAME = "muggle-local-gmail-grant-access-token";

function runTool(input: unknown) {
  return getTool(TOOL_NAME)!.execute({ input: input, correlationId: "test" });
}

beforeEach(() => {
  gmailMocks.resolve.mockReset();
});

describe("muggle-local-gmail-grant-access-token", () => {
  it("is registered with a fully-local name the surface allows", () => {
    expect(getTool(TOOL_NAME)).toBeDefined();
    expect(TOOL_NAME).toMatch(/^muggle-(remote|local)-[a-z0-9-]+$/);
  });

  it("returns the minted token and connected email on success", async () => {
    gmailMocks.resolve.mockResolvedValue({
      status: "ok",
      emailAddress: "user@gmail.com",
      accessToken: "access-123",
      expiresAtMs: 1_800_000_000_000,
    });

    const result = await runTool({ projectId: "proj_1" });

    expect(gmailMocks.resolve).toHaveBeenCalledWith({ projectId: "proj_1" });
    expect(result.isError).toBe(false);
    expect(result.content).toContain("user@gmail.com");
    expect(result.content).toContain("access-123");
    expect(result.data).toMatchObject({
      status: "ok",
      emailAddress: "user@gmail.com",
      accessToken: "access-123",
      expiresAtMs: 1_800_000_000_000,
    });
  });

  it("errors with connect guidance when there is no local grant", async () => {
    gmailMocks.resolve.mockResolvedValue({ status: "no-grant" });

    const result = await runTool({ projectId: "proj_1" });

    expect(result.isError).toBe(true);
    expect(result.content).toContain("muggle gmail connect");
    expect(result.content).not.toContain("access");
  });

  it("errors with reconnect guidance when Google rejected the grant", async () => {
    gmailMocks.resolve.mockResolvedValue({ status: "needs-reconnect", emailAddress: "user@gmail.com" });

    const result = await runTool({ projectId: "proj_1" });

    expect(result.isError).toBe(true);
    expect(result.content).toMatch(/reconnect/i);
  });

  it("errors when the grant's client config is missing", async () => {
    gmailMocks.resolve.mockResolvedValue({ status: "no-client", emailAddress: "user@gmail.com" });

    const result = await runTool({ projectId: "proj_1" });

    expect(result.isError).toBe(true);
    expect(result.content).toContain("OAuth client");
  });

  it("rejects input without a projectId", async () => {
    await expect(runTool({})).rejects.toThrow();
  });

  it("is the only local tool whose structured result is forwarded to the host", () => {
    const forwardingToolNames = getLocalQaTools()
      .filter((tool) => tool.isStructuredContentForwarded === true)
      .map((tool) => tool.name);

    expect(forwardingToolNames).toEqual([TOOL_NAME]);
  });
});
