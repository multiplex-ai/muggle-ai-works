import { tmpdir } from "os";
import { join, resolve } from "path";
import { DEFAULT_PREFERENCES } from "../../../../packages/mcps/src/shared/preferences-constants.js";
import { LOCK_FILE_NAME } from "../../../../packages/mcps/src/mcp/local/services/local-execution-lock-constants.js";
import type { ILockState } from "../../../../packages/mcps/src/mcp/local/services/local-execution-lock-types.js";
import {
  GENERATION_DIGITS,
  GENERATION_FILE_PREFIX,
  GENERATION_FILE_SUFFIX,
} from "../../../../packages/mcps/src/shared/service-stack/generation-store-constants.js";
import { STACK_LEDGER_DIR_NAME } from "../../../../packages/mcps/src/shared/service-stack/service-stack-constants.js";
import type { IStackRecord } from "../../../../packages/mcps/src/shared/service-stack/service-stack-types.js";
import { resolveIsolationRoots } from "../../../service-isolation/allowed-roots.js";
import { mkdirSync, rmSync, writeFileSync } from "../../../service-isolation/guarded-fs.js";
import { IsolationRootPurpose, RootAccessMode, type IsolationRoot } from "../../../service-isolation/types.js";
import { DATA_DIR_NAME } from "../../../../packages/mcps/src/shared/data-dir.js";
import { isPidAlive } from "../../claude-sessions.js";
import { runWithServiceGuard } from "../../isolation/isolation-runtime.js";
import { appendWatchEvents, writeWatchSnapshot } from "../../ledger.js";
import { watchPathsFor } from "../../paths.js";
import { writeRegister } from "../../register/register-store.js";
import type { SessionRegister } from "../../register/types.js";
import { WatchEventSource, type WatchPaths, type WatchSnapshot } from "../../types.js";
import { MS_PER_MINUTE } from "../constants.js";
import { readControlPlaneState } from "../control-plane-state.js";
import {
  FIXTURE_CHECKOUTS,
  FIXTURE_CLOCK_START_MS,
  FIXTURE_DIR_NAME,
  FIXTURE_EVENTS,
  FIXTURE_FREE_MEMORY_BYTES,
  FIXTURE_HOME_DIR_NAME,
  FIXTURE_IDLE_SESSION,
  FIXTURE_INSTALLED_VERSION,
  FIXTURE_LAST_TICK_AT,
  FIXTURE_LEASE_PIDS,
  FIXTURE_LEASE_TIMES,
  FIXTURE_PREFERENCES_FILE_NAME,
  FIXTURE_PULL_REQUESTS,
  FIXTURE_SCHEDULER_FILE_NAME,
  FIXTURE_SESSION_HEALTH,
  FIXTURE_SESSIONS,
} from "./constants.js";
import type { FixtureSchedulerState } from "./types.js";

/** The fixture's folder: always under the OS temp dir. */
export function fixtureDirOf(tempDir: string = tmpdir()): string {
  return join(resolve(tempDir), FIXTURE_DIR_NAME);
}

/** The fixture's fake home, where its Claude, Codex and Muggle folders live. */
export function fixtureHomeOf(fixtureDir: string): string {
  return join(fixtureDir, FIXTURE_HOME_DIR_NAME);
}

/** The watch paths of the fixture's home, built exactly as the real ones are from the user's home. */
export function fixturePathsOf(fixtureDir: string): WatchPaths {
  const homeDir = fixtureHomeOf(fixtureDir);
  return watchPathsFor({ env: {}, homeDir: homeDir, muggleDataDir: join(homeDir, DATA_DIR_NAME) });
}

/**
 * The roots the fixture's path guard admits: the real allowlist built over
 * the fake home, minus the installed package, so every path the fixture may
 * touch lies inside its own folder.
 */
export function fixtureRootsOf(fixtureDir: string): IsolationRoot[] {
  const homeDir = fixtureHomeOf(fixtureDir);
  return resolveIsolationRoots({ env: {}, homeDir: homeDir, muggleDataDir: join(homeDir, DATA_DIR_NAME), packageRootDir: homeDir }).filter(
    (root) => root.purpose !== IsolationRootPurpose.MugglePackage,
  );
}

/** Where the fixture keeps its preferences and its fake scheduler's state. */
export function fixtureFilesOf(paths: WatchPaths): { preferencesFile: string; schedulerFile: string } {
  return {
    preferencesFile: join(paths.muggleDataDir, FIXTURE_PREFERENCES_FILE_NAME),
    schedulerFile: join(paths.watchDir, FIXTURE_SCHEDULER_FILE_NAME),
  };
}

/** The fixture's last pass, as the panels read it. */
export function fixtureSnapshot(): WatchSnapshot {
  return {
    takenAt: FIXTURE_LAST_TICK_AT,
    installedVersion: FIXTURE_INSTALLED_VERSION,
    sessions: [...FIXTURE_SESSIONS],
    processes: [],
    slots: [],
    coverage: [],
    closedOutSlugs: [],
    findings: [],
    recoveries: [],
    freeMemoryBytes: FIXTURE_FREE_MEMORY_BYTES,
    armPullRequests: { isListingAvailable: true, decisions: FIXTURE_PULL_REQUESTS.map((decision) => ({ ...decision })) },
    keptDownSessions: [],
  };
}

function fixtureRegister(): SessionRegister {
  return {
    entries: FIXTURE_SESSION_HEALTH.map(({ session, health, healthReason }) => ({
      agent: session.agent,
      sessionId: session.sessionId,
      watchers: [],
      isParked: false,
      health: health,
      healthReason: healthReason,
    })),
    dismissedAtTurnMs: {},
    accountUsage: [],
  };
}

function fixtureLockState(): ILockState {
  return {
    holders: [],
    holderCwd: "",
    holderPids: [],
    acquiredAt: 0,
    waiters: [{ cwd: FIXTURE_CHECKOUTS.checkoutFlow, pid: FIXTURE_LEASE_PIDS.waiter, lastPolledAt: FIXTURE_CLOCK_START_MS, enqueuedAt: FIXTURE_LEASE_TIMES.waiterEnqueuedAt }],
  };
}

function fixtureStackRecord(): IStackRecord {
  return {
    leases: [
      {
        cwd: FIXTURE_CHECKOUTS.csvExport,
        label: FIXTURE_IDLE_SESSION.name,
        needs: [],
        grantedAt: FIXTURE_LEASE_TIMES.grantedAt,
        lastSeenAt: FIXTURE_LEASE_TIMES.lastRunEndedAt,
        lastRunEndedAt: FIXTURE_LEASE_TIMES.lastRunEndedAt,
        activeRuns: [],
        holderPids: [FIXTURE_LEASE_PIDS.holder],
      },
    ],
    queue: [],
    portFreedAt: {},
  };
}

/**
 * Empty the fixture's folder and seed it with the same sample data every
 * time: the last pass, its events, the local E2E lock and lease, the
 * preferences and an installed fake scheduler. The seeding runs under a path
 * guard admitting only the fixture's folder.
 *
 * @throws Error when another fixture control plane is serving from the folder.
 */
export function seedFixtureHome(fixtureDir: string): WatchPaths {
  const paths = fixturePathsOf(fixtureDir);
  const running = readControlPlaneState(paths.watchDir);
  if (running !== undefined && running.pid !== process.pid && isPidAlive(running.pid)) {
    throw new Error(`a fixture control plane is serving already (pid ${running.pid}); stop it with muggle watch ui --fixture --stop`);
  }
  const fixtureFolderRoot: IsolationRoot = { purpose: IsolationRootPurpose.MuggleData, path: fixtureDir, isFile: false, access: RootAccessMode.ReadWrite };
  runWithServiceGuard(
    paths,
    process.platform,
    () => {
      rmSync(fixtureDir, { recursive: true, force: true });
      for (const dir of [paths.watchDir, paths.slotsDir, paths.claudeJobsDir, paths.codexSessionsDir, join(paths.muggleDataDir, STACK_LEDGER_DIR_NAME)]) {
        mkdirSync(dir, { recursive: true });
      }
      writeWatchSnapshot(paths.watchDir, fixtureSnapshot());
      writeRegister(paths.watchDir, fixtureRegister());
      appendWatchEvents(
        paths.watchDir,
        FIXTURE_EVENTS.map((event) => ({
          at: new Date(FIXTURE_CLOCK_START_MS - event.minutesAgo * MS_PER_MINUTE).toISOString(),
          kind: event.kind,
          subject: event.subject,
          ...(event.message === undefined ? {} : { message: event.message }),
        })),
      );
      writeFileSync(join(paths.muggleDataDir, LOCK_FILE_NAME), JSON.stringify(fixtureLockState()));
      writeFileSync(
        join(paths.muggleDataDir, STACK_LEDGER_DIR_NAME, `${GENERATION_FILE_PREFIX}${"1".padStart(GENERATION_DIGITS, "0")}${GENERATION_FILE_SUFFIX}`),
        JSON.stringify(fixtureStackRecord()),
      );
      const files = fixtureFilesOf(paths);
      writeFileSync(files.preferencesFile, JSON.stringify(DEFAULT_PREFERENCES, null, 2));
      const schedulerState: FixtureSchedulerState = { isInstalled: true };
      writeFileSync(files.schedulerFile, JSON.stringify(schedulerState));
    },
    WatchEventSource.Gui,
    [fixtureFolderRoot],
  );
  return paths;
}
