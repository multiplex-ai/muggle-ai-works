/**
 * How long a stopped run gets to end on its own — finish its step, publish what it recorded, quit — before the
 * Electron process is hard-killed. Covers the studio's publish retry budget plus the uploads themselves.
 */
export const STOP_REQUEST_GRACE_MS = 90_000;

/** The same for an iOS run. Longer than the 180 s Studio allows itself to delete the simulator after a stop. */
export const IOS_STOP_REQUEST_GRACE_MS = 210_000;

/**
 * Suffix of the file that asks the studio to stop: `<tempDir>/<runId>_stop_requested`. The studio watches this
 * exact name, next to the `<runId>_input.json` and `<runId>_runtime_dir.txt` it already shares with the MCP.
 */
export const STOP_REQUEST_FILE_SUFFIX = "_stop_requested";

/** Opening words of the error message stored for a run its time limit stopped: `Run stopped: it exceeded its <n>ms time limit.` */
export const RUN_TIME_LIMIT_STOP_MESSAGE_PREFIX = "Run stopped: it exceeded its ";
