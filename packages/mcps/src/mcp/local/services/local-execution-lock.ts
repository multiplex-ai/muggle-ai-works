/**
 * Cross-process pool for local Electron execution.
 *
 * Bounds how many muggle-test runs execute at once on this machine, across
 * worktrees and MCP server processes. A run whose Studio browses in a session
 * folder of its own takes one of up to `concurrencyLimit` slots; a run whose
 * Studio cannot do that is exclusive, starting only once every slot is free and
 * keeping every other run out until it ends. A slot freed is refilled from the
 * waiting line.
 *
 * Waiting callers form a line served by class, then oldest open pull request,
 * then in the order they asked; a waiter that stops polling or exits loses its
 * place, and an exclusive waiter holds back everyone behind it. A holder past
 * its run's timeout and grace is taken as stuck and stops counting, so no live
 * but unresponsive process holds every other run back.
 *
 * A run whose Studio waits for its session stops counting until Studio holds
 * it, so another run may start meanwhile; it then counts again even past the
 * limit, since it is already under way. A run whose Studio waits for the
 * person at the computer keeps counting, its deadline moved later by the wait.
 *
 * Older servers read only `holderCwd`, `holderPids` and `holdDeadlineAt`, which
 * are written beside the holders so they wait for pooled runs; their holders
 * read as exclusive here.
 */

import { randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";

import { getDataDir } from "../../../shared/data-dir.js";
import { getLogger } from "../../../shared/logger.js";
import { lookUpCheckoutPullRequest } from "../../../shared/queue-priority/pull-request-lookup.js";
import { compareQueuePlaces } from "../../../shared/queue-priority/queue-priority.js";
import type {
  PullRequestLookup,
  StudioJobPriorityEnum,
} from "../../../shared/queue-priority/queue-priority-types.js";
import {
  DEFAULT_LOCAL_RUN_CONCURRENCY_LIMIT,
  HOLD_OVERRUN_GRACE_MS,
  LEGACY_HOLDER_ID_PREFIX,
  LEGACY_RESUMED_HOLDER_ID_PREFIX,
  LOCAL_RUN_CONCURRENCY_ENV_VAR,
  LOCK_FILE_NAME,
  MODIFY_LOCK_RETRY_MS,
  MODIFY_LOCK_STALE_MS,
  MODIFY_LOCK_SUFFIX,
  POLL_INTERVAL_MS,
  POOLED_LEGACY_HOLDER_CWD,
  WAIT_LOG_INTERVAL_MS,
  WAITER_ABANDON_MS,
} from "./local-execution-lock-constants.js";
import {
  type ILocalExecutionLockHandle,
  type ILockHolder,
  type ILockState,
  type ILockWaiter,
  type ITryAcquireOutcome,
  LockHoldStateEnum,
} from "./local-execution-lock-types.js";

export type { ILocalExecutionLockHandle, ILockState } from "./local-execution-lock-types.js";

function lockFilePath(): string {
  return path.join(getDataDir(), LOCK_FILE_NAME);
}

function modifyLockPath(): string {
  return lockFilePath() + MODIFY_LOCK_SUFFIX;
}

/**
 * Normalize a path for cross-process equality. Case-insensitive on Windows so
 * `C:\Users\foo` and `c:\users\foo` map to the same holder.
 */
function normalizeCwd(cwd: string): string {
  const resolved = path.resolve(cwd);
  return os.platform() === "win32" ? resolved.toLowerCase() : resolved;
}

function pidIsAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ESRCH") return false;
    if (code === "EPERM") return true;
    return false;
  }
}

async function readState(): Promise<ILockState | null> {
  try {
    const raw = await fs.readFile(lockFilePath(), "utf-8");
    return JSON.parse(raw) as ILockState;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function writeState(state: ILockState): Promise<void> {
  await fs.writeFile(lockFilePath(), JSON.stringify(state, null, 2), "utf-8");
}

async function deleteStateFile(): Promise<void> {
  try {
    await fs.unlink(lockFilePath());
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

/**
 * Hold the modify-lock sidecar for the duration of `fn`. Sidecar is an atomic
 * `wx` create against `local-execution.lock.modify`. Held only across small
 * read-modify-write operations (microseconds-to-milliseconds), so contention
 * is rare.
 */
async function withModifyLock<T>(fn: () => Promise<T>): Promise<T> {
  await fs.mkdir(path.dirname(modifyLockPath()), { recursive: true });
  const modifyPath = modifyLockPath();
  let fileHandle: fs.FileHandle | null = null;

  while (fileHandle === null) {
    try {
      fileHandle = await fs.open(modifyPath, "wx");
    } catch (error) {
      // On Windows a sidecar another acquirer is still deleting refuses a new open with EPERM until it is gone.
      const openErrorCode = (error as NodeJS.ErrnoException).code;
      const isSidecarBusy = openErrorCode === "EEXIST" || (openErrorCode === "EPERM" && os.platform() === "win32");
      if (!isSidecarBusy) throw error;
      // Try to clean up a stale modify-lock left by a crashed acquirer.
      try {
        const stat = await fs.stat(modifyPath);
        if (Date.now() - stat.mtimeMs > MODIFY_LOCK_STALE_MS) {
          await fs.unlink(modifyPath).catch(() => undefined);
          continue;
        }
      } catch {
        // stat or unlink race — retry
      }
      await new Promise((r) => setTimeout(r, MODIFY_LOCK_RETRY_MS));
    }
  }

  try {
    await fileHandle.writeFile(JSON.stringify({ pid: process.pid, ts: Date.now() }));
    return await fn();
  } finally {
    await fileHandle.close().catch(() => undefined);
    await fs.unlink(modifyPath).catch(() => undefined);
  }
}

/**
 * How many runs may execute at once, from {@link LOCAL_RUN_CONCURRENCY_ENV_VAR} when it holds a
 * positive integer, else {@link DEFAULT_LOCAL_RUN_CONCURRENCY_LIMIT}.
 *
 * @param env - The environment to read; the process's own unless a test passes another.
 */
export function resolveLocalRunConcurrencyLimit(env: NodeJS.ProcessEnv = process.env): number {
  const configuredLimit = Number.parseInt(env[LOCAL_RUN_CONCURRENCY_ENV_VAR]?.trim() ?? "", 10);
  return Number.isInteger(configuredLimit) && configuredLimit > 0 ? configuredLimit : DEFAULT_LOCAL_RUN_CONCURRENCY_LIMIT;
}

function isLegacyHolder(holder: ILockHolder): boolean {
  return holder.holderId.startsWith(LEGACY_HOLDER_ID_PREFIX) || holder.holderId.startsWith(LEGACY_RESUMED_HOLDER_ID_PREFIX);
}

// An older server records its holders only as pids beside ours, and its resumed runs apart; both need the
// machine to themselves. A pid the holder list does not account for is one of its holders.
function readRecordedHolders(state: ILockState): ILockHolder[] {
  const pooledHolders = state.holders ?? [];
  const unaccountedPids = [...state.holderPids];
  for (const pooledHolder of pooledHolders) {
    const pidIndex = unaccountedPids.indexOf(pooledHolder.pid);
    if (pidIndex >= 0) unaccountedPids.splice(pidIndex, 1);
  }
  const legacyHolders = unaccountedPids.map((pid, holderIndex) => ({
    holderId: `${LEGACY_HOLDER_ID_PREFIX}${pid}-${holderIndex}`,
    cwd: state.holderCwd,
    pid: pid,
    acquiredAt: state.acquiredAt,
    holdDeadlineAt: state.holdDeadlineAt ?? Number.POSITIVE_INFINITY,
    isExclusive: true,
  }));
  const legacyResumedHolders = (state.resumedHolders ?? []).map((resumedHolder, holderIndex) => ({
    holderId: `${LEGACY_RESUMED_HOLDER_ID_PREFIX}${resumedHolder.pid}-${holderIndex}`,
    cwd: resumedHolder.cwd,
    pid: resumedHolder.pid,
    acquiredAt: state.acquiredAt,
    holdDeadlineAt: resumedHolder.holdDeadlineAt,
    isExclusive: true,
  }));
  return [...pooledHolders, ...legacyHolders, ...legacyResumedHolders];
}

// A holder whose process exited crashed; one alive past its deadline is stuck. Either way it stops counting.
function findResponsiveHolders(params: { state: ILockState; now: number }): ILockHolder[] {
  return readRecordedHolders(params.state).filter((holder) => {
    if (!pidIsAlive(holder.pid)) {
      getLogger().warn("Dropping an exited local-execution holder", { holderCwd: holder.cwd, exitedPid: holder.pid });
      return false;
    }
    if (params.now > holder.holdDeadlineAt) {
      getLogger().warn("Passing over a stuck local-execution holder — it outran its run timeout", {
        stuckCwd: holder.cwd,
        stuckPid: holder.pid,
        overrunSec: Math.round((params.now - holder.holdDeadlineAt) / 1000),
      });
      return false;
    }
    return true;
  });
}

function isSameWaiter(left: ILockWaiter, right: ILockWaiter): boolean {
  if (left.waiterId !== undefined || right.waiterId !== undefined) return left.waiterId === right.waiterId;
  return left.cwd === right.cwd && left.pid === right.pid;
}

// Absent on a waiter an older server recorded, which needs the machine to itself.
function isExclusiveWaiter(waiter: ILockWaiter): boolean {
  return waiter.isExclusive !== false;
}

// Written so an older server reads it as it wrote it: its holders keep their cwd, which it must match to release.
function buildState(params: { holders: ILockHolder[]; waiters: ILockWaiter[] }): ILockState {
  const pidHolders = params.holders.filter((holder) => !holder.holderId.startsWith(LEGACY_RESUMED_HOLDER_ID_PREFIX));
  const legacyPidHolder = pidHolders.find((holder) => holder.holderId.startsWith(LEGACY_HOLDER_ID_PREFIX));
  const legacyResumedHolders = params.holders.filter((holder) => holder.holderId.startsWith(LEGACY_RESUMED_HOLDER_ID_PREFIX));
  return {
    holders: params.holders.filter((holder) => !isLegacyHolder(holder)),
    holderCwd: legacyPidHolder?.cwd ?? POOLED_LEGACY_HOLDER_CWD,
    holderPids: pidHolders.map((holder) => holder.pid),
    acquiredAt: pidHolders.length === 0 ? 0 : Math.min(...pidHolders.map((holder) => holder.acquiredAt)),
    holdDeadlineAt: pidHolders.length === 0 ? undefined : Math.max(...pidHolders.map((holder) => holder.holdDeadlineAt)),
    waiters: params.waiters,
    ...(legacyResumedHolders.length === 0
      ? {}
      : {
          resumedHolders: legacyResumedHolders.map((holder) => ({
            cwd: holder.cwd,
            pid: holder.pid,
            holdDeadlineAt: holder.holdDeadlineAt,
          })),
        }),
  };
}

async function commitState(params: { holders: ILockHolder[]; waiters: ILockWaiter[] }): Promise<void> {
  if (params.holders.length === 0 && params.waiters.length === 0) {
    await deleteStateFile();
    return;
  }
  await writeState(buildState(params));
}

/**
 * Whether a caller may take a slot now. An exclusive holder keeps everyone out; an exclusive caller
 * needs every slot free and no one ahead of it. Otherwise the caller takes a slot when more are free
 * than callers waiting ahead of it, and no exclusive caller waits ahead.
 */
function isSlotFreeForCaller(params: {
  caller: ILockWaiter;
  holders: ILockHolder[];
  waitersAhead: ILockWaiter[];
  concurrencyLimit: number;
}): boolean {
  if (params.holders.some((holder) => holder.isExclusive)) return false;
  if (isExclusiveWaiter(params.caller)) return params.holders.length === 0 && params.waitersAhead.length === 0;
  if (params.waitersAhead.some(isExclusiveWaiter)) return false;
  return params.holders.length + params.waitersAhead.length < params.concurrencyLimit;
}

/**
 * One attempt, under the modify-lock. The caller takes a slot when one is free for it; otherwise it
 * records its place in line and is told who blocks it.
 */
async function tryAcquireOnce(params: {
  caller: ILockWaiter;
  holderId: string;
  holdLimitMs: number;
  concurrencyLimit: number;
}): Promise<ITryAcquireOutcome> {
  return await withModifyLock(async (): Promise<ITryAcquireOutcome> => {
    const now = Date.now();
    const existing = await readState();
    const previousPlace = existing?.waiters?.find((waiter) => isSameWaiter(waiter, params.caller));
    const caller: ILockWaiter = {
      ...params.caller,
      enqueuedAt: Math.min(params.caller.enqueuedAt, previousPlace?.enqueuedAt ?? Number.POSITIVE_INFINITY),
      lastPolledAt: now,
    };
    const otherWaiters = (existing?.waiters ?? []).filter(
      (waiter) => !isSameWaiter(waiter, caller) && pidIsAlive(waiter.pid) && now - waiter.lastPolledAt <= WAITER_ABANDON_MS,
    );
    const holders = existing === null ? [] : findResponsiveHolders({ state: existing, now: now });
    const waitersAhead = otherWaiters.filter((waiter) => compareQueuePlaces(waiter, caller) < 0);

    if (
      isSlotFreeForCaller({
        caller: caller,
        holders: holders,
        waitersAhead: waitersAhead,
        concurrencyLimit: params.concurrencyLimit,
      })
    ) {
      const acquiredHolder: ILockHolder = {
        holderId: params.holderId,
        cwd: caller.cwd,
        pid: caller.pid,
        acquiredAt: now,
        holdDeadlineAt: now + params.holdLimitMs,
        isExclusive: isExclusiveWaiter(caller),
      };
      await commitState({ holders: [...holders, acquiredHolder], waiters: otherWaiters });
      return { acquired: true };
    }

    const line = [...otherWaiters, caller].sort(compareQueuePlaces);
    const blockingState = buildState({ holders: holders, waiters: line });
    await writeState(blockingState);
    return {
      acquired: false,
      blockingState: blockingState,
      position: line.findIndex((waiter) => isSameWaiter(waiter, caller)) + 1,
    };
  });
}

// A holder an older server rewrote keeps its pid but loses its id, so it is then known by its pid.
function isOwnHolder(holder: ILockHolder, params: { holderId: string; normalizedCwd: string; pid: number }): boolean {
  return holder.holderId === params.holderId || (holder.holderId.startsWith(LEGACY_HOLDER_ID_PREFIX) && holder.pid === params.pid);
}

async function removeHolder(params: { holderId: string; normalizedCwd: string; pid: number }): Promise<void> {
  await withModifyLock(async () => {
    const existing = await readState();
    if (existing === null) return;
    const holders = findResponsiveHolders({ state: existing, now: Date.now() });
    const removalIndex = holders.findIndex((holder) => isOwnHolder(holder, params));
    if (removalIndex < 0) {
      getLogger().warn("Release skipped — no longer a holder; its slot passed on", { ourCwd: params.normalizedCwd });
    }
    await commitState({
      holders: removalIndex < 0 ? holders : [...holders.slice(0, removalIndex), ...holders.slice(removalIndex + 1)],
      waiters: existing.waiters ?? [],
    });
  });
}

/** Count a run again after its Studio session wait: it is already under way, so it counts even past the limit. */
async function reclaimHolder(params: { holder: ILockHolder }): Promise<void> {
  await withModifyLock(async () => {
    const existing = await readState();
    const holders = existing === null ? [] : findResponsiveHolders({ state: existing, now: Date.now() });
    await commitState({ holders: [...holders, params.holder], waiters: existing?.waiters ?? [] });
  });
}

/** Move a counted run's deadline later in the pool state; a run no longer counted has nothing to move. */
async function extendHolderDeadline(params: {
  holderId: string;
  normalizedCwd: string;
  pid: number;
  holdDeadlineAt: number;
}): Promise<void> {
  await withModifyLock(async () => {
    const existing = await readState();
    if (existing === null) return;
    const holders = readRecordedHolders(existing);
    if (!holders.some((holder) => isOwnHolder(holder, params))) return;
    await commitState({
      holders: holders.map((holder) =>
        isOwnHolder(holder, params)
          ? { ...holder, holdDeadlineAt: Math.max(holder.holdDeadlineAt, params.holdDeadlineAt) }
          : holder,
      ),
      waiters: existing.waiters ?? [],
    });
  });
}

// Session-wait states arrive from a stream handler and release from the run's end, so each change waits for the one before.
function createLockHandle(params: { holder: ILockHolder }): ILocalExecutionLockHandle {
  let holdState = LockHoldStateEnum.Holding;
  let holdDeadlineAt = params.holder.holdDeadlineAt;
  let pendingTransition: Promise<void> = Promise.resolve();
  const enqueueTransition = (applyTransition: () => Promise<void>): Promise<void> => {
    pendingTransition = pendingTransition.catch(() => undefined).then(applyTransition);
    return pendingTransition;
  };
  const holderIdentity = {
    holderId: params.holder.holderId,
    normalizedCwd: params.holder.cwd,
    pid: params.holder.pid,
  };

  return {
    release: () =>
      enqueueTransition(async () => {
        const leavingState = holdState;
        holdState = LockHoldStateEnum.Released;
        if (leavingState !== LockHoldStateEnum.Holding) return;
        await removeHolder(holderIdentity);
      }),
    yieldForSessionWait: () =>
      enqueueTransition(async () => {
        if (holdState !== LockHoldStateEnum.Holding) return;
        await removeHolder(holderIdentity);
        holdState = LockHoldStateEnum.YieldedForSessionWait;
      }),
    reclaimAfterSessionWait: () =>
      enqueueTransition(async () => {
        if (holdState !== LockHoldStateEnum.YieldedForSessionWait) return;
        await reclaimHolder({ holder: { ...params.holder, acquiredAt: Date.now(), holdDeadlineAt: holdDeadlineAt } });
        holdState = LockHoldStateEnum.Holding;
      }),
    extendHoldDeadline: (extensionMs: number) =>
      enqueueTransition(async () => {
        holdDeadlineAt += extensionMs;
        if (holdState !== LockHoldStateEnum.Holding) return;
        await extendHolderDeadline({ ...holderIdentity, holdDeadlineAt: holdDeadlineAt });
      }),
  };
}

/**
 * Take a slot in the local-run pool. Resolves when the caller may proceed.
 *
 * A non-exclusive caller takes one of `concurrencyLimit` slots, waiting in line
 * while all are taken or callers ranked ahead fill the free ones. An exclusive
 * caller waits until no run holds a slot. Dead holder pids, or live ones past
 * their deadline, stop counting.
 *
 * Logs a "waiting for ..." line every {@link WAIT_LOG_INTERVAL_MS}ms while blocked.
 *
 * @param params.cwd - The caller's checkout.
 * @param params.runTimeoutMs - The run's own timeout; past it and {@link HOLD_OVERRUN_GRACE_MS}, the caller is taken as stuck.
 * @param params.isExclusive - The run's Studio cannot browse in a session folder of its own, so it must run alone.
 * @param params.concurrencyLimit - Slots for runs that are not exclusive; {@link resolveLocalRunConcurrencyLimit} when absent.
 * @param params.lookUpPullRequest - Finds the checkout's open pull request, which ranks its place; `gh` unless a test injects its own.
 * @param params.priority - The run's class, which ranks its place ahead of its pull request; absent reads as Internal.
 */
export async function acquireLocalExecutionLock(params: {
  cwd: string;
  runTimeoutMs: number;
  isExclusive: boolean;
  concurrencyLimit?: number;
  lookUpPullRequest?: PullRequestLookup;
  priority?: StudioJobPriorityEnum;
}): Promise<ILocalExecutionLockHandle> {
  const normalizedCwd = normalizeCwd(params.cwd);
  const pid = process.pid;
  const startWaitAt = Date.now();
  const holderId = randomUUID();
  const concurrencyLimit = params.concurrencyLimit ?? resolveLocalRunConcurrencyLimit();
  const caller: ILockWaiter = {
    waiterId: holderId,
    cwd: normalizedCwd,
    pid: pid,
    priority: params.priority,
    pullRequest: await (params.lookUpPullRequest ?? lookUpCheckoutPullRequest)(normalizedCwd),
    enqueuedAt: startWaitAt,
    lastPolledAt: startWaitAt,
    isExclusive: params.isExclusive,
  };
  let lastWaitLogAt = 0;

  while (true) {
    const holdLimitMs = params.runTimeoutMs + HOLD_OVERRUN_GRACE_MS;
    const outcome = await tryAcquireOnce({
      caller: caller,
      holderId: holderId,
      holdLimitMs: holdLimitMs,
      concurrencyLimit: concurrencyLimit,
    });
    if (outcome.acquired) {
      const acquiredAt = Date.now();
      return createLockHandle({
        holder: {
          holderId: holderId,
          cwd: normalizedCwd,
          pid: pid,
          acquiredAt: acquiredAt,
          holdDeadlineAt: acquiredAt + holdLimitMs,
          isExclusive: params.isExclusive,
        },
      });
    }

    const now = Date.now();
    if (now - lastWaitLogAt >= WAIT_LOG_INTERVAL_MS) {
      const waitedSec = Math.round((now - startWaitAt) / 1000);
      getLogger().info("Waiting for a local-execution slot", {
        ourCwd: normalizedCwd,
        isExclusive: params.isExclusive,
        concurrencyLimit: concurrencyLimit,
        heldBy: outcome.blockingState?.holders?.map((holder) => holder.cwd),
        position: outcome.position,
        lineLength: outcome.blockingState?.waiters?.length,
        waitedSec: waitedSec,
      });
      lastWaitLogAt = now;
    }

    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
  }
}

/** Read the current pool state without modifying it. Returns null if nothing holds or waits. */
export async function readLocalExecutionLockState(): Promise<ILockState | null> {
  return readState();
}
