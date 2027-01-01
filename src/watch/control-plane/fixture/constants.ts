import { MS_PER_MINUTE } from "../constants.js";
import { PullRequestArmAction, type PullRequestArmDecision } from "../../capabilities/types.js";
import { SessionHealth } from "../../register/types.js";
import {
  ClaudeProcessStatus,
  ClaudeSessionKind,
  ClaudeTurnStatus,
  WatchEventKind,
  WorkSessionAgent,
  type WorkSession,
} from "../../types.js";

/** The fixture's own folder under the OS temp dir, emptied and seeded again at every start. */
export const FIXTURE_DIR_NAME = "muggle-watch-ui-fixture";

/** The fixture's home inside its folder; every root the fixture's path guard admits lies under it. */
export const FIXTURE_HOME_DIR_NAME = "home";

/** The file the fixture keeps its preferences in, inside its Muggle data dir, as the real ones live in `~/.muggle-ai`. */
export const FIXTURE_PREFERENCES_FILE_NAME = "preferences.json";

/** The file the fixture's fake scheduler keeps its installed state in, inside its watch dir. */
export const FIXTURE_SCHEDULER_FILE_NAME = "fixture-scheduler.json";

/** The fixture clock's start: every start shows the same times, then the clock runs on from there. */
export const FIXTURE_CLOCK_START_MS = Date.parse("2026-12-30T12:00:00.000Z");

/** The fake free memory: above the 2 GB restart gate, so the busy and keep-down refusals are what the page shows. */
export const FIXTURE_FREE_MEMORY_BYTES = 8 * 1024 ** 3;

/** The version the fixture's last pass reports. */
export const FIXTURE_INSTALLED_VERSION = "0.0.0-fixture";

/** The short id the fake `claude --bg` trust probe prints, so a restart's workspace check passes. */
export const FIXTURE_TRUST_PROBE_OUTPUT = "backgrounded · fxprobe1 · muggle-watch-trust-probe";

/** The base branch the fake `gh pr view` reports for every fixture pull request. */
export const FIXTURE_PULL_REQUEST_BASE_BRANCH = "main";

/** Checkouts the fixture's sessions work in; strings only, never read from disk. */
export const FIXTURE_CHECKOUTS = {
  csvExport: "/fixture/repos/csv-export",
  checkoutFlow: "/fixture/repos/checkout-flow",
  pricingPage: "/fixture/repos/pricing-page",
} as const;

/** The idle background session: restartable, Remote Control linked, holder of the local E2E slot. */
export const FIXTURE_IDLE_SESSION: WorkSession = {
  agent: WorkSessionAgent.Claude,
  sessionId: "a1b2c3d4-0000-4000-8000-000000000001",
  shortId: "a1b2c3d4",
  name: "csv export",
  kind: ClaudeSessionKind.Background,
  turnStatus: ClaudeTurnStatus.Idle,
  processStatus: ClaudeProcessStatus.Idle,
  pid: 4101,
  cwd: FIXTURE_CHECKOUTS.csvExport,
  remoteControlSessionId: "rc-fixture-0001",
};

/** The session with a turn in flight: its restart button is disabled, and the API refuses it. */
export const FIXTURE_BUSY_SESSION: WorkSession = {
  agent: WorkSessionAgent.Claude,
  sessionId: "b2c3d4e5-0000-4000-8000-000000000002",
  shortId: "b2c3d4e5",
  name: "checkout flow",
  kind: ClaudeSessionKind.Background,
  turnStatus: ClaudeTurnStatus.Busy,
  processStatus: ClaudeProcessStatus.Busy,
  pid: 4102,
  cwd: FIXTURE_CHECKOUTS.checkoutFlow,
};

/** The session idle at the last pass whose turn has started since, so a restart from the page is refused as busy. */
export const FIXTURE_TURNED_BUSY_SESSION: WorkSession = {
  agent: WorkSessionAgent.Claude,
  sessionId: "c3d4e5f6-0000-4000-8000-000000000003",
  shortId: "c3d4e5f6",
  name: "pricing page",
  kind: ClaudeSessionKind.Background,
  turnStatus: ClaudeTurnStatus.Idle,
  processStatus: ClaudeProcessStatus.Idle,
  pid: 4103,
  cwd: FIXTURE_CHECKOUTS.pricingPage,
};

/** The offline session, whose last restart the events panel shows. */
export const FIXTURE_OFFLINE_SESSION: WorkSession = {
  agent: WorkSessionAgent.Claude,
  sessionId: "d4e5f6a7-0000-4000-8000-000000000004",
  shortId: "d4e5f6a7",
  name: "release notes",
  kind: ClaudeSessionKind.Background,
};

/** Every session of the fixture's last pass, in panel order. */
export const FIXTURE_SESSIONS: readonly WorkSession[] = [FIXTURE_IDLE_SESSION, FIXTURE_BUSY_SESSION, FIXTURE_TURNED_BUSY_SESSION, FIXTURE_OFFLINE_SESSION];

/** The health the fixture's register gives each session: one in each state the page marks differently. */
export const FIXTURE_SESSION_HEALTH: ReadonlyArray<{ session: WorkSession; health: SessionHealth; healthReason: string }> = [
  { session: FIXTURE_IDLE_SESSION, health: SessionHealth.Slacking, healthReason: "work left, nothing running for 47m" },
  { session: FIXTURE_BUSY_SESSION, health: SessionHealth.Working, healthReason: "turn in flight" },
  { session: FIXTURE_TURNED_BUSY_SESSION, health: SessionHealth.NeedsYou, healthReason: "it says it is blocked on you" },
  { session: FIXTURE_OFFLINE_SESSION, health: SessionHealth.Finished, healthReason: "it says its work is done" },
];

/** Unwatched pull requests the fixture's last arm pass listed: one armable under its owner, one with no owner, one stale. */
export const FIXTURE_PULL_REQUESTS: readonly PullRequestArmDecision[] = [
  {
    repo: "fixture-org/shop",
    number: 41,
    url: "https://github.com/fixture-org/shop/pull/41",
    action: PullRequestArmAction.Deferred,
    reason: "arm cap reached this pass",
    ownerSessionId: FIXTURE_IDLE_SESSION.sessionId,
  },
  { repo: "fixture-org/shop", number: 42, url: "https://github.com/fixture-org/shop/pull/42", action: PullRequestArmAction.NoOwner, reason: "no session mentions it" },
  { repo: "fixture-org/docs", number: 7, url: "https://github.com/fixture-org/docs/pull/7", action: PullRequestArmAction.Stale, reason: "idle for 15 days" },
];

/** When the fixture's local E2E lease was granted, and when its last run ended: idle past the 2 minute window. */
export const FIXTURE_LEASE_TIMES = {
  grantedAt: FIXTURE_CLOCK_START_MS - 30 * MS_PER_MINUTE,
  lastRunEndedAt: FIXTURE_CLOCK_START_MS - 10 * MS_PER_MINUTE,
  waiterEnqueuedAt: FIXTURE_CLOCK_START_MS - 5 * MS_PER_MINUTE,
} as const;

/** The fake MCP server process holding the lease and the one waiting behind it. */
export const FIXTURE_LEASE_PIDS = { holder: 4101, waiter: 4102 } as const;

/** When the fixture's last pass ran. */
export const FIXTURE_LAST_TICK_AT = new Date(FIXTURE_CLOCK_START_MS - MS_PER_MINUTE).toISOString();

/** The events the fixture's ledger starts with, oldest first; the refused path is named, never read. */
export const FIXTURE_EVENTS: ReadonlyArray<{ minutesAgo: number; kind: WatchEventKind; subject: string; message?: string }> = [
  { minutesAgo: 45, kind: WatchEventKind.Respawned, subject: `session ${FIXTURE_OFFLINE_SESSION.name}`, message: "restored an offline background session" },
  { minutesAgo: 30, kind: WatchEventKind.LocalE2eAcquired, subject: FIXTURE_CHECKOUTS.csvExport, message: "csv export took the local E2E slot" },
  { minutesAgo: 20, kind: WatchEventKind.GuardRefused, subject: "~/.ssh/id_ed25519", message: "read refused: outside the service's roots" },
];
