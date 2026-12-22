/**
 * Cross-process lock for local Electron execution, held by one work session at a time.
 *
 * A work session is the set of runs whose checkout holds one stack lease: the checkout root the lease is
 * keyed on names it. A session's first run takes the lock when no other session holds it and none waits
 * ahead; its later runs then start at once, side by side, as long as free memory holds another browser.
 * Every other session waits for the whole lock. The session keeps the lock while any of its runs
 * executes and through its idle window after the last one ends, so a dependent run starting right after
 * its producer keeps it unless another session waits; the hold lapses sooner when the session's lease ends.
 *
 * A run whose Studio cannot browse in a session folder of its own is exclusive: it runs alone within its
 * session. Waiting sessions are served by class, then oldest open pull request, then in the order they
 * asked; a waiter that stops polling or exits loses its place. A holder past its run's timeout and grace
 * is taken as stuck and stops counting.
 *
 * Holding the lock never lets a session pass a session that waits. A holding session's runs rank by
 * class, then the order they asked, as if their checkout had no pull request, so an old pull request
 * cannot keep the lock. Its new run queues behind another session's run that ranks ahead of it, while its
 * executing runs go on; once they end, the waiting session is let in without waiting out the idle window,
 * which keeps out only runs of a lower class. Class wins over arrival: a higher-class run is served ahead
 * of a lower-class one whether it holds or waits.
 *
 * A run whose Studio waits for its login session stays a holder, so its work session keeps the lock, but
 * stops counting against the machine until Studio holds it, so a sibling run may start meanwhile. A run
 * whose Studio waits for the person at the computer keeps counting, its deadline moved later by the wait.
 *
 * Older servers read only `holderCwd`, `holderPids` and `holdDeadlineAt`, which are written beside the
 * holders so they wait while runs execute; their holders are their own session and read as exclusive.
 */

import { randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";

import { getDataDir } from "../../../shared/data-dir.js";
import { getLogger } from "../../../shared/logger.js";
import { lookUpCheckoutPullRequest } from "../../../shared/queue-priority/pull-request-lookup.js";
import { compareQueueClasses, compareQueuePlaces } from "../../../shared/queue-priority/queue-priority.js";
import type {
  IQueuePlace,
  PullRequestLookup,
  StudioJobPriorityEnum,
} from "../../../shared/queue-priority/queue-priority-types.js";
import { hasLiveStackLease, resolveStackLeaseKey } from "../../../shared/service-stack/service-stack.js";
import {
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
  RUN_MEMORY_RAMP_MS,
  RUN_MEMORY_RESERVE_BYTES,
  SESSION_IDLE_HOLD_MS,
  WAIT_LOG_INTERVAL_MS,
  WAITER_ABANDON_MS,
} from "./local-execution-lock-constants.js";
import {
  type FreeMemoryReader,
  type ILocalExecutionLockHandle,
  type ILockHolder,
  type ILockSessionHold,
  type ILockState,
  type ILockWaiter,
  type ITryAcquireOutcome,
  LockHoldStateEnum,
  type StackLeaseLivenessReader,
  type WorkSessionKeyResolver,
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

// Writers truncate before they write, so a read that skips the modify-lock can land mid-write; the next poll reads again.
async function readStateOutsideModifyLock(): Promise<ILockState | null> {
  try {
    return await readState();
  } catch (error) {
    if (error instanceof SyntaxError) return null;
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
 * The most runs the holding work session executes at once, from {@link LOCAL_RUN_CONCURRENCY_ENV_VAR} when
 * it holds a positive integer.
 *
 * @param env - The environment to read; the process's own unless a test passes another.
 * @returns The cap, or undefined when free memory alone decides.
 */
export function resolveSessionRunCap(env: NodeJS.ProcessEnv = process.env): number | undefined {
  const configuredCap = Number.parseInt(env[LOCAL_RUN_CONCURRENCY_ENV_VAR]?.trim() ?? "", 10);
  return Number.isInteger(configuredCap) && configuredCap > 0 ? configuredCap : undefined;
}

function isLegacyHolder(holder: ILockHolder): boolean {
  return holder.holderId.startsWith(LEGACY_HOLDER_ID_PREFIX) || holder.holderId.startsWith(LEGACY_RESUMED_HOLDER_ID_PREFIX);
}

// A record an older server wrote carries no session; its checkout is its session, which is also the key
// this server's runs from that checkout use.
function sessionKeyOf(entry: { sessionKey?: string; cwd: string }): string {
  return entry.sessionKey ?? entry.cwd;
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

/**
 * The session hold still in force: its session has a run executing, or its idle window is open and its
 * lease, unless already found ended, is live.
 */
function findLiveSessionHold(params: {
  sessionHold: ILockSessionHold | undefined;
  holders: ILockHolder[];
  endedLeaseKey: string | undefined;
  now: number;
}): ILockSessionHold | undefined {
  const sessionHold = params.sessionHold;
  if (sessionHold === undefined) return undefined;
  if (params.holders.some((holder) => sessionKeyOf(holder) === sessionHold.sessionKey)) return sessionHold;
  if (params.now > sessionHold.heldUntil) return undefined;
  if (params.endedLeaseKey === sessionHold.sessionKey) return undefined;
  return sessionHold;
}

// A session's hold carries the highest class among its runs, so it keeps out only runs below all of them.
function resolveSessionHoldClass(
  ownSessionHold: ILockSessionHold | undefined,
  runPriority: StudioJobPriorityEnum | undefined,
): StudioJobPriorityEnum | undefined {
  if (ownSessionHold === undefined) return runPriority;
  return compareQueueClasses(runPriority, ownSessionHold.priority) < 0 ? runPriority : ownSessionHold.priority;
}

// A session that holds the lock gives up its pull request's precedence, so an old pull request cannot keep it.
function rankInLine(waiter: ILockWaiter, holdingSessionKeys: Set<string>): IQueuePlace {
  return holdingSessionKeys.has(sessionKeyOf(waiter)) ? { ...waiter, pullRequest: null } : waiter;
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
function buildState(params: {
  holders: ILockHolder[];
  waiters: ILockWaiter[];
  sessionHold: ILockSessionHold | undefined;
}): ILockState {
  const pidHolders = params.holders.filter((holder) => !holder.holderId.startsWith(LEGACY_RESUMED_HOLDER_ID_PREFIX));
  const legacyPidHolder = pidHolders.find((holder) => holder.holderId.startsWith(LEGACY_HOLDER_ID_PREFIX));
  const legacyResumedHolders = params.holders.filter((holder) => holder.holderId.startsWith(LEGACY_RESUMED_HOLDER_ID_PREFIX));
  return {
    holders: params.holders.filter((holder) => !isLegacyHolder(holder)),
    ...(params.sessionHold === undefined ? {} : { sessionHold: params.sessionHold }),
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

async function commitState(params: {
  holders: ILockHolder[];
  waiters: ILockWaiter[];
  sessionHold: ILockSessionHold | undefined;
}): Promise<void> {
  if (params.holders.length === 0 && params.waiters.length === 0 && params.sessionHold === undefined) {
    await deleteStateFile();
    return;
  }
  await writeState(buildState(params));
}

/**
 * Whether free memory holds one more browser beside the session's runs. A run started within
 * {@link RUN_MEMORY_RAMP_MS} has not yet taken its memory, so it counts against what is free.
 */
function hasRoomForAnotherRun(params: {
  sessionHolders: ILockHolder[];
  sessionRunCap: number | undefined;
  freeMemoryBytes: number;
  now: number;
}): boolean {
  if (params.sessionRunCap !== undefined) return params.sessionHolders.length < params.sessionRunCap;
  if (params.sessionHolders.length === 0) return true;
  const rampingRunCount = params.sessionHolders.filter((holder) => params.now - holder.acquiredAt < RUN_MEMORY_RAMP_MS).length;
  return params.freeMemoryBytes >= RUN_MEMORY_RESERVE_BYTES * (1 + rampingRunCount);
}

/**
 * Whether a run may start now. Another session's run executing, or a run of another session waiting
 * ahead, keeps it out, whether or not the caller's session holds the lock. Another session's idle hold
 * keeps it out only when that session's class is higher. Within its own session, an exclusive run
 * executes alone, and memory bounds the rest.
 */
function isRunAdmittedNow(params: {
  caller: ILockWaiter;
  holders: ILockHolder[];
  waitersAhead: ILockWaiter[];
  liveSessionHold: ILockSessionHold | undefined;
  sessionRunCap: number | undefined;
  freeMemoryBytes: number;
  now: number;
}): boolean {
  const callerSessionKey = sessionKeyOf(params.caller);
  if (params.holders.some((holder) => sessionKeyOf(holder) !== callerSessionKey)) return false;
  if (params.waitersAhead.some((waiter) => sessionKeyOf(waiter) !== callerSessionKey)) return false;
  const otherSessionHold = params.liveSessionHold?.sessionKey === callerSessionKey ? undefined : params.liveSessionHold;
  if (otherSessionHold !== undefined && compareQueueClasses(otherSessionHold.priority, params.caller.priority) < 0) return false;

  const siblingWaitersAhead = params.waitersAhead.filter((waiter) => sessionKeyOf(waiter) === callerSessionKey);
  const executingHolders = params.holders.filter((holder) => holder.isAwaitingLogin !== true);
  if (executingHolders.some((holder) => holder.isExclusive)) return false;
  if (isExclusiveWaiter(params.caller)) return executingHolders.length === 0 && siblingWaitersAhead.length === 0;
  if (siblingWaitersAhead.some(isExclusiveWaiter)) return false;
  return hasRoomForAnotherRun({
    sessionHolders: executingHolders,
    sessionRunCap: params.sessionRunCap,
    freeMemoryBytes: params.freeMemoryBytes,
    now: params.now,
  });
}

/**
 * One attempt, under the modify-lock. The caller starts when its run is admitted; otherwise it records
 * its place in line and is told who blocks it.
 */
async function tryAcquireOnce(params: {
  caller: ILockWaiter;
  holderId: string;
  holdLimitMs: number;
  sessionRunCap: number | undefined;
  endedLeaseKey: string | undefined;
  readFreeMemory: FreeMemoryReader;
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
    const liveSessionHold = findLiveSessionHold({
      sessionHold: existing?.sessionHold,
      holders: holders,
      endedLeaseKey: params.endedLeaseKey,
      now: now,
    });
    const holdingSessionKeys = new Set([
      ...holders.map(sessionKeyOf),
      ...(liveSessionHold === undefined ? [] : [liveSessionHold.sessionKey]),
    ]);
    const compareLinePlaces = (left: ILockWaiter, right: ILockWaiter): number =>
      compareQueuePlaces(rankInLine(left, holdingSessionKeys), rankInLine(right, holdingSessionKeys));
    const waitersAhead = otherWaiters.filter((waiter) => compareLinePlaces(waiter, caller) < 0);

    if (
      isRunAdmittedNow({
        caller: caller,
        holders: holders,
        waitersAhead: waitersAhead,
        liveSessionHold: liveSessionHold,
        sessionRunCap: params.sessionRunCap,
        freeMemoryBytes: params.readFreeMemory(),
        now: now,
      })
    ) {
      const acquiredHolder: ILockHolder = {
        holderId: params.holderId,
        cwd: caller.cwd,
        sessionKey: sessionKeyOf(caller),
        pid: caller.pid,
        acquiredAt: now,
        holdDeadlineAt: now + params.holdLimitMs,
        isExclusive: isExclusiveWaiter(caller),
      };
      const ownSessionHold = liveSessionHold?.sessionKey === sessionKeyOf(caller) ? liveSessionHold : undefined;
      await commitState({
        holders: [...holders, acquiredHolder],
        waiters: otherWaiters,
        sessionHold: {
          sessionKey: sessionKeyOf(caller),
          heldUntil: Math.max(ownSessionHold?.heldUntil ?? 0, now + SESSION_IDLE_HOLD_MS),
          priority: resolveSessionHoldClass(ownSessionHold, caller.priority),
        },
      });
      return { acquired: true };
    }

    const line = [...otherWaiters, caller].sort(compareLinePlaces);
    const blockingState = buildState({ holders: holders, waiters: line, sessionHold: liveSessionHold });
    await writeState(blockingState);
    return {
      acquired: false,
      blockingState: blockingState,
      position: line.findIndex((waiter) => isSameWaiter(waiter, caller)) + 1,
    };
  });
}

/**
 * The ended lease, if the lock is held between runs by a session whose lease is gone. Read before the
 * modify-lock is taken: the lease ledger may wait on the services it tracks, too long to hold that lock.
 */
async function findEndedSessionLease(params: {
  callerSessionKey: string;
  isLeaseLive: StackLeaseLivenessReader;
}): Promise<string | undefined> {
  const state = await readStateOutsideModifyLock();
  const sessionHold = state?.sessionHold;
  if (sessionHold === undefined || sessionHold.sessionKey === params.callerSessionKey) return undefined;
  if ((state?.holders ?? []).some((holder) => sessionKeyOf(holder) === sessionHold.sessionKey)) return undefined;
  if (Date.now() > sessionHold.heldUntil) return undefined;
  return (await params.isLeaseLive(sessionHold.sessionKey)) ? undefined : sessionHold.sessionKey;
}

// A holder an older server rewrote keeps its pid but loses its id, so it is then known by its pid.
function isOwnHolder(holder: ILockHolder, params: { holderId: string; normalizedCwd: string; pid: number }): boolean {
  return holder.holderId === params.holderId || (holder.holderId.startsWith(LEGACY_HOLDER_ID_PREFIX) && holder.pid === params.pid);
}

/**
 * Take the run out of the holders. When it was its session's last run, the session keeps the lock
 * through its idle window, so its next run starts without losing it.
 */
async function removeHolder(params: {
  holderId: string;
  normalizedCwd: string;
  sessionKey: string;
  pid: number;
  priority: StudioJobPriorityEnum | undefined;
}): Promise<void> {
  await withModifyLock(async () => {
    const existing = await readState();
    if (existing === null) return;
    const now = Date.now();
    const holders = findResponsiveHolders({ state: existing, now: now });
    const removalIndex = holders.findIndex((holder) => isOwnHolder(holder, params));
    if (removalIndex < 0) {
      getLogger().warn("Release skipped — no longer a holder", { ourCwd: params.normalizedCwd });
    }
    const remainingHolders = removalIndex < 0 ? holders : [...holders.slice(0, removalIndex), ...holders.slice(removalIndex + 1)];
    const isSessionStillRunning = remainingHolders.some((holder) => sessionKeyOf(holder) === params.sessionKey);
    const isOwnSessionHolding = existing.sessionHold === undefined || existing.sessionHold.sessionKey === params.sessionKey;
    await commitState({
      holders: remainingHolders,
      waiters: existing.waiters ?? [],
      sessionHold:
        isOwnSessionHolding && !isSessionStillRunning
          ? {
              sessionKey: params.sessionKey,
              heldUntil: now + SESSION_IDLE_HOLD_MS,
              priority: resolveSessionHoldClass(existing.sessionHold, params.priority),
            }
          : existing.sessionHold,
    });
  });
}

/** Mark the run as waiting for a login, or as executing again; a run no longer counted has nothing to mark. */
async function markHolderAwaitingLogin(params: {
  holderId: string;
  normalizedCwd: string;
  pid: number;
  isAwaitingLogin: boolean;
}): Promise<void> {
  await withModifyLock(async () => {
    const existing = await readState();
    if (existing === null) return;
    const holders = findResponsiveHolders({ state: existing, now: Date.now() });
    if (!holders.some((holder) => isOwnHolder(holder, params))) return;
    await commitState({
      holders: holders.map((holder) =>
        isOwnHolder(holder, params) ? { ...holder, isAwaitingLogin: params.isAwaitingLogin } : holder,
      ),
      waiters: existing.waiters ?? [],
      sessionHold: existing.sessionHold,
    });
  });
}

/** Move a counted run's deadline later in the lock state; a run no longer counted has nothing to move. */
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
      sessionHold: existing.sessionHold,
    });
  });
}

// Session-wait states arrive from a stream handler and release from the run's end, so each change waits for the one before.
function createLockHandle(params: {
  holder: ILockHolder;
  sessionKey: string;
  priority: StudioJobPriorityEnum | undefined;
}): ILocalExecutionLockHandle {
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
    sessionKey: params.sessionKey,
    pid: params.holder.pid,
  };

  return {
    release: () =>
      enqueueTransition(async () => {
        const leavingState = holdState;
        holdState = LockHoldStateEnum.Released;
        if (leavingState === LockHoldStateEnum.Released) return;
        await removeHolder({ ...holderIdentity, priority: params.priority });
      }),
    yieldForSessionWait: () =>
      enqueueTransition(async () => {
        if (holdState !== LockHoldStateEnum.Holding) return;
        await markHolderAwaitingLogin({ ...holderIdentity, isAwaitingLogin: true });
        holdState = LockHoldStateEnum.YieldedForSessionWait;
      }),
    reclaimAfterSessionWait: () =>
      enqueueTransition(async () => {
        if (holdState !== LockHoldStateEnum.YieldedForSessionWait) return;
        await markHolderAwaitingLogin({ ...holderIdentity, isAwaitingLogin: false });
        holdState = LockHoldStateEnum.Holding;
      }),
    extendHoldDeadline: (extensionMs: number) =>
      enqueueTransition(async () => {
        holdDeadlineAt += extensionMs;
        if (holdState === LockHoldStateEnum.Released) return;
        await extendHolderDeadline({ ...holderIdentity, holdDeadlineAt: holdDeadlineAt });
      }),
  };
}

/**
 * Wait until the run may start under its work session's hold of the lock. Resolves when it may proceed.
 *
 * The run's session takes the lock when no other session's run executes and none waits ahead; a run of
 * the session already holding it starts at once while free memory holds another browser, unless another
 * session's run waits ahead of it, which then goes first. An exclusive run starts only when no sibling
 * executes. Dead holder pids, or live ones past their deadline, stop counting.
 *
 * Logs a "waiting for ..." line every {@link WAIT_LOG_INTERVAL_MS}ms while blocked.
 *
 * @param params.cwd - The caller's checkout.
 * @param params.runTimeoutMs - The run's own timeout; past it and {@link HOLD_OVERRUN_GRACE_MS}, the caller is taken as stuck.
 * @param params.isExclusive - The run's Studio cannot browse in a session folder of its own, so it must run alone.
 * @param params.sessionRunCap - The most runs the session executes at once; {@link resolveSessionRunCap} when absent, then free memory.
 * @param params.lookUpPullRequest - Finds the checkout's open pull request, which ranks its place; `gh` unless a test injects its own.
 * @param params.priority - The run's class, which ranks its place ahead of its pull request; absent reads as Internal.
 * @param params.resolveSessionKey - Names the run's work session; the checkout root its stack lease is keyed on unless a test injects its own.
 * @param params.isLeaseLive - Whether a session's stack lease is still live; the lease ledger unless a test injects its own.
 * @param params.readFreeMemory - The machine's free memory; the OS reading unless a test injects its own.
 */
export async function acquireLocalExecutionLock(params: {
  cwd: string;
  runTimeoutMs: number;
  isExclusive: boolean;
  sessionRunCap?: number;
  lookUpPullRequest?: PullRequestLookup;
  priority?: StudioJobPriorityEnum;
  resolveSessionKey?: WorkSessionKeyResolver;
  isLeaseLive?: StackLeaseLivenessReader;
  readFreeMemory?: FreeMemoryReader;
}): Promise<ILocalExecutionLockHandle> {
  const normalizedCwd = normalizeCwd(params.cwd);
  const sessionKey = await (params.resolveSessionKey ?? ((cwd: string) => resolveStackLeaseKey({ cwd: cwd })))(params.cwd);
  const isLeaseLive = params.isLeaseLive ?? hasLiveStackLease;
  const readFreeMemory = params.readFreeMemory ?? os.freemem;
  const pid = process.pid;
  const startWaitAt = Date.now();
  const holderId = randomUUID();
  const sessionRunCap = params.sessionRunCap ?? resolveSessionRunCap();
  const caller: ILockWaiter = {
    waiterId: holderId,
    cwd: normalizedCwd,
    sessionKey: sessionKey,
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
      sessionRunCap: sessionRunCap,
      endedLeaseKey: await findEndedSessionLease({ callerSessionKey: sessionKey, isLeaseLive: isLeaseLive }),
      readFreeMemory: readFreeMemory,
    });
    if (outcome.acquired) {
      const acquiredAt = Date.now();
      return createLockHandle({
        holder: {
          holderId: holderId,
          cwd: normalizedCwd,
          sessionKey: sessionKey,
          pid: pid,
          acquiredAt: acquiredAt,
          holdDeadlineAt: acquiredAt + holdLimitMs,
          isExclusive: params.isExclusive,
        },
        sessionKey: sessionKey,
        priority: params.priority,
      });
    }

    const now = Date.now();
    if (now - lastWaitLogAt >= WAIT_LOG_INTERVAL_MS) {
      const waitedSec = Math.round((now - startWaitAt) / 1000);
      getLogger().info("Waiting for the local-execution lock", {
        ourSession: sessionKey,
        isExclusive: params.isExclusive,
        heldBySession: outcome.blockingState?.sessionHold?.sessionKey,
        runningCwds: outcome.blockingState?.holders?.map((holder) => holder.cwd),
        position: outcome.position,
        lineLength: outcome.blockingState?.waiters?.length,
        waitedSec: waitedSec,
      });
      lastWaitLogAt = now;
    }

    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
  }
}

/** Read the current lock state without modifying it. Returns null if nothing holds or waits. */
export async function readLocalExecutionLockState(): Promise<ILockState | null> {
  return readState();
}
