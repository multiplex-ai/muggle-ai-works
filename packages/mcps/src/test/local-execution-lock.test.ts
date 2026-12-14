/** Tests for the cross-worktree local-run pool. */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type ICheckoutPullRequest, StudioJobPriorityEnum } from "../shared/queue-priority/queue-priority-types.js";

vi.mock("../shared/logger.js", () => ({
  getLogger: () => ({
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    debug: () => undefined,
  }),
}));

// Waiters poll fast so a test of the line's order takes milliseconds.
vi.mock("../mcp/local/services/local-execution-lock-constants.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../mcp/local/services/local-execution-lock-constants.js")>()),
  POLL_INTERVAL_MS: 20,
  WAITER_ABANDON_MS: 2_000,
}));

const HOME_ENV_VAR = os.platform() === "win32" ? "USERPROFILE" : "HOME";
const RUN_TIMEOUT_MS = 60_000;
const DEAD_PID = 987654321;

let tempHome: string;
let savedHome: string | undefined;

beforeEach(() => {
  tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "muggle-lock-test-"));
  savedHome = process.env[HOME_ENV_VAR];
  process.env[HOME_ENV_VAR] = tempHome;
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

// A waiter still polling in this process may be mid-write: the lock truncates before it writes, and only
// its own readers wait out a write under the modify-lock. A test reading beside them retries a torn read.
async function readLockFile() {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return JSON.parse(fs.readFileSync(lockFilePath(), "utf-8"));
    } catch (error) {
      if (!(error instanceof SyntaxError) || attempt >= 50) throw error;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }
}

function writeLockFile(state: unknown): void {
  fs.mkdirSync(path.dirname(lockFilePath()), { recursive: true });
  fs.writeFileSync(lockFilePath(), JSON.stringify(state));
}

function pullRequestOpenedAt(createdAt: number): ICheckoutPullRequest {
  return { number: createdAt, url: "", createdAt: createdAt };
}

async function acquire(
  cwd: string,
  pullRequest: ICheckoutPullRequest | null = null,
  priority?: StudioJobPriorityEnum,
  options: { isExclusive?: boolean; concurrencyLimit?: number } = {},
) {
  const { acquireLocalExecutionLock } = await loadLockModule();
  return await acquireLocalExecutionLock({
    cwd: cwd,
    runTimeoutMs: RUN_TIMEOUT_MS,
    isExclusive: options.isExclusive ?? false,
    concurrencyLimit: options.concurrencyLimit ?? 1,
    lookUpPullRequest: async () => pullRequest,
    priority: priority,
  });
}

function acquirePooled(cwd: string, concurrencyLimit: number) {
  return acquire(cwd, null, undefined, { concurrencyLimit: concurrencyLimit });
}

function acquireExclusive(cwd: string) {
  return acquire(cwd, null, undefined, { isExclusive: true, concurrencyLimit: 3 });
}

async function waitForWaiters(count: number): Promise<void> {
  const deadline = Date.now() + 5_000;
  while (((await readLockFile()).waiters ?? []).length < count) {
    if (Date.now() > deadline) throw new Error(`never saw ${count} waiters`);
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

describe("local-execution pool", () => {
  it("creates the lock file on first acquire and deletes it on release", async () => {
    const handle = await acquire("/some/worktree");
    expect(fs.existsSync(lockFilePath())).toBe(true);

    await handle.release();
    expect(fs.existsSync(lockFilePath())).toBe(false);
  });

  it("runs checkouts side by side up to the limit, refilling a slot as one frees", async () => {
    const firstRun = await acquirePooled("/worktree/a", 2);
    const secondRun = await acquirePooled("/worktree/b", 2);
    const thirdRun = acquirePooled("/worktree/c", 2);

    expect(await isAcquiredWithin(thirdRun, 300)).toBe(false);
    expect(await holderCwds()).toEqual([normalized("/worktree/a"), normalized("/worktree/b")]);

    await firstRun.release();
    const thirdHandle = await thirdRun;
    expect(await holderCwds()).toEqual([normalized("/worktree/b"), normalized("/worktree/c")]);

    await secondRun.release();
    await thirdHandle.release();
    expect(fs.existsSync(lockFilePath())).toBe(false);
  });

  it("counts runs of one checkout and process separately, each releasing only its own slot", async () => {
    const firstRun = await acquirePooled("/same/worktree", 3);
    const secondRun = await acquirePooled("/same/worktree", 3);
    expect((await readLockFile()).holders).toHaveLength(2);

    await firstRun.release();
    await firstRun.release();
    expect((await readLockFile()).holders).toHaveLength(1);

    await secondRun.release();
    expect(fs.existsSync(lockFilePath())).toBe(false);
  });

  it("starts an exclusive run only once every slot is free, and keeps every other run out while it holds", async () => {
    const pooledRun = await acquirePooled("/worktree/a", 3);
    const exclusiveRun = acquireExclusive("/worktree/old-studio");
    expect(await isAcquiredWithin(exclusiveRun, 300)).toBe(false);

    await pooledRun.release();
    const exclusiveHandle = await exclusiveRun;
    const blockedRun = acquirePooled("/worktree/b", 3);
    expect(await isAcquiredWithin(blockedRun, 300)).toBe(false);

    await exclusiveHandle.release();
    await (await blockedRun).release();
  });

  it("holds later runs back behind an exclusive run waiting ahead, though slots are free", async () => {
    const pooledRun = await acquirePooled("/worktree/a", 3);
    const exclusiveRun = acquireExclusive("/worktree/old-studio");
    await waitForWaiters(1);

    const laterRun = acquirePooled("/worktree/b", 3);
    expect(await isAcquiredWithin(laterRun, 300)).toBe(false);

    await pooledRun.release();
    await (await exclusiveRun).release();
    await (await laterRun).release();
  });

  it("writes the fields an older server reads so it waits while pooled runs hold", async () => {
    const firstRun = await acquirePooled("/worktree/a", 2);
    const secondRun = await acquirePooled("/worktree/b", 2);

    const state = await readLockFile();
    expect(state.holderCwd).toBe("");
    expect(state.holderPids).toEqual([process.pid, process.pid]);
    expect(state.holdDeadlineAt).toBe(Math.max(...state.holders.map((holder: { holdDeadlineAt: number }) => holder.holdDeadlineAt)));

    await firstRun.release();
    await secondRun.release();
  });

  it("reads an older server's holder as exclusive", async () => {
    writeLockFile({
      holderCwd: normalized("/worktree/old-server"),
      holderPids: [process.pid],
      acquiredAt: Date.now(),
      holdDeadlineAt: Date.now() + 60_000,
    });

    const pooledRun = acquirePooled("/worktree/a", 3);
    expect(await isAcquiredWithin(pooledRun, 300)).toBe(false);

    writeLockFile({ ...(await readLockFile()), holderCwd: "", holderPids: [] });
    await (await pooledRun).release();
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
    const waitingRun = await acquirePooled("/worktree/a", 2);
    const otherRun = await acquirePooled("/worktree/b", 2);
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

  it("moves nothing in the pool state for a run that already released", async () => {
    const releasedRun = await acquirePooled("/worktree/a", 2);
    const otherRun = await acquirePooled("/worktree/a", 2);
    await releasedRun.release();
    const stateBeforeExtend = await readLockFile();

    await releasedRun.extendHoldDeadline(10 * 60_000);

    expect(await readLockFile()).toEqual(stateBeforeExtend);
    await otherRun.release();
  });

  it("serves the oldest open pull request first, whatever order the waiters asked in", async () => {
    const holder = await acquire("/worktree/holder");
    const served: string[] = [];
    const waitFor = (cwd: string, pullRequest: ICheckoutPullRequest | null) =>
      acquire(cwd, pullRequest).then((handle) => {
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
      acquire(cwd, pullRequest, priority).then((handle) => {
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
    await (await promotion).release();

    expect(served).toEqual(["/worktree/internal", "/worktree/unnamed", "/worktree/promotion"]);
  });

  it("keeps the waiting line when the last holder releases", async () => {
    const holder = await acquire("/worktree/a");
    const waiter = { cwd: normalized("/worktree/b"), pid: process.pid, enqueuedAt: Date.now(), lastPolledAt: Date.now() };
    writeLockFile({ ...(await readLockFile()), waiters: [waiter] });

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

describe("resolveLocalRunConcurrencyLimit", () => {
  it.each([
    { configuredLimit: undefined, expectedLimit: 3 },
    { configuredLimit: "5", expectedLimit: 5 },
    { configuredLimit: "1", expectedLimit: 1 },
    { configuredLimit: "0", expectedLimit: 3 },
    { configuredLimit: "many", expectedLimit: 3 },
  ])("reads $configuredLimit as $expectedLimit", async ({ configuredLimit, expectedLimit }) => {
    const { resolveLocalRunConcurrencyLimit } = await loadLockModule();
    const env = configuredLimit === undefined ? {} : { MUGGLE_LOCAL_RUN_CONCURRENCY: configuredLimit };

    expect(resolveLocalRunConcurrencyLimit(env)).toBe(expectedLimit);
  });
});

describe("local-execution pool while Studio waits for its session", () => {
  it("frees the run's slot while it waits, so another run may start", async () => {
    const waitingRun = await acquire("/worktree/a");

    await waitingRun.yieldForSessionWait();
    const otherRun = await acquire("/worktree/b");

    expect(await holderCwds()).toEqual([normalized("/worktree/b")]);
    await otherRun.release();
    await waitingRun.release();
    expect(fs.existsSync(lockFilePath())).toBe(false);
  });

  it("counts the run again once Studio holds its session, even past the limit, until the run ends", async () => {
    const waitingRun = await acquire("/worktree/a");
    await waitingRun.yieldForSessionWait();
    const otherRun = await acquire("/worktree/b");

    await waitingRun.reclaimAfterSessionWait();

    expect(await holderCwds()).toEqual([normalized("/worktree/b"), normalized("/worktree/a")]);
    await otherRun.release();
    const blockedRun = acquire("/worktree/c");
    expect(await isAcquiredWithin(blockedRun, 300)).toBe(false);

    await waitingRun.release();
    const servedRun = await blockedRun;
    expect(await holderCwds()).toEqual([normalized("/worktree/c")]);
    await servedRun.release();
    expect(fs.existsSync(lockFilePath())).toBe(false);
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
