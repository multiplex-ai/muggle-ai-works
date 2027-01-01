import { readdirSync, rmSync } from "fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeTempDir } from "../watch/fixtures.js";
import { sendHttp } from "../watch/control-plane/control-plane-fixtures.js";

const opened: string[] = [];
vi.mock("../../watch/control-plane/browser-launcher.js", () => ({ openInBrowser: (url: string) => opened.push(url) }));

import { watchUiCommand } from "../../cli/watch-service-commands.js";
import { TOKEN_COOKIE_NAME, TOKEN_HEADER_NAME } from "../../watch/control-plane/constants.js";
import { readControlPlaneState } from "../../watch/control-plane/control-plane-state.js";
import { fixtureDirOf, fixturePathsOf } from "../../watch/control-plane/fixture/fixture-home.js";

const TOKEN = "smoke-test-token-0123456789abcdefghijkl";
let homeDir: string;
let tempDir: string;
let stdout: string;
let stderr: string;

beforeEach(() => {
  homeDir = makeTempDir("watch-ui-home");
  tempDir = makeTempDir("watch-ui-temp");
  // The real home must stay untouched; the OS temp dir is moved too, so the fixture folder is this test's own.
  vi.stubEnv("HOME", homeDir);
  vi.stubEnv("USERPROFILE", homeDir);
  vi.stubEnv("CLAUDE_CONFIG_DIR", "");
  vi.stubEnv("CODEX_HOME", "");
  vi.stubEnv("TMPDIR", tempDir);
  vi.stubEnv("TEMP", tempDir);
  vi.stubEnv("TMP", tempDir);
  opened.length = 0;
  stdout = "";
  stderr = "";
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout += String(chunk);
    return true;
  });
  vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr += String(chunk);
    return true;
  });
  process.exitCode = undefined;
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  process.exitCode = undefined;
  rmSync(homeDir, { recursive: true, force: true });
  rmSync(tempDir, { recursive: true, force: true });
});

async function waitForState(watchDir: string): Promise<{ port: number }> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const state = readControlPlaneState(watchDir);
    if (state !== undefined) return state;
    await new Promise((resolveWait) => setTimeout(resolveWait, 10));
  }
  throw new Error("the fixture control plane never recorded its state");
}

describe("muggle watch ui --fixture flags", () => {
  it.each([
    [{ fixture: true, open: true }, "--fixture opens no browser; add --allow-open"],
    [{ port: "47817" }, "apply only with --fixture"],
    [{ token: TOKEN }, "apply only with --fixture"],
    [{ fixture: true, token: "short" }, "--token takes at least 32"],
    [{ fixture: true, port: "80" }, "--port takes a whole number from 1024"],
  ])("refuses %j before serving or opening anything", async (flags, message) => {
    await watchUiCommand(flags);
    expect(process.exitCode).toBe(1);
    expect(stderr).toContain(message);
    expect(opened).toEqual([]);
    expect(readdirSync(tempDir)).toEqual([]);
  });
});

describe("muggle watch ui --fixture smoke", () => {
  it("serves the token address, the page and the API to a plain HTTP client, opens nothing, and stops on --stop", async () => {
    const serving = watchUiCommand({ fixture: true, token: TOKEN, idleMinutes: "5" });
    const watchDir = fixturePathsOf(fixtureDirOf()).watchDir;
    const { port } = await waitForState(watchDir);
    expect(stdout).toContain(`muggle watch ui (FIXTURE, sample data in ${fixtureDirOf()}`);
    expect(stdout).toContain(`http://127.0.0.1:${port}/?token=${TOKEN}`);

    const handoff = await sendHttp(port, { path: `/?token=${TOKEN}` });
    expect(handoff.status).toBe(303);
    const cookie = String(handoff.headers["set-cookie"]).split(";")[0];
    expect(cookie).toBe(`${TOKEN_COOKIE_NAME}=${TOKEN}`);
    const page = await sendHttp(port, { path: "/", headers: { Cookie: cookie } });
    expect(page.status).toBe(200);
    expect(page.body).toContain("Muggle Watch (FIXTURE)");
    const overview = await sendHttp(port, { path: "/api/v1/overview", headers: { Cookie: cookie, [TOKEN_HEADER_NAME]: TOKEN } });
    expect(overview.status).toBe(200);
    expect(JSON.parse(overview.body)).toMatchObject({ mode: "fixture", service: { isInstalled: true } });

    await watchUiCommand({ fixture: true, stop: true });
    await serving;
    expect(stdout).toContain("muggle watch ui: stopped");
    expect(opened).toEqual([]);
    expect(readdirSync(homeDir)).toEqual([]);
    expect(process.exitCode).toBeUndefined();
  });
});
