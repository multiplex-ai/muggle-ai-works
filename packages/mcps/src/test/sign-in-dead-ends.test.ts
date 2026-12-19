/**
 * Tests for a sign-in that can no longer complete.
 *
 * An expired or denied sign-in code used to come back from the poll tool as a plain, non-error result
 * with no "start again", and the login-wait timeout named a poll tool that does not exist.
 */

import * as fs from "fs";
import * as os from "os";
import * as path from "path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const dataDirHolder = vi.hoisted(() => ({ path: "" }));

vi.mock("../shared/data-dir.js", () => ({
  getDataDir: () => dataDirHolder.path,
}));

import { getConfig, resetConfig } from "../shared/config.js";
import { getAuthService, resetAuthService } from "../mcp/local/services/auth-service.js";
import { DeviceCodePollStatus } from "../mcp/local/types/index.js";
import { executeQaTool } from "../mcp/tools/e2e/tool-registry.js";

const DEVICE_CODE = "device-code-1";

function writePendingDeviceCode(): void {
  const pendingDeviceCodePath = path.join(
    path.dirname(getConfig().localQa.oauthSessionFilePath),
    "pending-device-code.json",
  );
  fs.mkdirSync(path.dirname(pendingDeviceCodePath), { recursive: true });
  fs.writeFileSync(
    pendingDeviceCodePath,
    JSON.stringify({
      deviceCode: DEVICE_CODE,
      userCode: "ABCD-EFGH",
      expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    }),
  );
}

function answerTokenEndpointWith(statusCode: number, responseBody: unknown): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(responseBody), { status: statusCode })),
  );
}

beforeEach(() => {
  dataDirHolder.path = fs.mkdtempSync(path.join(os.tmpdir(), "muggle-sign-in-dead-ends-"));
  resetConfig();
  resetAuthService();
  writePendingDeviceCode();
});

afterEach(() => {
  vi.unstubAllGlobals();
  fs.rmSync(dataDirHolder.path, { recursive: true, force: true });
  resetConfig();
  resetAuthService();
});

describe("muggle-remote-auth-poll on a code that can never complete", () => {
  it("fails on an expired code, says to start sign-in again, and forgets the dead code", async () => {
    answerTokenEndpointWith(403, { error: "expired_token" });

    const toolResult = await executeQaTool("muggle-remote-auth-poll", {}, "c-1");
    const output = JSON.parse(toolResult.content) as Record<string, unknown>;

    expect(toolResult.isError).toBe(true);
    expect(output.error).toBe("UNAUTHORIZED");
    expect(output.details).toEqual({ status: DeviceCodePollStatus.Expired });
    expect(output.message).toBe(
      "The sign-in code expired before sign-in finished. Sign in again with `muggle-remote-auth-login`.",
    );
    expect(getAuthService().getPendingDeviceCode()).toBeNull();
  });

  it("fails on a denied code the same way", async () => {
    answerTokenEndpointWith(403, { error: "access_denied", error_description: "User denied" });

    const toolResult = await executeQaTool("muggle-remote-auth-poll", {}, "c-2");
    const output = JSON.parse(toolResult.content) as Record<string, unknown>;

    expect(toolResult.isError).toBe(true);
    expect(output.details).toEqual({ status: DeviceCodePollStatus.Denied });
    expect(output.message).toBe("Sign-in was denied in the browser. Sign in again with `muggle-remote-auth-login`.");
    expect(getAuthService().getPendingDeviceCode()).toBeNull();
  });

  it("keeps a still-pending code a plain, non-error result", async () => {
    answerTokenEndpointWith(403, { error: "authorization_pending" });

    const toolResult = await executeQaTool("muggle-remote-auth-poll", {}, "c-3");

    expect(toolResult.isError).toBe(false);
    expect(JSON.parse(toolResult.content)).toMatchObject({ status: DeviceCodePollStatus.Pending });
    expect(getAuthService().getPendingDeviceCode()).toBe(DEVICE_CODE);
  });
});

describe("the login wait running out", () => {
  it("names the real poll tool", async () => {
    answerTokenEndpointWith(403, { error: "authorization_pending" });

    const waitOutcome = await getAuthService().waitForDeviceCodeAuthorization({
      deviceCode: DEVICE_CODE,
      intervalSeconds: 1,
      timeoutMs: 1,
    });

    expect(waitOutcome.status).toBe(DeviceCodePollStatus.Pending);
    expect(waitOutcome.message).toContain("`muggle-remote-auth-poll`");
    expect(waitOutcome.message).not.toContain("muggle_auth_poll");
  });
});
