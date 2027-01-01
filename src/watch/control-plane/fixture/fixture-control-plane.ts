import { tmpdir } from "os";
import { DEFAULT_PREFERENCES } from "../../../../packages/mcps/src/shared/preferences-constants.js";
import type { IPreferences } from "../../../../packages/mcps/src/shared/preferences-types.js";
import { readFileSync, writeFileSync } from "../../../service-isolation/guarded-fs.js";
import { PullRequestArmAction } from "../../capabilities/types.js";
import { createServiceCommandRunner, runWithServiceGuard } from "../../isolation/isolation-runtime.js";
import { readWatchSnapshot, writeWatchSnapshot } from "../../ledger.js";
import {
  ClaudeProcessStatus,
  ClaudeTurnStatus,
  WatchEventSource,
  WatchSchedulerKind,
  WatchServiceInstallOutcome,
  type CommandOutcome,
  type CommandRunner,
  type WatchPaths,
  type WatchServiceInstallReport,
  type WatchSnapshot,
  type WorkSession,
} from "../../types.js";
import { ControlPlaneMode, type ControlPlaneDeps } from "../types.js";
import {
  FIXTURE_CLOCK_START_MS,
  FIXTURE_FREE_MEMORY_BYTES,
  FIXTURE_PULL_REQUEST_BASE_BRANCH,
  FIXTURE_SESSIONS,
  FIXTURE_TRUST_PROBE_OUTPUT,
  FIXTURE_TURNED_BUSY_SESSION,
} from "./constants.js";
import { fixtureDirOf, fixtureFilesOf, fixtureHomeOf, fixtureRootsOf, fixtureSnapshot, seedFixtureHome } from "./fixture-home.js";
import type { FixtureCommandCall, FixtureControlPlane, FixtureSchedulerState } from "./types.js";

function nativeSchedulerOf(platform: NodeJS.Platform): WatchSchedulerKind {
  if (platform === "win32") return WatchSchedulerKind.TaskScheduler;
  return platform === "darwin" ? WatchSchedulerKind.Launchd : WatchSchedulerKind.SystemdUser;
}

// The programs a control-plane action would start, answered as they answer
// when everything works; nothing is ever spawned.
function fakeProgramAnswer(executable: string, args: string[]): CommandOutcome | null {
  if (executable === "claude" && args[0] === "--bg") return { exitCode: 0, stdout: FIXTURE_TRUST_PROBE_OUTPUT };
  if (executable === "claude") return { exitCode: 0, stdout: "" };
  if (executable === "gh" && args[0] === "pr") return { exitCode: 0, stdout: `${FIXTURE_PULL_REQUEST_BASE_BRANCH}\n` };
  return null;
}

function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(filePath, "utf-8")) as T;
  } catch {
    return fallback;
  }
}

// The live listing a restart checks right before it acts: the session that
// was idle at the last pass has started a turn since.
function liveFixtureSessions(): WorkSession[] {
  return FIXTURE_SESSIONS.map((session) =>
    session.sessionId === FIXTURE_TURNED_BUSY_SESSION.sessionId
      ? { ...session, turnStatus: ClaudeTurnStatus.Busy, processStatus: ClaudeProcessStatus.Busy }
      : { ...session },
  );
}

function markPullRequestArmed(paths: WatchPaths, url: string): void {
  const snapshot = readWatchSnapshot(paths.watchDir) ?? fixtureSnapshot();
  const decisions = (snapshot.armPullRequests?.decisions ?? []).map((decision) =>
    decision.url === url ? { ...decision, action: PullRequestArmAction.Armed, reason: "armed from the control plane (fixture)" } : decision,
  );
  writeWatchSnapshot(paths.watchDir, { ...snapshot, armPullRequests: { isListingAvailable: true, decisions: decisions } });
}

/**
 * The control plane over a freshly seeded fixture: the real page, API and
 * service code, with every edge faked over the fixture's own folder. The
 * path guard admits only that folder's fake home; programs pass the real
 * allowlist and are answered, never started; the scheduler, preferences,
 * session listing and memory reading are fixture state.
 *
 * @param tempDir - The OS temp dir the fixture's folder is made in.
 * @param readWallClockMs - The wall clock the fixture clock runs on from its fixed start.
 */
export function createFixtureControlPlane(tempDir: string = tmpdir(), readWallClockMs: () => number = Date.now): FixtureControlPlane {
  const fixtureDir = fixtureDirOf(tempDir);
  const paths = seedFixtureHome(fixtureDir);
  const roots = fixtureRootsOf(fixtureDir);
  const platform = process.platform;
  const files = fixtureFilesOf(paths);
  const startedAtMs = readWallClockMs();
  const commandCalls: FixtureCommandCall[] = [];
  const launchedLoopUrls: string[] = [];

  const fakeRunner: CommandRunner = (executable, args, options) => {
    commandCalls.push({ executable: executable, args: args, ...(options === undefined ? {} : { options: options }) });
    return fakeProgramAnswer(executable, args);
  };
  const guarded = <T>(run: () => T): T => runWithServiceGuard(paths, platform, run, WatchEventSource.Gui, roots);
  const readScheduler = (): FixtureSchedulerState => guarded(() => readJsonFile<FixtureSchedulerState>(files.schedulerFile, { isInstalled: false }));
  const writeScheduler = (state: FixtureSchedulerState): void => guarded(() => writeFileSync(files.schedulerFile, JSON.stringify(state)));
  const readPreferences = (): IPreferences => ({ ...DEFAULT_PREFERENCES, ...readJsonFile<Partial<IPreferences>>(files.preferencesFile, {}) });

  const deps: ControlPlaneDeps = {
    mode: ControlPlaneMode.Fixture,
    paths: paths,
    platform: platform,
    roots: roots,
    nowMs: () => FIXTURE_CLOCK_START_MS + (readWallClockMs() - startedAtMs),
    // Empty environment: the allowlist trims it, and the fake passes nothing on.
    runCommand: createServiceCommandRunner(fakeRunner, paths, {}, WatchEventSource.Gui),
    launchServiceLoop: (_slotDir, pr) => {
      launchedLoopUrls.push(pr.url);
      markPullRequestArmed(paths, pr.url);
      return true;
    },
    readPreferences: readPreferences,
    writePreference: (preferenceKey, preferenceValue) =>
      writeFileSync(files.preferencesFile, JSON.stringify({ ...readPreferences(), [preferenceKey]: preferenceValue }, null, 2)),
    readFreeMemoryBytes: () => FIXTURE_FREE_MEMORY_BYTES,
    readSessions: liveFixtureSessions,
    findInstalledScheduler: () => (readScheduler().isInstalled ? nativeSchedulerOf(platform) : undefined),
    installService: (): WatchServiceInstallReport => {
      const wasInstalled = readScheduler().isInstalled;
      writeScheduler({ isInstalled: true });
      return {
        outcome: wasInstalled ? WatchServiceInstallOutcome.Refreshed : WatchServiceInstallOutcome.Installed,
        detail: "fixture scheduler; nothing real was installed",
      };
    },
    uninstallService: (): WatchServiceInstallReport => {
      writeScheduler({ isInstalled: false });
      return { outcome: WatchServiceInstallOutcome.Removed, detail: "fixture scheduler; nothing real was removed" };
    },
    runTick: (): WatchSnapshot =>
      guarded(() => {
        const snapshot = { ...(readWatchSnapshot(paths.watchDir) ?? fixtureSnapshot()), takenAt: new Date(deps.nowMs()).toISOString() };
        writeWatchSnapshot(paths.watchDir, snapshot);
        return snapshot;
      }),
  };
  return { deps: deps, fixtureDir: fixtureDir, homeDir: fixtureHomeOf(fixtureDir), commandCalls: commandCalls, launchedLoopUrls: launchedLoopUrls };
}
