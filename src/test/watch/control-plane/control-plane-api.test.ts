import { readFileSync, rmSync, writeFileSync } from "fs";
import { join } from "path";
import { afterEach, describe, expect, it } from "vitest";
import { PreferenceKey, PreferenceValue } from "../../../../packages/mcps/src/shared/preferences-types.js";
import { BYTES_PER_GB } from "../../../memory-wait/constants.js";
import { WatchCapability } from "../../../watch/capabilities/types.js";
import { handleApiRequest } from "../../../watch/control-plane/control-plane-api.js";
import { writeWatchSnapshot } from "../../../watch/ledger.js";
import { ClaudeProcessStatus, ClaudeTurnStatus, WatchEventKind } from "../../../watch/types.js";
import { fixtureDeps, fixtureSession, fixtureSnapshot } from "./control-plane-fixtures.js";

const createdDirs: string[] = [];

afterEach(() => {
  for (const dir of createdDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function setUp(sessions = [fixtureSession("idle-session-01", { cwd: "/repo" })]) {
  const fixture = fixtureDeps(sessions);
  createdDirs.push(fixture.root);
  writeWatchSnapshot(fixture.paths.watchDir, fixtureSnapshot(sessions));
  return fixture;
}

function post(path: string, body: unknown) {
  return { method: "POST", path: `/api/v1${path}`, query: new URLSearchParams(), body: body };
}

function guiEvents(watchDir: string): Array<{ kind: WatchEventKind; source?: string; subject?: string; message?: string }> {
  return readFileSync(join(watchDir, "events.jsonl"), "utf-8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line))
    .filter((event) => event.source === "gui");
}

describe("control plane API", () => {
  it("serves the overview with every panel's data", () => {
    const { deps } = setUp();
    const answer = handleApiRequest({ method: "GET", path: "/api/v1/overview", query: new URLSearchParams(), body: undefined }, deps);
    expect(answer.status).toBe(200);
    const overview = answer.body as Record<string, unknown>;
    expect(overview.mode).toBe("live");
    expect(Object.keys(overview).sort()).toEqual(
      ["audit", "capabilities", "eventKinds", "events", "isTickRunning", "localE2e", "mode", "pullRequests", "service", "sessions"].sort(),
    );
  });

  it("switches a capability through the shared preference key, reporting the value before and after, and logs it", () => {
    const { deps, paths } = setUp();
    const answer = handleApiRequest(post("/capabilities", { capability: WatchCapability.AlignTitles, value: PreferenceValue.Always }), deps);
    expect(answer.body).toMatchObject({
      isDone: true,
      switched: { preferenceKey: PreferenceKey.WatchAlignTitles, previousValue: PreferenceValue.Ask, resultingValue: PreferenceValue.Always },
    });
    expect(deps.writePreference).toHaveBeenCalledWith(PreferenceKey.WatchAlignTitles, PreferenceValue.Always);
    expect(guiEvents(paths.watchDir)).toContainEqual(expect.objectContaining({ kind: WatchEventKind.CapabilitySwitched, subject: PreferenceKey.WatchAlignTitles }));
  });

  it("rejects an unknown capability or value without writing", () => {
    const { deps } = setUp();
    expect(handleApiRequest(post("/capabilities", { capability: "everything", value: "always" }), deps).status).toBe(400);
    expect(handleApiRequest(post("/capabilities", { capability: WatchCapability.AlignTitles, value: "yes" }), deps).status).toBe(400);
    expect(deps.writePreference).not.toHaveBeenCalled();
  });

  it("restarts an idle session through the safe path and logs the request", () => {
    const { deps, paths, runner } = setUp();
    const answer = handleApiRequest(post("/sessions/restart", { sessionId: "idle-ses" }), deps);
    expect(answer.body).toMatchObject({ isDone: true });
    expect(runner.calls.filter((call) => call.args[0] === "respawn").map((call) => call.args[1])).toEqual(["idle-ses"]);
    expect(guiEvents(paths.watchDir).map((event) => event.kind)).toEqual([WatchEventKind.RestartRequested, WatchEventKind.Respawned]);
  });

  it("refuses to restart a busy session, a kept-down one, or any session below 2 GB free", () => {
    const busy = fixtureSession("busy-session-01", { cwd: "/repo", processStatus: ClaudeProcessStatus.Busy, turnStatus: ClaudeTurnStatus.Working });
    const { deps, runner } = setUp([busy, fixtureSession("idle-session-01", { cwd: "/repo" })]);
    expect(handleApiRequest(post("/sessions/restart", { sessionId: "busy-ses" }), deps).body).toMatchObject({ isDone: false, message: "busy: a turn is in flight" });
    handleApiRequest(post("/sessions/keep-down", { sessionId: "idle-ses", isKeptDown: true }), deps);
    expect(handleApiRequest(post("/sessions/restart", { sessionId: "idle-ses" }), deps).body).toMatchObject({ isDone: false });
    handleApiRequest(post("/sessions/keep-down", { sessionId: "idle-ses", isKeptDown: false }), deps);
    deps.readFreeMemoryBytes = () => 1.5 * BYTES_PER_GB;
    expect((handleApiRequest(post("/sessions/restart", { sessionId: "idle-ses" }), deps).body as { message: string }).message).toContain("below 2 GB");
    expect(runner.calls.some((call) => call.args[0] === "respawn")).toBe(false);
  });

  it("toggles keep-down and logs both directions", () => {
    const { deps, paths } = setUp();
    expect(handleApiRequest(post("/sessions/keep-down", { sessionId: "idle-ses", isKeptDown: true }), deps).body).toMatchObject({ isDone: true });
    expect(handleApiRequest(post("/sessions/keep-down", { sessionId: "idle-ses", isKeptDown: false }), deps).body).toMatchObject({ isDone: true });
    expect(guiEvents(paths.watchDir).map((event) => event.kind)).toEqual([WatchEventKind.SessionHeld, WatchEventKind.SessionReleased]);
    expect(handleApiRequest(post("/sessions/keep-down", { sessionId: "idle-ses" }), deps).status).toBe(400);
  });

  it("arms an unwatched pull request only under the owner the last pass found", () => {
    const { deps, paths } = setUp();
    expect(handleApiRequest(post("/pull-requests/arm", { url: "https://github.com/o/r/pull/7" }), deps).body).toMatchObject({ isDone: true });
    expect(deps.launchServiceLoop).toHaveBeenCalledWith(expect.stringContaining("r-pr7"), expect.objectContaining({ number: 7 }), "main", "owner-session-1");
    expect(handleApiRequest(post("/pull-requests/arm", { url: "https://github.com/o/r/pull/8" }), deps).body).toMatchObject({ isDone: false });
    expect(guiEvents(paths.watchDir)).toContainEqual(expect.objectContaining({ kind: WatchEventKind.PullRequestArmed, subject: "o/r#7" }));
  });

  it("installs, and uninstalls only with the confirm flag, logging each", () => {
    const { deps, paths } = setUp();
    expect(handleApiRequest(post("/service/install", {}), deps).body).toMatchObject({ isDone: true });
    expect(handleApiRequest(post("/service/uninstall", {}), deps).status).toBe(400);
    expect(handleApiRequest(post("/service/uninstall", { confirm: "yes" }), deps).status).toBe(400);
    expect(deps.uninstallService).not.toHaveBeenCalled();
    expect(handleApiRequest(post("/service/uninstall", { confirm: true }), deps).body).toMatchObject({ isDone: true });
    expect(guiEvents(paths.watchDir).map((event) => event.kind)).toEqual([WatchEventKind.ServiceInstalled, WatchEventKind.ServiceRemoved]);
  });

  it("runs one tick through the shared tick and logs the request", () => {
    const { deps, paths } = setUp();
    expect(handleApiRequest(post("/tick", {}), deps).body).toMatchObject({ isDone: true });
    expect(deps.runTick).toHaveBeenCalledTimes(1);
    expect(guiEvents(paths.watchDir).map((event) => event.kind)).toEqual([WatchEventKind.TickRequested]);
  });

  it("refuses and logs a read outside the roots, answering without what it would have read", () => {
    const { deps, paths, root } = setUp();
    deps.roots = deps.roots.filter((isolationRoot) => isolationRoot.path === paths.muggleDataDir);
    deps.paths = { ...deps.paths, claudeJobsDir: join(root, "elsewhere", "jobs") };
    writeFileSync(join(paths.muggleDataDir, "local-execution.lock"), "{}");
    const answer = handleApiRequest({ method: "GET", path: "/api/v1/local-e2e", query: new URLSearchParams(), body: undefined }, deps);
    expect(answer.status).toBe(200);
    const events = readFileSync(join(paths.watchDir, "events.jsonl"), "utf-8").trim().split("\n").map((line) => JSON.parse(line));
    expect(events).toContainEqual(expect.objectContaining({ kind: WatchEventKind.GuardRefused, source: "gui", subject: join(root, "elsewhere", "jobs") }));
  });

  it("answers 403 when an action would write outside the roots", () => {
    const { deps, root } = setUp();
    deps.paths = { ...deps.paths, watchDir: join(root, "elsewhere", "watch") };
    const answer = handleApiRequest(post("/sessions/keep-down", { sessionId: "idle-ses", isKeptDown: true }), deps);
    expect(answer.status).toBe(403);
  });
});
