import { rmSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath, pathToFileURL } from "url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TOKEN_COOKIE_NAME } from "../../../watch/control-plane/constants.js";
import { loadPageFiles, startControlPlane } from "../../../watch/control-plane/control-plane-server.js";
import { FIXTURE_BUSY_SESSION, FIXTURE_IDLE_SESSION, FIXTURE_PULL_REQUESTS } from "../../../watch/control-plane/fixture/constants.js";
import { createFixtureControlPlane } from "../../../watch/control-plane/fixture/fixture-control-plane.js";
import type { RunningControlPlane } from "../../../watch/control-plane/types.js";
import { makeTempDir } from "../fixtures.js";

const PAGE_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "scripts", "muggle-watch", "control-plane");
const TOKEN = "app-test-token-0123456789abcdefghijklmnop";
const realFetch = globalThis.fetch;
const createdDirs: string[] = [];
let server: RunningControlPlane;
let importCount = 0;

interface SentRequest {
  method: string;
  path: string;
  contentType?: string;
  body?: string;
  status: number;
}

type Listener = (event: unknown) => void;

// The handful of DOM the page script touches, with its listeners reachable so a test can click.
function fakeDocument() {
  const listenersByElement = new Map<string, Map<string, Listener>>();
  const element = (id: string) => ({
    id: id,
    innerHTML: "",
    textContent: "",
    addEventListener: (type: string, listener: Listener) => {
      const listeners = listenersByElement.get(id) ?? new Map<string, Listener>();
      listeners.set(type, listener);
      listenersByElement.set(id, listeners);
    },
  });
  const elements = new Map(["panels", "status", "stop"].map((id) => [id, element(id)]));
  return {
    document: {
      querySelector: () => ({ getAttribute: () => TOKEN }),
      getElementById: (id: string) => elements.get(id) ?? null,
    },
    statusText: () => elements.get("status")?.textContent ?? "",
    fire: (id: string, type: string, event: unknown) => listenersByElement.get(id)?.get(type)?.(event),
  };
}

// Every request the page sends, passed on to the real control plane with the cookie a browser would add.
function recordingFetch(sent: SentRequest[]) {
  return async (url: string, init: { method?: string; headers?: Record<string, string>; body?: string }) => {
    const path = url.replace(/^\/api\/v1/, "");
    const response = await realFetch(`http://127.0.0.1:${server.port}${url}`, {
      method: init.method,
      headers: { ...init.headers, Cookie: `${TOKEN_COOKIE_NAME}=${TOKEN}` },
      body: init.body,
    });
    sent.push({
      method: init.method ?? "GET",
      path: path,
      ...(init.headers?.["Content-Type"] === undefined ? {} : { contentType: init.headers["Content-Type"] }),
      ...(init.body === undefined ? {} : { body: init.body }),
      status: response.status,
    });
    return response;
  };
}

async function loadPage(sent: SentRequest[]) {
  const page = fakeDocument();
  vi.stubGlobal("document", page.document);
  vi.stubGlobal("fetch", recordingFetch(sent));
  importCount += 1;
  await import(`${pathToFileURL(join(PAGE_DIR, "app.js")).href}?instance=${importCount}`);
  await vi.waitFor(() => expect(sent.length).toBeGreaterThan(0));
  return page;
}

function button(dataset: Record<string, string>) {
  const target = { dataset: dataset };
  return { target: { closest: () => target } };
}

async function waitForPost(sent: SentRequest[], path: string, count = 1): Promise<SentRequest> {
  await vi.waitFor(() => expect(sent.filter((request) => request.method === "POST" && request.path === path).length).toBeGreaterThanOrEqual(count));
  return sent.filter((request) => request.method === "POST" && request.path === path)[count - 1];
}

beforeEach(async () => {
  // The page polls on intervals; frozen, they never fire during a test.
  vi.useFakeTimers({ toFake: ["setInterval"] });
  const tempDir = makeTempDir("control-plane-app");
  createdDirs.push(tempDir);
  const fixture = createFixtureControlPlane(tempDir);
  server = await startControlPlane({ deps: fixture.deps, pageFiles: loadPageFiles(PAGE_DIR), idleTimeoutMs: 60_000, token: TOKEN });
});

afterEach(async () => {
  await server.stop();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  for (const dir of createdDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("control plane page script", () => {
  it("reinstalls the service from the page after uninstalling it there", async () => {
    const sent: SentRequest[] = [];
    const page = await loadPage(sent);
    page.fire("panels", "click", button({ action: "uninstall" }));
    page.fire("panels", "click", button({ action: "uninstall-confirm" }));
    expect((await waitForPost(sent, "/service/uninstall")).status).toBe(200);
    page.fire("panels", "click", button({ action: "install" }));
    const install = await waitForPost(sent, "/service/install");
    expect(install.status).toBe(200);
    await vi.waitFor(() => expect(page.statusText()).toContain("nothing real was installed"));
  });

  it("sends every change as a JSON body with the JSON content type, so the server takes it", async () => {
    const sent: SentRequest[] = [];
    const page = await loadPage(sent);
    const clicks: Array<[Record<string, string>, string]> = [
      [{ action: "install" }, "/service/install"],
      [{ action: "tick" }, "/tick"],
      [{ action: "restart", session: FIXTURE_IDLE_SESSION.shortId ?? "" }, "/sessions/restart"],
      [{ action: "arm", url: FIXTURE_PULL_REQUESTS[0].url }, "/pull-requests/arm"],
    ];
    for (const [dataset, path] of clicks) {
      page.fire("panels", "click", button(dataset));
      await waitForPost(sent, path);
    }
    page.fire("panels", "change", { target: { dataset: { action: "switch", capability: "alignTitles" }, value: "always" } });
    await waitForPost(sent, "/capabilities");
    page.fire("panels", "change", { target: { dataset: { action: "keep-down", session: FIXTURE_BUSY_SESSION.shortId }, checked: true } });
    await waitForPost(sent, "/sessions/keep-down");
    page.fire("panels", "click", button({ action: "uninstall" }));
    page.fire("panels", "click", button({ action: "uninstall-confirm" }));
    await waitForPost(sent, "/service/uninstall");
    page.fire("stop", "click", {});
    await waitForPost(sent, "/shutdown");

    const posts = sent.filter((request) => request.method === "POST");
    expect(posts.map((request) => request.path).sort()).toEqual(
      ["/capabilities", "/pull-requests/arm", "/service/install", "/service/uninstall", "/sessions/keep-down", "/sessions/restart", "/shutdown", "/tick"].sort(),
    );
    for (const post of posts) {
      expect(post.contentType, post.path).toBe("application/json");
      expect(() => JSON.parse(post.body ?? ""), post.path).not.toThrow();
      expect(post.status, post.path).toBe(200);
    }
  });
});
