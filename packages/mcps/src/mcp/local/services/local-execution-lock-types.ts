/**
 * Types for the cross-process local-run lock at
 * {@link ./local-execution-lock.ts}. Kept separate so the logic file stays
 * logic-only.
 */

import type { IQueuePlace, StudioJobPriorityEnum } from "../../../shared/queue-priority/queue-priority-types.js";

/** A run waiting for the lock. It keeps its place only while it polls and its process lives. */
export interface ILockWaiter extends IQueuePlace {
  /** Names this one wait; absent from a waiter an older server recorded, which is then known by cwd and pid. */
  waiterId?: string;
  /** Normalized cwd of the waiting checkout. */
  cwd: string;
  /** The work session the run belongs to: the checkout root its stack lease is keyed on. Absent from an older server's waiter, which is its own session. */
  sessionKey?: string;
  /** MCP server process waiting. */
  pid: number;
  /** Its last attempt (ms since epoch). */
  lastPolledAt: number;
  /** Whether the run needs the machine to itself; absent, as an older server records it, reads as true. */
  isExclusive?: boolean;
}

/** A run executing under the lock. */
export interface ILockHolder {
  /** Names this one hold, so runs of one process and checkout release only their own. */
  holderId: string;
  /** Normalized cwd of the run's checkout. */
  cwd: string;
  /** The work session the run belongs to. Absent from an older server's holder, which is its own session. */
  sessionKey?: string;
  /** Its Studio waits for a login another run holds: it keeps its session holding, but frees its share of the machine. */
  isAwaitingLogin?: boolean;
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
 * The work session the lock belongs to while none of its runs executes: between runs, until its idle window
 * passes. The hold keeps out only runs of a lower class; a waiting run of its own class or higher is let in.
 */
export interface ILockSessionHold {
  /** The holding session's key. */
  sessionKey: string;
  /** When the hold lapses (ms since epoch) unless another of the session's runs starts first. */
  heldUntil: number;
  /** The highest class among the session's runs; absent, as an older server writes it, reads as Internal. */
  priority?: StudioJobPriorityEnum;
}

/**
 * On-disk shape of the lock state. Persisted as JSON at
 * `<dataDir>/local-execution.lock`.
 */
export interface ILockState {
  /** The runs executing. Absent from state an older server committed, whose holders read as exclusive. */
  holders?: ILockHolder[];
  /** The session holding the lock; absent while no session holds it. */
  sessionHold?: ILockSessionHold;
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

/** Where a lock handle's run counts. */
export enum LockHoldStateEnum {
  /** Counted among the holders. */
  Holding = "holding",
  /** Its Studio waits for its login session; it keeps its work session holding, but a sibling run may start in its place. */
  YieldedForSessionWait = "yieldedForSessionWait",
  Released = "released",
}

/**
 * Handle returned to a successful acquirer. Calling `release` exactly once
 * ends the run's hold and deletes the lock file when nothing else is recorded.
 */
export interface ILocalExecutionLockHandle {
  /** End the run's hold; its work session keeps the lock through its idle window. Safe to call once per acquire. */
  release: () => Promise<void>;
  /** Stop counting the run against the machine while its Studio waits for its login session; its work session keeps the lock meanwhile. */
  yieldForSessionWait: () => Promise<void>;
  /** Count the run again once its Studio holds its login session; it is already under way, so it counts even past the memory ceiling. */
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

/** Reads whether a stack lease keyed on a checkout root is still live. */
export type StackLeaseLivenessReader = (sessionKey: string) => Promise<boolean>;

/** Resolves the work session a run's checkout belongs to: the checkout root its stack lease is keyed on. */
export type WorkSessionKeyResolver = (cwd: string) => Promise<string>;

/** Reads the machine's free memory in bytes. */
export type FreeMemoryReader = () => number;
