import type { ILockState } from "../../../packages/mcps/src/mcp/local/services/local-execution-lock-types.js";
import type { IStackRecord } from "../../../packages/mcps/src/shared/service-stack/service-stack-types.js";

/** What the local E2E slot is doing. */
export enum LocalE2eActivity {
  /** A run is in flight under the slot. */
  Running = "running",
  /** A session holds the slot, or its ports, with nothing running. */
  Idle = "idle",
  /** Nobody holds it. */
  Free = "free",
}

/** A session at the slot: its holder or one waiting for it. */
export interface LocalE2eParticipant {
  /** The checkout the slot or its ports are keyed on. */
  checkoutDir?: string;
  /** The label a session gave its claim. */
  label?: string;
  pids: number[];
  sessionId?: string;
  sessionName?: string;
}

/** The session holding the slot. */
export interface LocalE2eHolder extends LocalE2eParticipant {
  /** When it took the slot. */
  since: string;
  /** When it last ran or was granted, whichever is later: its quiet time counts from here. */
  quietSince: string;
  runCount: number;
}

/**
 * The slot as one tick saw it.
 *
 * Output shape: `{ observedAt: "…", activity: "idle", holder: { sessionName: "csv export", since: "…", runCount: 0 }, waiters: [...], queueLength: 2, isOccupiedIdle: true }`
 */
export interface LocalE2eSnapshot {
  observedAt: string;
  activity: LocalE2eActivity;
  holder?: LocalE2eHolder;
  /** Runs waiting for the run lock. */
  waiters: LocalE2eParticipant[];
  /** Checkouts waiting for ports another lease holds. */
  queue: LocalE2eParticipant[];
  queueLength: number;
  /** Whether the holder has run nothing past the product's own idle window. */
  isOccupiedIdle: boolean;
  /** The window that applies to this holder: after a run, or for a lease that never ran. */
  idleWindowMs?: number;
}

/** What the monitor carries from one tick to the next. */
export interface LocalE2eLedgerState {
  holderKey?: string;
  waiterCount: number;
  queueLength: number;
}

/** The raw records the monitor reads: the run lock and the newest stack ledger generation. */
export interface LocalE2eSources {
  lockState: ILockState | null;
  stackRecord: IStackRecord | null;
}

/** Names the session behind a holder or waiter; undefined fields when none is found. */
export type ParticipantSessionResolver = (participant: LocalE2eParticipant) => { sessionId?: string; sessionName?: string };
