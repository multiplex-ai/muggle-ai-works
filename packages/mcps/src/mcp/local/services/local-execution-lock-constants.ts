/**
 * Tunables for the cross-process local-run lock at
 * {@link ./local-execution-lock.ts}. Kept separate so the logic file stays
 * logic-only.
 */

import { IDLE_RELEASE_MS } from "../../../shared/service-stack/service-stack-constants.js";
import { STOP_REQUEST_GRACE_MS } from "./execution-stop-constants.js";

/** Filename of the lock state file, written under {@link getDataDir()}. */
export const LOCK_FILE_NAME = "local-execution.lock";

/** Suffix appended to the lock file path for the read-modify-write sidecar. */
export const MODIFY_LOCK_SUFFIX = ".modify";

/** How often a blocked caller re-attempts acquire while waiting. */
export const POLL_INTERVAL_MS = 2000;

/** Minimum gap between "waiting for lock" log lines from the same blocked caller. */
export const WAIT_LOG_INTERVAL_MS = 10_000;

/** Backoff between retries when the modify-lock sidecar is held by another acquirer. */
export const MODIFY_LOCK_RETRY_MS = 50;

/** Modify-lock age past which we assume the previous acquirer crashed and reclaim it. */
export const MODIFY_LOCK_STALE_MS = 5_000;

/** A waiter that has not polled for this long has stopped waiting; its place in line is dropped. */
export const WAITER_ABANDON_MS = 5 * POLL_INTERVAL_MS;

/**
 * How long past its own run timeout a holder may keep the lock before it is
 * taken as stuck and the lock passes on: the stop request's grace, then the
 * teardown and result handling after it.
 */
export const HOLD_OVERRUN_GRACE_MS = STOP_REQUEST_GRACE_MS + 3 * 60_000;

/**
 * Environment variable capping how many runs the holding work session executes at once; a positive
 * integer, 1 for one run at a time. Unset, free memory alone decides.
 */
export const LOCAL_RUN_CONCURRENCY_ENV_VAR = "MUGGLE_LOCAL_RUN_CONCURRENCY";

/** Free memory one more concurrent run needs: a Studio browser with its own profile, plus headroom. */
export const RUN_MEMORY_RESERVE_BYTES = 1.5 * 1024 * 1024 * 1024;

/** A run started this recently has not yet taken the memory it will use, so it still counts against free memory. */
export const RUN_MEMORY_RAMP_MS = 60_000;

/** How long a work session keeps the lock after its last run ends, so its next run starts without losing it. */
export const SESSION_IDLE_HOLD_MS = IDLE_RELEASE_MS;

/**
 * `holderCwd` written while only this server's runs hold. An older server reads only that field and the
 * pid list, and joins a holder whose cwd matches its own; no checkout matches the empty string, so it
 * waits until every run has ended.
 */
export const POOLED_LEGACY_HOLDER_CWD = "";

/** Prefix of the id a holder an older server recorded is known by here; it is never written back as a pooled holder. */
export const LEGACY_HOLDER_ID_PREFIX = "legacy-holder-";

/** Prefix of the id a run an older server resumed after its session wait is known by here. */
export const LEGACY_RESUMED_HOLDER_ID_PREFIX = "legacy-resumed-";
