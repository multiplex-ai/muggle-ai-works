/**
 * Types for the cross-process local-run pool at
 * {@link ./local-execution-lock.ts}. Kept separate so the logic file stays
 * logic-only.
 */

import type { IQueuePlace } from "../../../shared/queue-priority/queue-priority-types.js";

/** A caller waiting for a slot. It keeps its place only while it polls and its process lives. */
export interface ILockWaiter extends IQueuePlace {
  /** Names this one wait; absent from a waiter an older server recorded, which is then known by cwd and pid. */
  waiterId?: string;
  /** Normalized cwd of the waiting checkout. */
  cwd: string;
  /** MCP server process waiting. */
  pid: number;
  /** Its last attempt (ms since epoch). */
  lastPolledAt: number;
  /** Whether the run needs the machine to itself; absent, as an older server records it, reads as true. */
  isExclusive?: boolean;
}

/** A run counted against the pool. */
export interface ILockHolder {
  /** Names this one hold, so runs of one process and checkout release only their own. */
  holderId: string;
  /** Normalized cwd of the run's checkout. */
  cwd: string;
  /** MCP server process running it. */
  pid: number;
  /** When it took its slot (ms since epoch). For diagnostics only. */
  acquiredAt: number;
  /** Past this (ms since epoch) a live run is taken as stuck and stops counting. */
  holdDeadlineAt: number;
  /**
   * Whether the run needs the machine to itself: its Studio cannot browse in a session folder of its
   * own, so another run beside it would share its cookies, storage and quota database.
   */
  isExclusive: boolean;
}

/**
 * On-disk shape of the pool state. Persisted as JSON at
 * `<dataDir>/local-execution.lock`.
 */
export interface ILockState {
  /** The runs counted against the pool. Absent from state an older server committed, whose holders read as exclusive. */
  holders?: ILockHolder[];
  /** Read by older servers: the holders' shared cwd, never matched by a checkout while pooled runs hold. */
  holderCwd: string;
  /** Read by older servers: the holders' processes. */
  holderPids: number[];
  /** Read by older servers: when the first holder took its slot (ms since epoch). */
  acquiredAt: number;
  /** Read by older servers: the latest holder deadline (ms since epoch). */
  holdDeadlineAt?: number;
  /** Callers waiting, in the order they are served. */
  waiters?: ILockWaiter[];
  /** Written by older servers only: runs counted again after a Studio session wait, read as exclusive holders. */
  resumedHolders?: ILegacyResumedHolder[];
}

/** A run an older server counted again after its Studio session wait. */
export interface ILegacyResumedHolder {
  /** Normalized cwd of the run's checkout. */
  cwd: string;
  /** MCP server process running it. */
  pid: number;
  /** Past this (ms since epoch) a live run is taken as stuck and stops counting. */
  holdDeadlineAt: number;
}

/** Where a lock handle's run counts in the pool. */
export enum LockHoldStateEnum {
  /** Counted among the holders. */
  Holding = "holding",
  /** Its Studio waits for its session; not counted, so another run may start. */
  YieldedForSessionWait = "yieldedForSessionWait",
  Released = "released",
}

/**
 * Handle returned to a successful acquirer. Calling `release` exactly once
 * frees its slot and deletes the lock file when nothing else is recorded.
 */
export interface ILocalExecutionLockHandle {
  /** Release the slot. Safe to call once per acquire. */
  release: () => Promise<void>;
  /** Stop counting the run while its Studio waits for its session, so another run may start meanwhile. */
  yieldForSessionWait: () => Promise<void>;
  /** Count the run again once its Studio holds its session; it is already under way, so it counts even past the limit. */
  reclaimAfterSessionWait: () => Promise<void>;
  /** Move the run's hold deadline later, so a run paused for the person at the computer is not taken as stuck. */
  extendHoldDeadline: (extensionMs: number) => Promise<void>;
}

/**
 * Outcome of a single non-blocking acquire attempt. Internal to the lock
 * module — callers should use {@link acquireLocalExecutionLock} which retries
 * on contention.
 */
export interface ITryAcquireOutcome {
  acquired: boolean;
  blockingState?: ILockState;
  /** The caller's place in the waiting line when not acquired, 1 = next. */
  position?: number;
}
