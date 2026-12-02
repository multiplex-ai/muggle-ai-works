/** Types for the local service-stack ledger at {@link ./service-stack.ts}. */

import type { IPortListener } from "./port-listener-types.js";
import type { IQueuePlace } from "../queue-priority/queue-priority-types.js";

/** One port a checkout's E2E run needs served, and the code that must serve it. */
export interface IStackNeed {
  port: number;
  /** Absolute directory the service must run from. */
  runDir: string;
  /** Commit the service must serve. */
  headSha: string;
}

/** A need as a caller states it; the commit defaults to what the directory has checked out. */
export interface IStackNeedRequest {
  port: number;
  runDir: string;
  headSha?: string;
}

/** A local E2E run in flight under a lease. */
export interface IStackActiveRun {
  /** Id the run registered under, and ends by. */
  runId: string;
  /** MCP server executing it; the run is over if it exits. */
  holderPid: number;
  startedAt: number;
}

/** A checkout's standing claim on the ports it needs, shared with every checkout that needs the same code there. */
export interface IStackLease {
  /** Checkout root of the claiming session. */
  cwd: string;
  /** Free-text name a session gives itself, shown to peers. */
  label?: string;
  needs: IStackNeed[];
  grantedAt: number;
  /** Last grant, run start or run end (ms since epoch). */
  lastSeenAt: number;
  /** When its last run ended, or a backend execution was last seen on its ports (ms since epoch); unset until either. */
  lastRunEndedAt?: number;
  /** Runs in flight; while one is, the lease never ends for idleness. */
  activeRuns?: IStackActiveRun[];
  /**
   * Long-lived processes acting under the lease: the MCP server of each
   * session that ran tests with it, recorded as runs start. When every one
   * has exited, the session is gone and the lease ends without waiting out
   * its idle window. Empty until the first run.
   */
  holderPids?: number[];
}

/**
 * A checkout waiting for ports another lease holds. One per checkout. Its
 * pull request and first ask fix its place in line.
 */
export interface IStackTicket extends IQueuePlace {
  cwd: string;
  label?: string;
  needs: IStackNeed[];
  lastSeenAt: number;
}

/** Why the ledger ended a lease its holder never released. */
export enum StackLeaseEndReason {
  /** It never ran, and its ports did not serve the claimed code within the serve window. */
  NeverServed = "NEVER_SERVED",
  /** Its ports served the claimed code, but no run started within the first-run window. */
  NoRunAfterServed = "NO_RUN_AFTER_SERVED",
  /** A peer waited for its ports and it started no service within the contested start window. */
  NothingStarted = "NOTHING_STARTED",
  /** No run started within the idle window after the last one ended. */
  Idle = "IDLE",
  /** Every MCP server that ran under it has exited. */
  HolderExited = "HOLDER_EXITED",
}

/** A lease the ledger ended, remembered so its checkout's next run is refused rather than sent at stopped services. */
export interface IStackEndedLease {
  cwd: string;
  label?: string;
  endedAt: number;
  reason: StackLeaseEndReason;
}

/** Contents of one committed ledger generation. */
export interface IStackRecord {
  leases: IStackLease[];
  /** Waiting checkouts, first in line first. */
  queue: IStackTicket[];
  /** When each port last stopped being needed by any lease (ms since epoch), keyed by port. */
  portFreedAt: Record<string, number>;
  /** Leases the ledger ended recently; absent from records older writers committed. */
  endedLeases?: IStackEndedLease[];
}

/**
 * When a need's port started serving the claimed code.
 *
 * @returns Ms since epoch, or null when no tracked service serves that code there.
 */
export type StackServedSince = (need: IStackNeed) => number | null;

/**
 * Whether a port is executing backend runs right now.
 *
 * @returns True when the service on the port reports an execution in flight.
 */
export type StackPortBusy = (port: number) => boolean;

/**
 * Reads how many backend executions the service on a loopback port has in flight.
 *
 * @returns The count; 0 when nothing answers or the service is not an execution node.
 */
export type BackendExecutionReader = (port: number) => Promise<number>;

/** One service entry as a prepare tracking file (`~/.muggle-ai/prepare/running/<source-key>.json`) stores it. */
export interface ITrackingFileService {
  name?: string;
  dir?: string;
  command?: string;
  port?: number;
  pid?: number;
  /** Launcher process prepare spawned the service through; present only when prepare started it. */
  launcherPid?: number;
  headSha?: string;
  /** Set when the user, not prepare, started the service. */
  external?: boolean;
  startedAt?: string;
  /** Log prepare redirected the service's output to; present only when prepare started it. */
  log?: string;
}

/** A prepare tracking file's contents. */
export interface ITrackingFile {
  source?: string;
  services?: ITrackingFileService[];
}

/** A service prepare started and recorded, with its process still alive. */
export interface ITrackedService {
  name: string;
  /** Directory it runs from. */
  dir: string;
  port: number;
  pid: number;
  /** Commit its checkout had out when it started. */
  headSha: string | null;
  /** Checkout root whose tracking file records it. */
  source: string;
  /** Started by the user, not prepare; never stopped. A service prepare launched is never external, whatever its entry says. */
  isExternal: boolean;
  /** When prepare started it (ms since epoch); the tracking file's last write when it records none. */
  startedAt: number;
}

/** A service stopped because the lease it served ended. */
export interface IStoppedService {
  port: number;
  /** Root of the process tree stopped. */
  pid: number;
  /** Prepare's name for it; null when prepare never tracked it. */
  name: string | null;
  commandLine: string;
}

/** Stops a process and every process it started; injected by tests. */
export type ProcessTreeStopper = (pid: number) => Promise<void>;

/** Result of applying one release to the ledger, before anything is written. */
export interface IStackReleaseDecision {
  /** Record to commit, or null when nothing changes. */
  next: IStackRecord | null;
  /** True when the caller held a lease or a place in line. */
  isReleased: boolean;
}

/** Answer to one release. */
export interface IStackReleaseReport {
  isReleased: boolean;
  /** Services stopped because no lease needs their code any more. */
  stoppedServices: IStoppedService[];
}

/** Result of applying one claim to the ledger, before anything is written. */
export interface IStackClaimDecision {
  isGranted: boolean;
  next: IStackRecord;
  blockers: IStackBlocker[];
  sharedWith: string[];
  position: number | null;
  queueLength: number;
  retryAfterMs: number | null;
}

/** Whether a claim may proceed. */
export enum StackClaimVerdict {
  /** Every needed port is the caller's to keep, start or restart. */
  Granted = "GRANTED",
  /** A needed port is leased to different code, or owed to a checkout ahead in line. */
  Busy = "BUSY",
}

/** What a granted claim does with one port. */
export enum StackPortAction {
  /** A tracked service already serves the needed directory and commit. */
  Keep = "keep",
  /** No tracked service serves the port; start it. */
  Start = "start",
  /** A tracked service serves other code that no lease needs; replace it. */
  Restart = "restart",
}

/** A granted claim's instruction for one port. */
export interface IStackPortPlan extends IStackNeed {
  action: StackPortAction;
  /** The tracked service on the port now, when there is one. */
  current: ITrackedService | null;
}

/** Why a claim cannot have a port yet. */
export interface IStackBlocker {
  port: number;
  /** Checkout that holds, or is ahead in line for, different code on the port. */
  blockingCwd: string;
  blockingLabel?: string;
  /** True when the blocker is waiting ahead in line rather than holding a lease. */
  isQueuedAhead: boolean;
  /** Code the blocker needs on the port. */
  needsRunDir: string;
  needsHeadSha: string;
  /** How long the blocker has held its lease; null for a checkout ahead in line. */
  heldForMs: number | null;
}

/** Answer to one claim. */
export interface IStackClaimReport {
  verdict: StackClaimVerdict;
  cwd: string;
  /** Ledger generation the answer was decided against. */
  generation: number;
  /** Per-port instructions; empty unless granted. */
  plan: IStackPortPlan[];
  blockers: IStackBlocker[];
  /** Other checkouts holding a lease on one of the same ports, needing the same code. */
  sharedWith: string[];
  /** The caller's place in line when busy, 1 = next. */
  position: number | null;
  queueLength: number;
  /** Suggested wait before asking again, when busy. */
  retryAfterMs: number | null;
  /** Services stopped because the leases they served ended while this claim was decided. */
  stoppedServices: IStoppedService[];
}

/** Whether a run may trust the stack it is about to hit. */
export enum StackCheckVerdict {
  /** The caller's lease holds and every needed port serves its code. */
  Valid = "VALID",
  /** The caller holds no lease; nothing to check against. */
  NoLease = "NO_LEASE",
  /** The caller's lease holds, but a needed port now serves other code. */
  Stale = "STALE",
  /** The target port is leased to a different checkout's code, and the caller holds no claim on it. */
  PeerLease = "PEER_LEASE",
  /** The ledger ended the caller's lease for going unused, and stopped its services; claim again. */
  Ended = "ENDED",
}

/** Why a needed port does not serve what the lease needs. */
export enum StackMismatchKind {
  /** A tracked service listens there, started from other code. */
  OtherCode = "OTHER_CODE",
  /** A process prepare does not track listens there, so its code is unknown. */
  UntrackedListener = "UNTRACKED_LISTENER",
  /** Nothing listens there. */
  NothingListening = "NOTHING_LISTENING",
}

/** A needed port serving something other than what the lease needs. */
export interface IStackMismatch {
  need: IStackNeed;
  kind: StackMismatchKind;
  /** The tracked service recorded on the port; null when nothing tracked is alive there. */
  actual: ITrackedService | null;
  /** The process actually listening, when the port could be read and something listens. */
  listener: IPortListener | null;
}

/** Answer to one check. */
export interface IStackCheckReport {
  verdict: StackCheckVerdict;
  cwd: string;
  reason: string;
  generation: number;
  mismatches: IStackMismatch[];
  /** The lease that owns the target port, for `PEER_LEASE`. */
  peerLease: IStackLease | null;
  /** What the caller's lease serves, every port verified, for `VALID`; empty otherwise. */
  servedNeeds: IStackNeed[];
}

/** The whole ledger, as reported to a status reader. */
export interface IStackStatusReport {
  generation: number;
  leases: IStackLease[];
  queue: IStackTicket[];
  services: ITrackedService[];
}
