/** How long a replacing rename keeps retrying while Windows refuses it because another process holds the target. Matches the session lock's wait, so a held file costs a hook no more than a contended lock. */
export const ATOMIC_REPLACE_RETRY_WINDOW_MS = 250;

/** Pause between retries of a refused replacing rename. */
export const ATOMIC_REPLACE_POLL_INTERVAL_MS = 10;

/** Error codes Windows returns when a rename's target is held open without delete sharing; only these are retried. */
export const HELD_FILE_ERROR_CODES: ReadonlySet<string> = new Set(["EPERM", "EACCES", "EBUSY"]);
