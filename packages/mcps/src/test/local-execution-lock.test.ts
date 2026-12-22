/** Tests for the cross-worktree local-run lock, held by one work session at a time. */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MODIFY_LOCK_RETRY_MS, MODIFY_LOCK_SUFFIX } from "../mcp/local/services/local-execution-lock-constants.js";
import { type ICheckoutPullRequest, StudioJobPriorityEnum } from "../shared/queue-priority/queue-priority-types.js";

vi.mock("../shared/logger.js", () => ({
  getLogger: () => ({
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    debug: () => undefined,
  }),
}));

// Waiters poll fast, so a test of the line's order takes milliseconds. The idle hold outlasts every test: a
// short one could lapse before a loaded worker's next poll and reorder the line, so a test ends a session's
// hold by ending its lease, at the point it chooses. No sidecar a test holds ages into one taken as abandoned.
vi.mock("../mcp/local/services/local-execution-lock-constants.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../mcp/local/services/local-execution-lock-constants.js")>()),
  POLL_INTERVAL_MS: 20,
  SESSION_IDLE_HOLD_MS: 60 * 60_000,
  MODIFY_LOCK_STALE_MS: 60 * 60_000,
}));

const HOME_ENV_VAR = os.platform() === "win32" ? "USERPROFILE" : "HOME";
const RUN_TIMEOUT_MS = 60_000;
const DEAD_PID = 987654321;
const PLENTY_OF_MEMORY_BYTES = 64 * 1024 * 1024 * 1024;

let tempHome: string;
let savedHome: string | undefined;
let endedLeaseSessionKeys: Set<string>;

beforeEach(() => {
  tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "muggle-lock-test-"));
  savedHome = process.env[HOME_ENV_VAR];
  process.env[HOME_ENV_VAR] = tempHome;
  endedLeaseSessionKeys = new Set();
  vi.resetModules();
});

afterEach(() => {
  if (savedHome === undefined) {
    delete process.env[HOME_ENV_VAR];
  } else {
    process.env[HOME_ENV_VAR] = savedHome;
  }
  fs.rmSync(tempHome, { recursive: true, force: true });
});

async function loadLockModule() {
  return await import("../mcp/local/services/local-execution-lock.js");
}

function lockFilePath(): string {
  return path.join(tempHome, ".muggle-ai", "local-execution.lock");
}

function normalized(cwd: string): string {
  const resolved = path.resolve(cwd);
  return os.platform() === "win32" ? resolved.toLowerCase() : resolved;
}

function modifyLockFilePath(): string {
  return lockFilePath() + MODIFY_LOCK_SUFFIX;
}

// A waiter still polling reads the lock file and writes it back under the modify-lock sidecar, as an older
// server does. A test touching the file beside it takes the sidecar too: a read never lands mid-write, and a
// write never lands between a waiter's read and its write, which would put back what the test changed.
async function withTestModifyLock<T>(useLockFile: () => T): Promise<T> {
  fs.mkdirSync(path.dirname(lockFilePath()), { recursive: true });
  while (true) {
    try {
      fs.writeFileSync(modifyLockFilePath(), JSON.stringify({ pid: process.pid, ts: Date.now() }), { flag: "wx" });
      break;
    } catch (error) {
      // On Windows a sidecar the lock is still deleting refuses a new create with EPERM until it is gone.
      const createErrorCode = (error as NodeJS.ErrnoException).code;
      const isSidecarBusy = createErrorCode === "EEXIST" || (createErrorCode === "EPERM" && os.platform() === "win32");
      if (!isSidecarBusy) throw error;
      await new Promise((resolve) => setTimeout(resolve, MODIFY_LOCK_RETRY_MS));
    }
  }
  try {
    return useLockFile();
  } finally {
    fs.unlinkSync(modifyLockFilePath());
  }
}

async function readLockFile() {
  return await withTestModifyLock(() => JSON.parse(fs.readFileSync(lockFilePath(), "utf-8")));
}

// Stages the file while no run of this test polls, or while the test holds the sidecar itself.
function writeLockFile(state: unknown): void {
  fs.mkdirSync(path.dirname(lockFilePath()), { recursive: true });
  fs.writeFileSync(lockFilePath(), JSON.stringify(state));
}

async function updateLockFile(update: (state: Record<string, unknown>) => Record<string, unknown>): Promise<void> {
  await withTestModifyLock(() => {
    const state = JSON.parse(fs.readFileSync(lockFilePath(), "utf-8"));
    fs.writeFileSync(lockFilePath(), JSON.stringify(update(state)));
  });
}

function pullRequestOpenedAt(createdAt: number): ICheckoutPullRequest {
  return { number: createdAt, url: "", createdAt: createdAt };
}

interface IAcquireOptions {
  session?: string;
  pullRequest?: ICheckoutPullRequest | null;
  priority?: StudioJobPriorityEnum;
  isExclusive?: boolean;
  sessionRunCap?: number;
  freeMemoryBytes?: number;
  isLeaseLive?: (sessionKey: string) => Promise<boolean>;
}

// A run's session defaults to its checkout, as a lease keyed on that checkout's root would name it.
async function acquire(cwd: string, options: IAcquireOptions = {}) {
  const { acquireLocalExecutionLock } = await loadLockModule();
  return await acquireLocalExecutionLock({
    cwd: cwd,
    runTimeoutMs: RUN_TIMEOUT_MS,
    isExclusive: options.isExclusive ?? false,
    sessionRunCap: options.sessionRunCap,
    lookUpPullRequest: async () => options.pullRequest ?? null,
    priority: options.priority,
    resolveSessionKey: async () => normalized(options.session ?? cwd),
    isLeaseLive: options.isLeaseLive ?? (async (sessionKey) => !endedLeaseSessionKeys.has(sessionKey)),
    readFreeMemory: () => options.freeMemoryBytes ?? PLENTY_OF_MEMORY_BYTES,
  });
}

async function waitForWaiters(count: number): Promise<void> {
  while (((await readLockFile()).waiters ?? []).length < count) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

async function isAcquiredWithin(acquirePromise: Promise<unknown>, waitMs: number): Promise<boolean> {
  return await Promise.race([
    acquirePromise.then(() => true),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), waitMs)),
  ]);
}

async function holderCwds(): Promise<string[]> {
  return ((await readLockFile()).holders ?? []).map((holder: { cwd: string }) => holder.cwd);
}

// From here on, other sessions' runs read this session's idle hold as ended, as once its stack lease is gone.
function endLease(session: string): void {
  endedLeaseSessionKeys.add(normalized(session));
}

describe("local-execution lock held by one work session", () => {
  it("creates the lock file on first acquire and deletes it once the session's idle hold lapses", async () => {
    const handle = await acquire("/some/worktree");
    expect(fs.existsSync(lockFilePath())).toBe(true);

    await handle.release();
    expect((await readLockFile()).sessionHold.sessionKey).toBe(normalized("/some/worktree"));

    endLease("/some/worktree");
    const nextRun = await acquire("/other/worktree", { priority: StudioJobPriorityEnum.Promotion });
    await nextRun.release();
    await (await acquire("/other/worktree")).release();
    expect((await readLockFile()).sessionHold.sessionKey).toBe(normalized("/other/worktree"));
  });

  it("starts every run of the holding session at once, with no slot limit", async () => {
    const runs = await Promise.all(
      ["/wave/a", "/wave/b", "/wave/c", "/wave/d", "/wave/e"].map((cwd) => acquire(cwd, { session: "/wave" })),
    );

    expect(await holderCwds()).toHaveLength(5);
    for (const run of runs) await run.release();
  });

  it("keeps another session out while one session runs, and lets it in as soon as that session's runs end", async () => {
    const holdingRun = await acquire("/worktree/a");
    const otherSessionRun = acquire("/worktree/b");
    expect(await isAcquiredWithin(otherSessionRun, 300)).toBe(false);

    await holdingRun.release();
    const otherSessionHandle = await otherSessionRun;

    expect(await holderCwds()).toEqual([normalized("/worktree/b")]);
    await otherSessionHandle.release();
  });

  it("lets a waiting session in between the holding session's runs, ahead of its dependent run", async () => {
    const producerRun = await acquire("/wave/producer", { session: "/wave" });
    const otherSessionRun = acquire("/worktree/other");
    await waitForWaiters(1);

    await producerRun.release();
    const dependentRun = acquire("/wave/dependent", { session: "/wave" });
    const otherHandle = await otherSessionRun;

    expect(await holderCwds()).toEqual([normalized("/worktree/other")]);
    expect(await isAcquiredWithin(dependentRun, 100)).toBe(false);
    await otherHandle.release();
    await (await dependentRun).release();
  });

  it("starts the holding session's higher-class run at once, ahead of a lower-class session that waits", async () => {
    const holdingRun = await acquire("/wave/a", { session: "/wave" });
    const promotionRun = acquire("/worktree/promotion", { priority: StudioJobPriorityEnum.Promotion });
    await waitForWaiters(1);

    const nextHoldingRun = await acquire("/wave/b", { session: "/wave" });

    expect(await holderCwds()).toEqual([normalized("/wave/a"), normalized("/wave/b")]);
    await holdingRun.release();
    await nextHoldingRun.release();
    endLease("/wave");
    await (await promotionRun).release();
  });

  it("keeps a lower-class session out through the idle window, and lets a session of the hold's class in", async () => {
    await (await acquire("/wave/a", { session: "/wave" })).release();
    const promotionRun = acquire("/worktree/promotion", { priority: StudioJobPriorityEnum.Promotion });
    expect(await isAcquiredWithin(promotionRun, 50)).toBe(false);

    const internalRun = await acquire("/worktree/internal");
    expect(await holderCwds()).toEqual([normalized("/worktree/internal")]);
    expect(await isAcquiredWithin(promotionRun, 50)).toBe(false);

    await internalRun.release();
    endLease("/worktree/internal");
    await (await promotionRun).release();
  });

  it("queues a holding session's runs submitted back to back behind a session that waits, even with an older pull request", async () => {
    const laneOptions = { session: "/lane", pullRequest: pullRequestOpenedAt(1_000) };
    const served: string[] = [];
    const firstLaneRun = await acquire("/lane/run-1", laneOptions);
    const waitingSessionRun = acquire("/worktree/waiting").then((handle) => {
      served.push("/worktree/waiting");
      return handle;
    });
    await waitForWaiters(1);

    const secondLaneRun = acquire("/lane/run-2", laneOptions).then((handle) => {
      served.push("/lane/run-2");
      return handle;
    });
    expect(await isAcquiredWithin(secondLaneRun, 300)).toBe(false);
    expect(await holderCwds()).toEqual([normalized("/lane/run-1")]);

    await firstLaneRun.release();
    const waitingHandle = await waitingSessionRun;
    expect(await isAcquiredWithin(secondLaneRun, 300)).toBe(false);

    await waitingHandle.release();
    await (await secondLaneRun).release();
    expect(served).toEqual(["/worktree/waiting", "/lane/run-2"]);
  });

  it("lets a session of a lower-class hold's own class in through its idle window", async () => {
    await (await acquire("/lane/a", { session: "/lane", priority: StudioJobPriorityEnum.Promotion })).release();
    const otherPromotionRun = acquire("/worktree/promotion", { priority: StudioJobPriorityEnum.Promotion });

    await (await otherPromotionRun).release();
  });

  it("frees the lock before the idle hold lapses once the holding session's lease has ended", async () => {
    const holdingRun = await acquire("/worktree/a");
    await holdingRun.release();

    const otherSessionRun = await acquire("/worktree/b", {
      priority: StudioJobPriorityEnum.Promotion,
      isLeaseLive: async (sessionKey) => sessionKey !== normalized("/worktree/a"),
    });

    expect(await holderCwds()).toEqual([normalized("/worktree/b")]);
    await otherSessionRun.release();
  });

  it("starts a session's later run only while free memory holds another browser, its first run always", async () => {
    const lowMemoryBytes = 512 * 1024 * 1024;
    const firstRun = await acquire("/wave/a", { session: "/wave", freeMemoryBytes: lowMemoryBytes });
    const secondRun = acquire("/wave/b", { session: "/wave", freeMemoryBytes: lowMemoryBytes });
    expect(await isAcquiredWithin(secondRun, 300)).toBe(false);

    await firstRun.release();
    await (await secondRun).release();
  });

  it("counts a just-started run against free memory before it has taken its share", async () => {
    const { RUN_MEMORY_RESERVE_BYTES } = await import("../mcp/local/services/local-execution-lock-constants.js");
    const roomForTwoBrowsersBytes = 2.5 * RUN_MEMORY_RESERVE_BYTES;
    const firstRun = await acquire("/wave/a", { session: "/wave", freeMemoryBytes: roomForTwoBrowsersBytes });
    const secondRun = await acquire("/wave/b", { session: "/wave", freeMemoryBytes: roomForTwoBrowsersBytes });
    const thirdRun = acquire("/wave/c", { session: "/wave", freeMemoryBytes: roomForTwoBrowsersBytes });

    expect(await isAcquiredWithin(thirdRun, 300)).toBe(false);
    await firstRun.release();
    await secondRun.release();
    await (await thirdRun).release();
  });

  it("caps the session's runs at the configured count when one is set", async () => {
    const firstRun = await acquire("/wave/a", { session: "/wave", sessionRunCap: 2 });
    const secondRun = await acquire("/wave/b", { session: "/wave", sessionRunCap: 2 });
    const thirdRun = acquire("/wave/c", { session: "/wave", sessionRunCap: 2 });

    expect(await isAcquiredWithin(thirdRun, 300)).toBe(false);
    await firstRun.release();
    const thirdHandle = await thirdRun;
    expect(await holderCwds()).toEqual([normalized("/wave/b"), normalized("/wave/c")]);
    await secondRun.release();
    await thirdHandle.release();
  });

  it("runs an exclusive run alone within its session, keeping its siblings out while it executes", async () => {
    const siblingRun = await acquire("/wave/a", { session: "/wave" });
    const exclusiveRun = acquire("/wave/old-studio", { session: "/wave", isExclusive: true });
    expect(await isAcquiredWithin(exclusiveRun, 300)).toBe(false);

    await siblingRun.release();
    const exclusiveHandle = await exclusiveRun;
    const laterSibling = acquire("/wave/b", { session: "/wave" });
    expect(await isAcquiredWithin(laterSibling, 300)).toBe(false);

    await exclusiveHandle.release();
    await (await laterSibling).release();
  });

  it("writes the fields an older server reads so it waits while runs execute", async () => {
    const firstRun = await acquire("/wave/a", { session: "/wave" });
    const secondRun = await acquire("/wave/b", { session: "/wave" });

    const state = await readLockFile();
    expect(state.holderCwd).toBe("");
    expect(state.holderPids).toEqual([process.pid, process.pid]);
    expect(state.holdDeadlineAt).toBe(Math.max(...state.holders.map((holder: { holdDeadlineAt: number }) => holder.holdDeadlineAt)));

    await firstRun.release();
    await secondRun.release();
  });

  it("reads an older server's holder as its own session holding the lock", async () => {
    writeLockFile({
      holderCwd: normalized("/worktree/old-server"),
      holderPids: [process.pid],
      acquiredAt: Date.now(),
      holdDeadlineAt: Date.now() + 60_000,
    });

    const run = acquire("/worktree/a");
    expect(await isAcquiredWithin(run, 300)).toBe(false);

    await updateLockFile((state) => ({ ...state, holderCwd: "", holderPids: [] }));
    await (await run).release();
  });

  it("waits out another process's half-written lock file instead of failing the run", async () => {
    await loadLockModule();
    fs.mkdirSync(path.dirname(lockFilePath()), { recursive: true });
    fs.writeFileSync(modifyLockFilePath(), JSON.stringify({ pid: process.pid, ts: Date.now() }));
    fs.writeFileSync(lockFilePath(), '{"holders": [');

    const run = acquire("/fresh/worktree");
    await new Promise((resolve) => setTimeout(resolve, 100));
    writeLockFile({ holders: [], holderCwd: "", holderPids: [], acquiredAt: 0, holdDeadlineAt: 0, waiters: [] });
    fs.unlinkSync(modifyLockFilePath());

    const handle = await run;
    expect(await holderCwds()).toEqual([normalized("/fresh/worktree")]);
    await handle.release();
  });

  it("breaks a stale lock when all holder pids are dead", async () => {
    writeLockFile({ holderCwd: path.resolve("/dead/worktree"), holderPids: [DEAD_PID], acquiredAt: Date.now() - 60_000 });

    const handle = await acquire("/fresh/worktree");

    const state = await readLockFile();
    expect(await holderCwds()).toEqual([normalized("/fresh/worktree")]);
    expect(state.holderPids).toEqual([process.pid]);
    await handle.release();
  });

  it("passes over a live holder that outran its run timeout", async () => {
    writeLockFile({
      holderCwd: normalized("/stuck/worktree"),
      holderPids: [process.pid],
      acquiredAt: Date.now() - 60 * 60_000,
      holdDeadlineAt: Date.now() - 1,
    });

    const handle = await acquire("/fresh/worktree");

    expect(await holderCwds()).toEqual([normalized("/fresh/worktree")]);
    await handle.release();
  });

  it("records a deadline of the run's timeout plus the overrun grace", async () => {
    const { HOLD_OVERRUN_GRACE_MS } = await import("../mcp/local/services/local-execution-lock-constants.js");
    const before = Date.now();

    const handle = await acquire("/some/worktree");

    expect((await readLockFile()).holders[0].holdDeadlineAt).toBeGreaterThanOrEqual(
      before + RUN_TIMEOUT_MS + HOLD_OVERRUN_GRACE_MS,
    );
    await handle.release();
  });

  it("moves only its own holder's deadline later while its Studio waits for the person", async () => {
    const waitingRun = await acquire("/wave/a", { session: "/wave" });
    const otherRun = await acquire("/wave/b", { session: "/wave" });
    const [waitingDeadlineAt, otherDeadlineAt] = (await readLockFile()).holders.map(
      (holder: { holdDeadlineAt: number }) => holder.holdDeadlineAt,
    );

    await waitingRun.extendHoldDeadline(10 * 60_000);

    const extendedHolders = (await readLockFile()).holders;
    expect(extendedHolders[0].holdDeadlineAt).toBeGreaterThanOrEqual(waitingDeadlineAt + 10 * 60_000);
    expect(extendedHolders[1].holdDeadlineAt).toBe(otherDeadlineAt);
    await waitingRun.release();
    await otherRun.release();
  });

  it("moves nothing in the lock state for a run that already released", async () => {
    const releasedRun = await acquire("/wave/a", { session: "/wave" });
    const otherRun = await acquire("/wave/a", { session: "/wave" });
    await releasedRun.release();
    const stateBeforeExtend = await readLockFile();

    await releasedRun.extendHoldDeadline(10 * 60_000);

    expect(await readLockFile()).toEqual(stateBeforeExtend);
    await otherRun.release();
  });

  it("serves the session of the oldest open pull request first, whatever order the waiters asked in", async () => {
    const holder = await acquire("/worktree/holder");
    const served: string[] = [];
    const waitFor = (cwd: string, pullRequest: ICheckoutPullRequest | null) =>
      acquire(cwd, { pullRequest: pullRequest }).then((handle) => {
        served.push(cwd);
        return handle;
      });

    const noPullRequest = waitFor("/worktree/no-pr", null);
    await waitForWaiters(1);
    const newerPullRequest = waitFor("/worktree/newer", pullRequestOpenedAt(2_000));
    await waitForWaiters(2);
    const olderPullRequest = waitFor("/worktree/older", pullRequestOpenedAt(1_000));
    await waitForWaiters(3);

    await holder.release();
    await (await olderPullRequest).release();
    await (await newerPullRequest).release();
    await (await noPullRequest).release();

    expect(served).toEqual(["/worktree/older", "/worktree/newer", "/worktree/no-pr"]);
  });

  it("serves a higher class first, ahead of an older pull request of a lower one", async () => {
    const holder = await acquire("/worktree/holder");
    const served: string[] = [];
    const waitFor = (cwd: string, pullRequest: ICheckoutPullRequest | null, priority?: StudioJobPriorityEnum) =>
      acquire(cwd, { pullRequest: pullRequest, priority: priority }).then((handle) => {
        served.push(cwd);
        return handle;
      });

    const promotion = waitFor("/worktree/promotion", pullRequestOpenedAt(1_000), StudioJobPriorityEnum.Promotion);
    await waitForWaiters(1);
    const unnamedClass = waitFor("/worktree/unnamed", pullRequestOpenedAt(3_000));
    await waitForWaiters(2);
    const internal = waitFor("/worktree/internal", pullRequestOpenedAt(2_000), StudioJobPriorityEnum.Internal);
    await waitForWaiters(3);

    await holder.release();
    await (await internal).release();
    await (await unnamedClass).release();
    endLease("/worktree/unnamed");
    await (await promotion).release();

    expect(served).toEqual(["/worktree/internal", "/worktree/unnamed", "/worktree/promotion"]);
  });

  it("starts every waiting run of the session it serves, not one at a time", async () => {
    const holder = await acquire("/worktree/holder");
    const waveRuns = ["/wave/a", "/wave/b", "/wave/c"].map((cwd) => acquire(cwd, { session: "/wave" }));
    await waitForWaiters(3);

    await holder.release();
    const waveHandles = await Promise.all(waveRuns);

    expect(await holderCwds()).toHaveLength(3);
    for (const handle of waveHandles) await handle.release();
  });

  it("keeps the waiting line when the last holder releases", async () => {
    const holder = await acquire("/worktree/a");
    const waiter = { cwd: normalized("/worktree/b"), pid: process.pid, enqueuedAt: Date.now(), lastPolledAt: Date.now() };
    await updateLockFile((state) => ({ ...state, waiters: [waiter] }));

    await holder.release();

    expect(await readLockFile()).toMatchObject({ holderPids: [], holders: [], waiters: [waiter] });
  });

  it("drops waiters that exited or stopped polling", async () => {
    const pullRequest = pullRequestOpenedAt(1_000);
    writeLockFile({
      holderCwd: "",
      holderPids: [],
      acquiredAt: 0,
      waiters: [
        { cwd: normalized("/worktree/exited"), pid: DEAD_PID, pullRequest: pullRequest, enqueuedAt: 0, lastPolledAt: Date.now() },
        { cwd: normalized("/worktree/silent"), pid: process.pid, pullRequest: pullRequest, enqueuedAt: 0, lastPolledAt: Date.now() - 60_000 },
      ],
    });

    const handle = await acquire("/worktree/fresh");

    const state = await readLockFile();
    expect(await holderCwds()).toEqual([normalized("/worktree/fresh")]);
    expect(state.waiters).toEqual([]);
    await handle.release();
  });
});

describe("resolveSessionRunCap", () => {
  it.each([
    { configuredCap: undefined, expectedCap: undefined },
    { configuredCap: "5", expectedCap: 5 },
    { configuredCap: "1", expectedCap: 1 },
    { configuredCap: "0", expectedCap: undefined },
    { configuredCap: "many", expectedCap: undefined },
  ])("reads $configuredCap as $expectedCap", async ({ configuredCap, expectedCap }) => {
    const { resolveSessionRunCap } = await loadLockModule();
    const env = configuredCap === undefined ? {} : { MUGGLE_LOCAL_RUN_CONCURRENCY: configuredCap };

    expect(resolveSessionRunCap(env)).toBe(expectedCap);
  });
});

describe("local-execution lock while Studio waits for its login session", () => {
  it("frees the run's share of the machine while it waits, so a sibling may start past the cap", async () => {
    const waitingRun = await acquire("/wave/a", { session: "/wave", sessionRunCap: 1 });

    await waitingRun.yieldForSessionWait();
    const siblingRun = await acquire("/wave/b", { session: "/wave", sessionRunCap: 1 });

    expect(await holderCwds()).toEqual([normalized("/wave/a"), normalized("/wave/b")]);
    await siblingRun.release();
    await waitingRun.release();
  });

  it("keeps its session holding the lock while it waits, so another session stays out", async () => {
    const waitingRun = await acquire("/wave/a", { session: "/wave" });
    await waitingRun.yieldForSessionWait();

    const otherSessionRun = acquire("/worktree/other");
    expect(await isAcquiredWithin(otherSessionRun, 400)).toBe(false);

    await waitingRun.release();
    await (await otherSessionRun).release();
  });

  it("counts the run against the machine again once Studio holds its session", async () => {
    const waitingRun = await acquire("/wave/a", { session: "/wave", sessionRunCap: 1 });
    await waitingRun.yieldForSessionWait();
    const siblingRun = await acquire("/wave/b", { session: "/wave", sessionRunCap: 1 });

    await waitingRun.reclaimAfterSessionWait();
    await siblingRun.release();
    const blockedSibling = acquire("/wave/c", { session: "/wave", sessionRunCap: 1 });
    expect(await isAcquiredWithin(blockedSibling, 300)).toBe(false);

    await waitingRun.release();
    await (await blockedSibling).release();
  });

  it("passes over a run an older server resumed whose process exited", async () => {
    writeLockFile({
      holderCwd: "",
      holderPids: [],
      acquiredAt: 0,
      resumedHolders: [{ cwd: normalized("/worktree/exited"), pid: DEAD_PID, holdDeadlineAt: Date.now() + 60_000 }],
    });

    const handle = await acquire("/worktree/fresh");

    expect(await holderCwds()).toEqual([normalized("/worktree/fresh")]);
    await handle.release();
  });
});
