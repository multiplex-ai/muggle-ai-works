/**
 * Tests for the upstream client's storage proxy route: only its POST passes, and a binary call asks axios for the
 * raw bytes instead of parsed JSON.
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

const buildClientAsync = async () => {
  const { PromptServiceClient } = await import("../mcp/e2e/upstream-client.js");
  const client = new PromptServiceClient();
  const request = vi.fn(() => Promise.resolve({ status: 200, data: new ArrayBuffer(3), headers: {} }));
  (client as unknown as { httpClient: { request: typeof request } }).httpClient = { request: request };
  return { client: client, request: request };
};

describe("upstream storage proxy route", () => {
  it("lets POST through and requests the bytes raw for a binary call", async () => {
    const { client, request } = await buildClientAsync();

    await client.execute(
      { method: "POST", path: "/v1/protected/storage/proxy", body: { resourceUrl: "gs://b/f.jpg" }, isBinaryResponse: true },
      { bearerToken: "token" } as never,
      "correlation-1",
    );

    expect(request).toHaveBeenCalledWith(expect.objectContaining({ responseType: "arraybuffer" }));
  });

  it("leaves a JSON call's response type alone", async () => {
    const { client, request } = await buildClientAsync();

    await client.execute({ method: "GET", path: "/v1/protected/workflowRun/r1/live-steps" }, { bearerToken: "token" } as never, "c");

    expect(request).toHaveBeenCalledWith(expect.not.objectContaining({ responseType: expect.anything() }));
  });

  it.each([["GET"], ["DELETE"]])("keeps %s closed", async (method) => {
    const { client } = await buildClientAsync();

    await expect(
      client.execute({ method: method, path: "/v1/protected/storage/proxy" } as never, { bearerToken: "token" } as never, "c"),
    ).rejects.toThrow("is not allowed");
  });
});
