/** Tunables for giving each local run its own Studio browser session folder, at {@link ./studio-run-session.ts}. */

/** File in a packaged Studio's resources listing the capabilities that Studio honors. */
export const STUDIO_CAPABILITIES_FILE_NAME = "studio-capabilities.json";

/** Environment variable a Studio with {@link StudioCapabilityEnum.RunSessionDir} reads as its browser storage folder. */
export const STUDIO_RUN_SESSION_DIR_ENV_VAR = "MUGGLE_STUDIO_RUN_SESSION_DIR";

/** Folder under the data directory holding one browser session folder per running local run. */
export const RUN_SESSIONS_DIR_NAME = "run-sessions";

/**
 * Age past which a run's session folder is taken as left behind by a server that exited mid-run (ms).
 * Far longer than any run, its timeout and grace together.
 */
export const RUN_SESSION_DIR_ABANDON_MS = 24 * 60 * 60 * 1000;

/** How many times removing a finished run's folder is retried, while Studio's helper processes exit. */
export const RUN_SESSION_DIR_REMOVE_MAX_RETRIES = 10;

/** Pause between those retries (ms). */
export const RUN_SESSION_DIR_REMOVE_RETRY_DELAY_MS = 500;
