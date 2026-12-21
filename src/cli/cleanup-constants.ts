/** Days a Studio run folder is kept after its run starts and last writes, unless `--keep-run-days` says otherwise. */
export const DEFAULT_RUN_DATA_RETENTION_DAYS = 7;

/** Smallest retention window cleanup accepts, so a run still writing is never inside the removal cutoff. */
export const MINIMUM_RUN_DATA_RETENTION_DAYS = 1;

/** Flag that sets the run-data retention window, as users type it. */
export const KEEP_RUN_DAYS_FLAG = "--keep-run-days";

/** Path segments, under an install directory, of the folder Studio writes one run folder per Studio session into. */
export const STUDIO_RUN_DATA_PATH_SEGMENTS = ["user_data", "runtime"];

/**
 * Name Studio gives a run folder: the session's start as an ISO-8601 UTC timestamp with ":" replaced by "-".
 * Captures the date, hours, minutes and seconds with milliseconds, so the start time can be rebuilt.
 */
export const STUDIO_RUN_FOLDER_NAME_PATTERN = /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2}\.\d{3})Z$/;

/** Milliseconds in one day. */
export const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

/** Previous installs each release lane keeps besides the active install, by default and with `--all`. */
export const PREVIOUS_INSTALLS_KEPT_PER_LANE = {
  byDefault: 1,
  withAll: 0,
};
