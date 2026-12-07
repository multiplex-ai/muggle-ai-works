/** The deterministic cases' directory inside a brain checkout. */
export const DETERMINISTIC_CASES_PATH_SEGMENTS = ["eval", "never-block-eval", "deterministic"];

/** The never-block inventory's pattern ids, from the design's table. */
export const NEVER_BLOCK_PATTERN_IDS = ["P01", "P02", "P03", "P04", "P05", "P06", "P07", "P08", "P09", "P10", "P11", "P12", "P13"];

/** `expect.wake` for a poll that must wake nobody. */
export const NO_WAKE = "none";

/** The prefixes of the loop lines that wake the owner: new work, or the PR merged or closed. */
export const WAKE_LINE_PREFIXES = ["EVENT ", "TERMINAL "];

/** The repository, PR and base every case's slot watches. */
export const CASE_REPO = "muggle-eval/never-block";
export const CASE_PR_NUMBER = 1;
export const CASE_BASE_BRANCH = "master";

/** The PR author's login, and the base tip a state line without one reports. */
export const CASE_PR_AUTHOR = "pr-author";
export const CASE_DEFAULT_BASE_TIP = "BASE1";

/** The login a state line's synthetic review, thread and conversation comments are written under. */
export const CASE_REVIEWER = "reviewer";

/** The shipped watch scripts, relative to the works checkout root. */
export const WATCH_SCRIPTS_PATH_SEGMENTS = ["plugin", "scripts"];
export const ARM_SCRIPT_NAME = "pr-watch-arm.sh";
export const LOOP_SCRIPT_NAME = "pr-watch-loop.sh";

/** Slot files the runner seeds or reads. */
export const LAST_SEEN_FILE = "last_seen.json";
export const PRS_FILE = "prs.json";
export const WATERMARK_FILE = "watch-watermark.env";
export const WATCH_DUE_FILE = "watch-due.env";
export const WATCH_LEASE_FILE = "watch.pid";
export const WATCH_FETCH_LOG_FILE = "watch-fetch.log";

/**
 * The loop's knobs for one bounded poll: the stub hands the lease away on each
 * state read, so the loop exits at the top of its next iteration; the lifetime
 * and the blind wait cap whatever a change to the loop does instead.
 */
export const SINGLE_POLL_LOOP_ENV: Record<string, string> = {
  MUGGLE_PR_WATCH_POLL_INTERVAL: "1",
  MUGGLE_PR_WATCH_MONITOR_WINDOW: "0",
  MUGGLE_PR_WATCH_MAX_LIFETIME: "30",
  MUGGLE_PR_WATCH_MAX_UNSEEDED: "1",
  MUGGLE_PR_WATCH_MAX_FETCH_FAILURES: "1",
  MUGGLE_PR_WATCH_MAX_BLIND_WAIT: "2",
  MUGGLE_PR_WATCH_SECONDARY_LIMIT_WAIT: "1",
};

/** Keeps the scripts' quality-of-service records out of the real ledger. */
export const WATCH_QOS_LEDGER_OFF_ENV: Record<string, string> = { MUGGLE_WATCH_QOS_LEDGER: "off" };

/** Longest one script run may take before the case fails as hung. */
export const SCRIPT_TIMEOUT_MS = 60_000;

/** Seconds after the stub is built at which a rate-limited case's quota resets. */
export const RATE_LIMIT_RESET_DELAY_SECONDS = 1;

/** The message GitHub's CLI prints when a spent rate limit refuses a call. */
export const RATE_LIMIT_ERROR_MESSAGE = "gh: API rate limit exceeded for user ID 1. (HTTP 403)";

/** Stub fixture file names inside the stub's directory. */
export const STUB_GRAPHQL_FILE = "graphql.json";
export const STUB_RATE_LIMIT_FILE = "rate-limit.json";
export const STUB_COMPARE_FILE = "compare.json";
export const STUB_COMMENTS_FILE = "comments.json";
export const STUB_RATE_LIMITED_FLAG_FILE = "rate-limited";
export const STUB_CURRENT_POLL_FILE = "current-poll";
