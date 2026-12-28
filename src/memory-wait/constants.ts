/**
 * Free physical memory, in GB, at which background work Claude Code's low-memory reaper stopped may start again. The
 * reaped-work Stop gate and `wait-for-free-memory.mjs` both read it, so the threshold the gate states is the one the
 * helper waits for.
 */
export const DEFAULT_MIN_FREE_MEMORY_GB = 2;

/** Bytes in one GB, as `os.freemem()` counts them. */
export const BYTES_PER_GB = 1024 ** 3;

/** Interval between free-memory readings while the helper waits. */
export const FREE_MEMORY_POLL_INTERVAL_MS = 15_000;

/** The helper's flag naming the minimum free memory, in GB. */
export const MIN_FREE_GB_FLAG = "--min-gb";

/** The helper's file name in the plugin's scripts directory, as the tsup bundle writes it. */
export const WAIT_FOR_FREE_MEMORY_SCRIPT_NAME = "wait-for-free-memory.mjs";

/** Exit status for a `--min-gb` value that is not a positive number. */
export const INVALID_MIN_FREE_GB_EXIT_CODE = 2;
