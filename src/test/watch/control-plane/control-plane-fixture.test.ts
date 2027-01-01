import { existsSync, readdirSync, readFileSync, rmSync } from "fs";
import { dirname, isAbsolute, join, relative } from "path";
import { fileURLToPath } from "url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PreferenceKey, PreferenceValue } from "../../../../packages/mcps/src/shared/preferences-types.js";
import { WatchCapability } from "../../../watch/capabilities/types.js";
import { MODE_HEADER_NAME, TOKEN_COOKIE_NAME, TOKEN_HEADER_NAME } from "../../../watch/control-plane/constants.js";
import { loadPageFiles, startControlPlane } from "../../../watch/control-plane/control-plane-server.js";
import { writeControlPlaneState } from "../../../watch/control-plane/control-plane-state.js";
import {
  FIXTURE_BUSY_SESSION,
  FIXTURE_IDLE_SESSION,
  FIXTURE_PULL_REQUESTS,
  FIXTURE_TURNED_BUSY_SESSION,
} from "../../../watch/control-plane/fixture/constants.js";
import { createFixtureControlPlane } from "../../../watch/control-plane/fixture/fixture-control-plane.js";
import { fixtureDirOf, fixturePathsOf } from "../../../watch/control-plane/fixture/fixture-home.js";
import type { FixtureControlPlane } from "../../../watch/control-plane/fixture/types.js";
import type { ControlPlaneOverview, RunningControlPlane } from "../../../watch/control-plane/types.js";
import { readRecentWatchEvents } from "../../../watch/ledger.js";
import { WatchEventKind } from "../../../watch/types.js";
import { makeTempDir } from "../fixtures.js";
import { fixtureDeps, sendHttp } from "./control-plane-fixtures.js";

const PAGE_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "scripts", "muggle-watch", "control-plane");
const TOKEN = "fixture-test-token-0123456789abcdefghij";
const authorized = { [TOKEN_HEADER_NAME]: TOKEN, Cookie: `${TOKEN_COOKIE_NAME}=${TOKEN}` };
const createdDirs: string[] = [];
const running: RunningControlPlane[] = [];
let sentinelHome: string;

beforeEach(() => {
  // A home the fixture must never touch: any read or write of the user's folders would land here.
  sentinelHome = makeTempDir("fixture-sentinel-home");
  createdDirs.push(sentinelHome);
  vi.stubEnv("HOME", sentinelHome);
  vi.stubEnv("USERPROFILE", sentinelHome);
  vi.stubEnv("CLAUDE_CONFIG_DIR", join(sentinelHome, ".claude"));
  vi.stubEnv("CODEX_HOME", join(sentinelHome, ".codex"));
});

afterEach(async () => {
  for (const server of running.splice(0)) await server.stop();
  vi.unstubAllEnvs();
  for (const dir of createdDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function newFixture(): FixtureControlPlane {
  const tempDir = makeTempDir("fixture-temp");
  createdDirs.push(tempDir);
  return createFixtureControlPlane(tempDir, () => Date.parse("2026-12-31T09:00:00Z"));
}

async function serveFixture(fixture: FixtureControlPlane): Promise<RunningControlPlane> {
  const server = await startControlPlane({ deps: fixture.deps, pageFiles: loadPageFiles(PAGE_DIR), idleTimeoutMs: 60_000, token: TOKEN });
  running.push(server);
  return server;
}

function isInside(candidatePath: string, dir: string): boolean {
  const relativePath = relative(dir, candidatePath);
  return relativePath === "" || (!relativePath.startsWith("..") && !isAbsolute(relativePath));
}

async function callApi(port: number, method: string, path: string, body?: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
  const answer = await sendHttp(port, {
    method: method,
    path: `/api/v1${path}`,
    headers: { ...authorized, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: answer.status, body: JSON.parse(answer.body) as Record<string, unknown> };
}

async function overviewOf(port: number): Promise<ControlPlaneOverview> {
  return (await callApi(port, "GET", "/overview")).body as unknown as ControlPlaneOverview;
}

function refusalEvents(fixture: FixtureControlPlane) {
  return readRecentWatchEvents(fixture.deps.paths.watchDir, 1000).filter(
    (event) => event.kind === WatchEventKind.GuardRefused || event.kind === WatchEventKind.ExecutableRefused,
  );
}

describe("muggle watch ui --fixture", () => {
  it("keeps every path and every guard root inside its own temp folder", () => {
    const fixture = newFixture();
    expect(isInside(fixture.fixtureDir, dirname(fixture.fixtureDir))).toBe(true);
    for (const path of Object.values(fixture.deps.paths)) expect(isInside(path, fixture.fixtureDir), path).toBe(true);
    expect(fixture.deps.roots.length).toBeGreaterThan(0);
    for (const root of fixture.deps.roots) expect(isInside(root.path, fixture.fixtureDir), root.path).toBe(true);
  });

  it("never touches the real home: every route leaves the home untouched, starts no program and logs no refusal", async () => {
    const fixture = newFixture();
    const server = await serveFixture(fixture);
    const seededRefusals = refusalEvents(fixture).length;
    const answers = [
      await callApi(server.port, "GET", "/overview"),
      await callApi(server.port, "GET", "/local-e2e"),
      await callApi(server.port, "POST", "/capabilities", { capability: WatchCapability.RestoreSessions, value: PreferenceValue.Always }),
      await callApi(server.port, "POST", "/sessions/restart", { sessionId: FIXTURE_IDLE_SESSION.shortId }),
      await callApi(server.port, "POST", "/sessions/restart", { sessionId: FIXTURE_TURNED_BUSY_SESSION.shortId }),
      await callApi(server.port, "POST", "/sessions/keep-down", { sessionId: FIXTURE_BUSY_SESSION.shortId, isKeptDown: true }),
      await callApi(server.port, "POST", "/sessions/keep-down", { sessionId: FIXTURE_BUSY_SESSION.shortId, isKeptDown: false }),
      await callApi(server.port, "POST", "/pull-requests/arm", { url: FIXTURE_PULL_REQUESTS[0].url }),
      await callApi(server.port, "POST", "/service/uninstall", { confirm: true }),
      await callApi(server.port, "POST", "/service/install", {}),
      await callApi(server.port, "POST", "/tick", {}),
    ];
    expect(answers.map((answer) => answer.status)).toEqual(answers.map(() => 200));
    expect(readdirSync(sentinelHome)).toEqual([]);
    expect(refusalEvents(fixture)).toHaveLength(seededRefusals);
    expect(new Set(fixture.commandCalls.map((call) => call.executable))).toEqual(new Set(["claude", "gh"]));
  });

  it("acts on the fixture alone: switches, restarts, keep-down, arming and the scheduler change fixture state", async () => {
    const fixture = newFixture();
    const server = await serveFixture(fixture);

    await callApi(server.port, "POST", "/capabilities", { capability: WatchCapability.AlignTitles, value: PreferenceValue.Always });
    const preferences = JSON.parse(readFileSync(join(fixture.deps.paths.muggleDataDir, "preferences.json"), "utf-8")) as Record<string, string>;
    expect(preferences[PreferenceKey.WatchAlignTitles]).toBe(PreferenceValue.Always);
    expect((await overviewOf(server.port)).capabilities.find((state) => state.capability === WatchCapability.AlignTitles)?.preferenceValue).toBe(PreferenceValue.Always);

    expect((await callApi(server.port, "POST", "/sessions/restart", { sessionId: FIXTURE_IDLE_SESSION.shortId })).body).toMatchObject({ isDone: true });
    expect(fixture.commandCalls).toContainEqual(expect.objectContaining({ executable: "claude", args: ["respawn", FIXTURE_IDLE_SESSION.shortId] }));

    await callApi(server.port, "POST", "/sessions/keep-down", { sessionId: FIXTURE_IDLE_SESSION.shortId, isKeptDown: true });
    expect((await overviewOf(server.port)).sessions.find((row) => row.sessionId === FIXTURE_IDLE_SESSION.sessionId)?.isKeptDown).toBe(true);
    expect((await callApi(server.port, "POST", "/sessions/restart", { sessionId: FIXTURE_IDLE_SESSION.shortId })).body).toMatchObject({
      isDone: false,
      message: "on the keep-down list; release it first",
    });

    expect((await callApi(server.port, "POST", "/pull-requests/arm", { url: FIXTURE_PULL_REQUESTS[0].url })).body).toMatchObject({ isDone: true });
    expect(fixture.launchedLoopUrls).toEqual([FIXTURE_PULL_REQUESTS[0].url]);
    expect(readdirSync(fixture.deps.paths.slotsDir)).toHaveLength(1);
    expect((await overviewOf(server.port)).pullRequests.find((row) => row.url === FIXTURE_PULL_REQUESTS[0].url)?.isArmable).toBe(false);

    expect((await overviewOf(server.port)).service.isInstalled).toBe(true);
    expect((await callApi(server.port, "POST", "/service/uninstall", {})).status).toBe(400);
    await callApi(server.port, "POST", "/service/uninstall", { confirm: true });
    expect((await overviewOf(server.port)).service.isInstalled).toBe(false);
    expect((await callApi(server.port, "POST", "/service/install", {})).body).toMatchObject({ isDone: true, message: expect.stringContaining("nothing real was installed") });
  });

  it("refuses a restart once the session's turn has started, and keeps the busy session's restart disabled", async () => {
    const fixture = newFixture();
    const server = await serveFixture(fixture);
    expect((await callApi(server.port, "POST", "/sessions/restart", { sessionId: FIXTURE_TURNED_BUSY_SESSION.shortId })).body).toMatchObject({
      isDone: false,
      message: "busy: a turn is in flight",
    });
    const rows = (await overviewOf(server.port)).sessions;
    expect(rows.find((row) => row.sessionId === FIXTURE_BUSY_SESSION.sessionId)?.activity).toBe("busy");
    expect(fixture.commandCalls.filter((call) => call.args[0] === "respawn")).toEqual([]);
  });

  it("labels itself FIXTURE in the page title, a banner and every response, and live mode shows neither", async () => {
    const fixture = newFixture();
    const server = await serveFixture(fixture);
    const page = await sendHttp(server.port, { path: "/", headers: { Cookie: `${TOKEN_COOKIE_NAME}=${TOKEN}` } });
    expect(page.body).toContain("<title>Muggle Watch (FIXTURE)</title>");
    expect(page.body).toContain('id="mode-banner"');
    expect(page.headers[MODE_HEADER_NAME]).toBe("fixture");
    expect((await overviewOf(server.port)).mode).toBe("fixture");

    const live = fixtureDeps();
    createdDirs.push(live.root);
    const liveServer = await startControlPlane({ deps: live.deps, pageFiles: loadPageFiles(PAGE_DIR), idleTimeoutMs: 60_000, token: TOKEN });
    running.push(liveServer);
    const livePage = await sendHttp(liveServer.port, { path: "/", headers: { Cookie: `${TOKEN_COOKIE_NAME}=${TOKEN}` } });
    expect(livePage.body).toContain("<title>Muggle Watch</title>");
    expect(livePage.body).not.toContain("mode-banner");
    expect(livePage.body).not.toContain("__MUGGLE_WATCH_");
    expect(livePage.headers[MODE_HEADER_NAME]).toBe("live");
  });

  it("checks the host, the origin and the token exactly as live mode does", async () => {
    const server = await serveFixture(newFixture());
    expect((await sendHttp(server.port, { path: "/", headers: { Host: "evil.example:80" } })).status).toBe(421);
    expect((await sendHttp(server.port, { path: "/api/v1/overview", headers: { ...authorized, Origin: "http://evil.example" } })).status).toBe(403);
    expect((await sendHttp(server.port, { path: "/api/v1/overview", headers: { Cookie: `${TOKEN_COOKIE_NAME}=${TOKEN}` } })).status).toBe(401);
    expect((await sendHttp(server.port, { path: "/" })).status).toBe(401);
    const handoff = await sendHttp(server.port, { path: `/?token=${TOKEN}` });
    expect(handoff.status).toBe(303);
    expect(String(handoff.headers["set-cookie"])).toContain("HttpOnly");
  });

  it("seeds the same sessions, pull requests and local E2E holder at every start", async () => {
    const first = await overviewOf((await serveFixture(newFixture())).port);
    const second = await overviewOf((await serveFixture(newFixture())).port);
    const comparable = (overview: ControlPlaneOverview) => ({
      sessions: overview.sessions,
      pullRequests: overview.pullRequests,
      holder: overview.localE2e?.holder?.sessionName,
      activity: overview.localE2e?.activity,
      isOccupiedIdle: overview.localE2e?.isOccupiedIdle,
      waiters: overview.localE2e?.waiters.length,
      lastTickAt: overview.service.lastTickAt,
    });
    expect(comparable(second)).toEqual(comparable(first));
    expect(comparable(first)).toMatchObject({ holder: FIXTURE_IDLE_SESSION.name, isOccupiedIdle: true, waiters: 1 });
    expect(first.sessions.map((row) => row.name)).toEqual(["csv export", "checkout flow", "pricing page", "release notes"]);
  });

  it("refuses to reseed a folder another fixture control plane is serving from", () => {
    const tempDir = makeTempDir("fixture-temp");
    createdDirs.push(tempDir);
    createFixtureControlPlane(tempDir);
    writeControlPlaneState(fixturePathsOf(fixtureDirOf(tempDir)).watchDir, { pid: process.ppid, port: 1, token: TOKEN, startedAt: "" });
    expect(() => createFixtureControlPlane(tempDir)).toThrow(/serving already/);
    expect(existsSync(join(fixtureDirOf(tempDir), "home"))).toBe(true);
  });
});
