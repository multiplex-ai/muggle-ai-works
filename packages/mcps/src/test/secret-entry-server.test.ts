/**
 * The one-shot entry server: token, origin and host checks, the page's CSP, resubmitting failed fields, and the
 * settle rules for save, cancel, timeout and stop.
 */
import * as http from "node:http";
import * as net from "node:net";

import { afterEach, describe, expect, it, vi } from "vitest";

const cryptoSpies = vi.hoisted(() => ({ timingSafeEqualCalls: 0 }));

vi.mock("node:crypto", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:crypto")>();
  return {
    ...actual,
    timingSafeEqual: (left: NodeJS.ArrayBufferView, right: NodeJS.ArrayBufferView) => {
      cryptoSpies.timingSafeEqualCalls += 1;
      return actual.timingSafeEqual(left, right);
    },
  };
});

import { isSecretEntryTokenValid, startSecretEntryServer } from "../mcp/local/services/secret-entry/secret-entry-server.js";
import { SECRET_ENTRY_TOKEN_HEADER } from "../mcp/local/services/secret-entry/secret-entry-constants.js";
import {
  SecretEntryFieldOutcome,
  SecretEntryStatus,
  type ISecretEntryServer,
  type ISecretEntrySubmittedField,
  type SecretEntryFieldStorer,
} from "../mcp/local/services/secret-entry/secret-entry-types.js";

interface IHttpReply {
  statusCode: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

const runningServers: ISecretEntryServer[] = [];

afterEach(async () => {
  await Promise.all(runningServers.splice(0).map((entryServer) => entryServer.stop()));
});

function sendRequest(params: {
  port: number;
  method: string;
  path: string;
  headers?: Record<string, string>;
  body?: string;
}): Promise<IHttpReply> {
  return new Promise((resolve, reject) => {
    const outgoing = http.request(
      { host: "127.0.0.1", port: params.port, method: params.method, path: params.path, headers: params.headers, agent: false },
      (incoming) => {
        let body = "";
        incoming.on("data", (chunk: Buffer) => {
          body += chunk.toString("utf8");
        });
        incoming.on("end", () => resolve({ statusCode: incoming.statusCode ?? 0, headers: incoming.headers, body: body }));
      },
    );
    outgoing.on("error", reject);
    outgoing.end(params.body);
  });
}

function tokenOf(entryServer: ISecretEntryServer): string {
  return entryServer.entryUrl.split("#")[1];
}

function pageHeaders(entryServer: ISecretEntryServer, overrides: Record<string, string> = {}): Record<string, string> {
  return {
    "Content-Type": "application/json",
    Origin: `http://127.0.0.1:${entryServer.port}`,
    [SECRET_ENTRY_TOKEN_HEADER]: tokenOf(entryServer),
    ...overrides,
  };
}

function submit(entryServer: ISecretEntryServer, submittedFields: ISecretEntrySubmittedField[], headerOverrides = {}) {
  return sendRequest({
    port: entryServer.port,
    method: "POST",
    path: "/submit",
    headers: pageHeaders(entryServer, headerOverrides),
    body: JSON.stringify({ fields: submittedFields }),
  });
}

async function startServer(params: { storeFields?: SecretEntryFieldStorer; timeoutMs?: number; fieldNames?: string[] } = {}) {
  const storeFields: SecretEntryFieldStorer =
    params.storeFields ??
    (async (submittedFields) =>
      submittedFields.map((submittedField) => ({
        name: submittedField.name,
        outcome: SecretEntryFieldOutcome.Created,
        secretId: `id-${submittedField.name}`,
      })));
  const entryServer = await startSecretEntryServer({
    fieldNames: params.fieldNames ?? ["login_email", "login_password"],
    renderPage: (cspNonce) => `<html><script nonce="${cspNonce}"></script></html>`,
    storeFields: storeFields,
    timeoutMs: params.timeoutMs ?? 60_000,
  });
  runningServers.push(entryServer);
  return entryServer;
}

describe("isSecretEntryTokenValid", () => {
  it("accepts only the exact token, comparing equal-length tokens in constant time", () => {
    cryptoSpies.timingSafeEqualCalls = 0;
    expect(isSecretEntryTokenValid("abc123", "abc123")).toBe(true);
    expect(isSecretEntryTokenValid("abc124", "abc123")).toBe(false);
    expect(cryptoSpies.timingSafeEqualCalls).toBe(2);
    expect(isSecretEntryTokenValid("abc", "abc123")).toBe(false);
    expect(isSecretEntryTokenValid(undefined, "abc123")).toBe(false);
  });
});

describe("startSecretEntryServer", () => {
  it("binds 127.0.0.1 on a random port and keeps the token in the URL fragment only", async () => {
    const entryServer = await startServer();
    expect(entryServer.port).toBeGreaterThan(0);
    expect(entryServer.entryUrl).toMatch(new RegExp(`^http://127\\.0\\.0\\.1:${entryServer.port}/#[A-Za-z0-9_-]{43}$`));
    expect(entryServer.displayUrl).toBe(`http://127.0.0.1:${entryServer.port}/`);
  });

  it("serves the page under a per-response CSP nonce", async () => {
    const entryServer = await startServer();
    const firstPage = await sendRequest({ port: entryServer.port, method: "GET", path: "/" });
    const secondPage = await sendRequest({ port: entryServer.port, method: "GET", path: "/" });
    const firstNonce = /nonce="([^"]+)"/.exec(firstPage.body)?.[1];
    expect(firstPage.statusCode).toBe(200);
    expect(firstPage.headers["content-security-policy"]).toContain(`script-src 'nonce-${firstNonce}'`);
    expect(firstPage.headers["cache-control"]).toBe("no-store");
    expect(secondPage.body).not.toContain(`nonce="${firstNonce}"`);
  });

  it("rejects a submit without the token, with a wrong token, from another origin, or for another host", async () => {
    const storeFields = vi.fn<SecretEntryFieldStorer>(async () => []);
    const entryServer = await startServer({ storeFields: storeFields });
    const fields = [{ name: "login_email", value: "a@example.com" }];
    const headersWithoutToken = pageHeaders(entryServer);
    delete headersWithoutToken[SECRET_ENTRY_TOKEN_HEADER];

    const noToken = await sendRequest({
      port: entryServer.port,
      method: "POST",
      path: "/submit",
      headers: headersWithoutToken,
      body: JSON.stringify({ fields: fields }),
    });
    const wrongToken = await submit(entryServer, fields, { [SECRET_ENTRY_TOKEN_HEADER]: "x".repeat(43) });
    const otherOrigin = await submit(entryServer, fields, { Origin: "http://evil.example" });
    const reboundHost = await submit(entryServer, fields, { Host: `evil.example:${entryServer.port}` });
    const reboundPage = await sendRequest({
      port: entryServer.port,
      method: "GET",
      path: "/",
      headers: { Host: `evil.example:${entryServer.port}` },
    });

    expect(noToken.statusCode).toBe(401);
    expect(wrongToken.statusCode).toBe(401);
    expect(otherOrigin.statusCode).toBe(403);
    expect(reboundHost.statusCode).toBe(403);
    expect(reboundPage.statusCode).toBe(403);
    expect(storeFields).not.toHaveBeenCalled();
  });

  it("rejects a field the entry did not ask for", async () => {
    const entryServer = await startServer();
    const reply = await submit(entryServer, [{ name: "something_else", value: "x" }]);
    expect(reply.statusCode).toBe(400);
  });

  it("settles created once every field is stored, then refuses a second submit", async () => {
    const entryServer = await startServer();
    const reply = await submit(entryServer, [
      { name: "login_email", value: "a@example.com" },
      { name: "login_password", value: "hunter2" },
    ]);

    expect(reply.statusCode).toBe(200);
    expect(JSON.parse(reply.body).status).toBe("created");
    await expect(entryServer.outcome).resolves.toEqual({
      status: SecretEntryStatus.Created,
      fields: [
        { name: "login_email", outcome: SecretEntryFieldOutcome.Created, secretId: "id-login_email" },
        { name: "login_password", outcome: SecretEntryFieldOutcome.Created, secretId: "id-login_password" },
      ],
    });

    const secondSubmit = await submit(entryServer, [{ name: "login_email", value: "b@example.com" }]).catch(
      (error: NodeJS.ErrnoException) => ({ statusCode: error.code }),
    );
    expect([410, "ECONNREFUSED", "ECONNRESET"]).toContain(secondSubmit.statusCode);
  });

  it("keeps serving after a partial failure and stores only the fields resubmitted", async () => {
    const storedNames: string[][] = [];
    let attempt = 0;
    const entryServer = await startServer({
      storeFields: async (submittedFields) => {
        attempt += 1;
        storedNames.push(submittedFields.map((submittedField) => submittedField.name));
        return submittedFields.map((submittedField) =>
          attempt === 1 && submittedField.name === "login_password"
            ? { name: submittedField.name, outcome: SecretEntryFieldOutcome.Failed, error: "Upload failed." }
            : { name: submittedField.name, outcome: SecretEntryFieldOutcome.Created, secretId: `id-${submittedField.name}` },
        );
      },
    });

    const firstReply = await submit(entryServer, [
      { name: "login_email", value: "a@example.com" },
      { name: "login_password", value: "typo" },
    ]);
    expect(JSON.parse(firstReply.body).status).toBe("incomplete");

    const secondReply = await submit(entryServer, [
      { name: "login_email", value: "a@example.com" },
      { name: "login_password", value: "hunter2" },
    ]);
    expect(JSON.parse(secondReply.body).status).toBe("created");
    expect(storedNames).toEqual([["login_email", "login_password"], ["login_password"]]);
    expect((await entryServer.outcome).status).toBe(SecretEntryStatus.Created);
  });

  it("settles cancelled with no fields when the page cancels before any submit", async () => {
    const storeFields = vi.fn<SecretEntryFieldStorer>(async () => []);
    const entryServer = await startServer({ storeFields: storeFields });
    const reply = await sendRequest({
      port: entryServer.port,
      method: "POST",
      path: "/cancel",
      headers: pageHeaders(entryServer),
      body: "{}",
    });

    expect(reply.statusCode).toBe(200);
    await expect(entryServer.outcome).resolves.toEqual({ status: SecretEntryStatus.Cancelled, fields: [] });
    expect(storeFields).not.toHaveBeenCalled();
  });

  it("settles timed-out with no fields when nobody submits in time", async () => {
    const entryServer = await startServer({ timeoutMs: 50 });
    await expect(entryServer.outcome).resolves.toEqual({ status: SecretEntryStatus.TimedOut, fields: [] });
  });

  it("settles failed with per-field outcomes when it times out after a partial save", async () => {
    const entryServer = await startServer({
      timeoutMs: 400,
      storeFields: async (submittedFields) =>
        submittedFields.map((submittedField) => ({
          name: submittedField.name,
          outcome: SecretEntryFieldOutcome.Created,
          secretId: `id-${submittedField.name}`,
        })),
    });
    await submit(entryServer, [{ name: "login_email", value: "a@example.com" }]);

    const settled = await entryServer.outcome;
    expect(settled.status).toBe(SecretEntryStatus.Failed);
    expect(settled.fields).toEqual([
      { name: "login_email", outcome: SecretEntryFieldOutcome.Created, secretId: "id-login_email" },
      { name: "login_password", outcome: SecretEntryFieldOutcome.Failed, error: "Not stored before the entry closed." },
    ]);
  });

  it("answers 410 to a request that finishes arriving after the outcome settled", async () => {
    const entryServer = await startServer();
    const lateSocket = net.connect(entryServer.port, "127.0.0.1");
    await new Promise<void>((resolve) => lateSocket.once("connect", () => resolve()));
    // Headers half sent, so the connection is mid-request when the entry settles.
    lateSocket.write(`GET / HTTP/1.1\r\nHost: 127.0.0.1:${entryServer.port}\r\n`);
    await new Promise((resolve) => setTimeout(resolve, 50));

    await sendRequest({ port: entryServer.port, method: "POST", path: "/cancel", headers: pageHeaders(entryServer), body: "{}" });
    await expect(entryServer.outcome).resolves.toEqual({ status: SecretEntryStatus.Cancelled, fields: [] });

    const lateReply = await new Promise<string>((resolve) => {
      let received = "";
      lateSocket.on("data", (chunk: Buffer) => {
        received += chunk.toString("utf8");
      });
      lateSocket.on("close", () => resolve(received));
      lateSocket.write("Connection: close\r\n\r\n");
    });
    expect(lateReply).toMatch(/^HTTP\/1\.1 410/);
  });
});
