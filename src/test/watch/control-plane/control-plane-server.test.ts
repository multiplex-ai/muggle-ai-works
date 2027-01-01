import { rmSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { afterEach, describe, expect, it } from "vitest";
import { PAGE_TOKEN_PLACEHOLDER, TOKEN_COOKIE_NAME, TOKEN_HEADER_NAME } from "../../../watch/control-plane/constants.js";
import { isAllowedOrigin, isLoopbackHost, isTokenMatch, tokenCookieOf } from "../../../watch/control-plane/control-plane-security.js";
import { loadPageFiles, startControlPlane } from "../../../watch/control-plane/control-plane-server.js";
import type { RunningControlPlane } from "../../../watch/control-plane/types.js";
import { fixtureDeps, sendHttp as send } from "./control-plane-fixtures.js";

const PAGE_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "scripts", "muggle-watch", "control-plane");
const TOKEN = "test-token-value";
const running: RunningControlPlane[] = [];
const createdDirs: string[] = [];

afterEach(async () => {
  for (const server of running.splice(0)) await server.stop();
  for (const dir of createdDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function start(idleTimeoutMs = 60_000): Promise<RunningControlPlane> {
  const fixture = fixtureDeps();
  createdDirs.push(fixture.root);
  const server = await startControlPlane({ deps: fixture.deps, pageFiles: loadPageFiles(PAGE_DIR), idleTimeoutMs: idleTimeoutMs, token: TOKEN });
  running.push(server);
  return server;
}

const authorized = { [TOKEN_HEADER_NAME]: TOKEN, Cookie: `${TOKEN_COOKIE_NAME}=${TOKEN}` };

describe("control plane security helpers", () => {
  it("accept only this server's loopback host and own origin", () => {
    expect(isLoopbackHost("127.0.0.1:4100", 4100)).toBe(true);
    expect(isLoopbackHost("localhost:4100", 4100)).toBe(true);
    expect(isLoopbackHost("127.0.0.1:4101", 4100)).toBe(false);
    expect(isLoopbackHost("attacker.example:4100", 4100)).toBe(false);
    expect(isLoopbackHost(undefined, 4100)).toBe(false);
    expect(isAllowedOrigin(undefined, 4100)).toBe(true);
    expect(isAllowedOrigin("http://127.0.0.1:4100", 4100)).toBe(true);
    expect(isAllowedOrigin("https://attacker.example", 4100)).toBe(false);
    expect(isAllowedOrigin("null", 4100)).toBe(false);
  });

  it("compare tokens exactly and read the cookie by name", () => {
    expect(isTokenMatch(TOKEN, TOKEN)).toBe(true);
    expect(isTokenMatch(`${TOKEN}x`, TOKEN)).toBe(false);
    expect(isTokenMatch(undefined, TOKEN)).toBe(false);
    expect(tokenCookieOf(`other=1; ${TOKEN_COOKIE_NAME}=${TOKEN}`)).toBe(TOKEN);
  });
});

describe("control plane server", () => {
  it("binds a free port on 127.0.0.1 only and prints a URL carrying the token", async () => {
    const server = await start();
    expect(server.port).toBeGreaterThan(0);
    expect(server.url).toBe(`http://127.0.0.1:${server.port}/?token=${TOKEN}`);
  });

  it("trades the URL's token for an HttpOnly same-site cookie, then serves the page with it", async () => {
    const server = await start();
    expect((await send(server.port, { path: "/" })).status).toBe(401);
    expect((await send(server.port, { path: "/?token=wrong" })).status).toBe(401);
    const traded = await send(server.port, { path: `/?token=${TOKEN}` });
    expect(traded.status).toBe(303);
    expect(traded.headers.location).toBe("/");
    expect(String(traded.headers["set-cookie"])).toContain("HttpOnly; SameSite=Strict");
    const page = await send(server.port, { path: "/", headers: { Cookie: `${TOKEN_COOKIE_NAME}=${TOKEN}` } });
    expect(page.status).toBe(200);
    expect(page.body).toContain(`content="${TOKEN}"`);
    expect(page.body).not.toContain(PAGE_TOKEN_PLACEHOLDER);
    expect(String(page.headers["content-security-policy"])).toContain("default-src 'none'");
  });

  it("requires the token in both the header and the cookie for every API call", async () => {
    const server = await start();
    expect((await send(server.port, { path: "/api/v1/overview" })).status).toBe(401);
    expect((await send(server.port, { path: "/api/v1/overview", headers: { [TOKEN_HEADER_NAME]: TOKEN } })).status).toBe(401);
    expect((await send(server.port, { path: "/api/v1/overview", headers: { Cookie: `${TOKEN_COOKIE_NAME}=${TOKEN}` } })).status).toBe(401);
    expect((await send(server.port, { path: "/api/v1/overview", headers: authorized })).status).toBe(200);
  });

  it("refuses a request naming another host or coming from another origin, token or not", async () => {
    const server = await start();
    expect((await send(server.port, { path: "/api/v1/overview", headers: { ...authorized, Host: `rebound.example:${server.port}` } })).status).toBe(421);
    expect((await send(server.port, { path: "/api/v1/overview", headers: { ...authorized, Origin: "https://attacker.example" } })).status).toBe(403);
  });

  it("takes only JSON bodies on API posts", async () => {
    const server = await start();
    const asForm = await send(server.port, { method: "POST", path: "/api/v1/tick", headers: { ...authorized, "Content-Type": "text/plain" }, body: "x" });
    expect(asForm.status).toBe(415);
  });

  it("stops on the page's shutdown call", async () => {
    const server = await start();
    const stopped = await send(server.port, { method: "POST", path: "/api/v1/shutdown", headers: { ...authorized, "Content-Type": "application/json" }, body: "{}" });
    expect(stopped.status).toBe(200);
    await expect(server.closed).resolves.toBeUndefined();
  });

  it("stops by itself once idle past its timeout", async () => {
    const server = await start(50);
    await expect(server.closed).resolves.toBeUndefined();
  });
});
