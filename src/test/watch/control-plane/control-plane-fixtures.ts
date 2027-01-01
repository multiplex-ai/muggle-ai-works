import { mkdirSync } from "fs";
import { request } from "http";
import { join } from "path";
import { vi } from "vitest";
import { DEFAULT_PREFERENCES } from "../../../../packages/mcps/src/shared/preferences-constants.js";
import type { IPreferences } from "../../../../packages/mcps/src/shared/preferences-types.js";
import { BYTES_PER_GB } from "../../../memory-wait/constants.js";
import { IsolationRootPurpose, RootAccessMode, type IsolationRoot } from "../../../service-isolation/types.js";
import { PullRequestArmAction } from "../../../watch/capabilities/types.js";
import { ControlPlaneMode, type ControlPlaneDeps } from "../../../watch/control-plane/types.js";
import {
  ClaudeProcessStatus,
  ClaudeSessionKind,
  ClaudeTurnStatus,
  WatchServiceInstallOutcome,
  WorkSessionAgent,
  type WatchSnapshot,
  type WorkSession,
} from "../../../watch/types.js";
import { makeTempDir, makeWatchPaths, scriptedRunner, succeeded } from "../fixtures.js";

/** A session the fixtures list: idle unless the fields say otherwise. */
export function fixtureSession(sessionId: string, fields: Partial<WorkSession> = {}): WorkSession {
  return {
    agent: WorkSessionAgent.Claude,
    sessionId: sessionId,
    shortId: sessionId.slice(0, 8),
    name: `${sessionId} work`,
    kind: ClaudeSessionKind.Background,
    turnStatus: ClaudeTurnStatus.Idle,
    processStatus: ClaudeProcessStatus.Idle,
    pid: 100,
    ...fields,
  };
}

/** The last tick's snapshot the panels are rendered from. */
export function fixtureSnapshot(sessions: WorkSession[]): WatchSnapshot {
  return {
    takenAt: "2026-12-30T12:00:00.000Z",
    installedVersion: "4.2.0",
    sessions: sessions,
    processes: [],
    slots: [],
    coverage: [],
    closedOutSlugs: [],
    findings: [],
    recoveries: [],
    armPullRequests: {
      isListingAvailable: true,
      decisions: [
        { repo: "o/r", number: 7, url: "https://github.com/o/r/pull/7", action: PullRequestArmAction.Deferred, reason: "arm cap reached", ownerSessionId: "owner-session-1" },
        { repo: "o/r", number: 8, url: "https://github.com/o/r/pull/8", action: PullRequestArmAction.NoOwner, reason: "no session mentions it" },
      ],
    },
  };
}

/** Control-plane edges over temp roots, with every outside effect a spy. */
export function fixtureDeps(sessions: WorkSession[] = []) {
  const root = makeTempDir("control-plane");
  const paths = makeWatchPaths(root);
  mkdirSync(paths.watchDir, { recursive: true });
  const roots: IsolationRoot[] = [
    { purpose: IsolationRootPurpose.MuggleData, path: paths.muggleDataDir, isFile: false, access: RootAccessMode.ReadWrite },
    { purpose: IsolationRootPurpose.ClaudeConfig, path: join(root, "claude"), isFile: false, access: RootAccessMode.ReadWrite },
    { purpose: IsolationRootPurpose.ClaudeGlobalConfig, path: paths.claudeGlobalConfigFile, isFile: true, access: RootAccessMode.ReadWrite },
  ];
  let preferences: IPreferences = { ...DEFAULT_PREFERENCES };
  const runner = scriptedRunner((executable, args) => {
    if (executable === "claude" && args[0] === "--bg") return succeeded("backgrounded · probe01 · muggle-watch-trust-probe");
    if (executable === "gh" && args[0] === "pr") return succeeded("main\n");
    return succeeded("ok");
  });
  const deps: ControlPlaneDeps = {
    mode: ControlPlaneMode.Live,
    paths: paths,
    platform: "linux",
    roots: roots,
    nowMs: () => Date.parse("2026-12-30T12:00:00Z"),
    runCommand: runner.runCommand,
    launchServiceLoop: vi.fn(() => true),
    readPreferences: () => preferences,
    writePreference: vi.fn((preferenceKey, preferenceValue) => {
      preferences = { ...preferences, [preferenceKey]: preferenceValue };
    }),
    readFreeMemoryBytes: () => 8 * BYTES_PER_GB,
    readSessions: () => sessions,
    findInstalledScheduler: () => undefined,
    installService: vi.fn(() => ({ outcome: WatchServiceInstallOutcome.Installed, detail: "timer enabled" })),
    uninstallService: vi.fn(() => ({ outcome: WatchServiceInstallOutcome.Removed, detail: "timer removed" })),
    runTick: vi.fn(() => fixtureSnapshot(sessions)),
  };
  return { root: root, paths: paths, deps: deps, runner: runner };
}

/** One HTTP response as the tests read it. */
export interface HttpAnswer {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

/** Send one request to a control plane on loopback, naming it as its Host unless the headers say otherwise. */
export function sendHttp(port: number, options: { method?: string; path: string; headers?: Record<string, string>; body?: string }): Promise<HttpAnswer> {
  return new Promise((resolveResponse, rejectResponse) => {
    const outgoing = request(
      { host: "127.0.0.1", port: port, method: options.method ?? "GET", path: options.path, headers: { Host: `127.0.0.1:${port}`, ...options.headers } },
      (response) => {
        let body = "";
        response.on("data", (chunk) => (body += String(chunk)));
        response.on("end", () => resolveResponse({ status: response.statusCode ?? 0, headers: response.headers, body: body }));
      },
    );
    outgoing.on("error", rejectResponse);
    outgoing.end(options.body);
  });
}
