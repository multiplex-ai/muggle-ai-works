/** The register of every session, in the watch dir. */
export const SESSION_REGISTER_FILE = "register.json";

/** Claude's last status line input, as the usage tap saves it in the watch dir. */
export const CLAUDE_USAGE_FILE = "claude-usage.json";

/** The usage tap's file name, in the watch dir's `bin`. */
export const USAGE_TAP_FILE = "usage-tap.sh";

/** The shipped usage tap, relative to the package root. */
export const USAGE_TAP_RELATIVE_PATH = "scripts/muggle-watch/usage-tap.sh";

/** A status line command the tap wraps, capturing the user's own command, still quoted, when there is one. */
export const USAGE_TAP_COMMAND_PATTERN = /^bash '(?:[^']|'\\'')*\/usage-tap\.sh' '(?:[^']|'\\'')*'(?: ('[\s\S]*'))?$/;

/** The percent of a usage window at which an account counts as near its limit. */
export const NEAR_LIMIT_PERCENT = 85;

/** Two readings whose resets differ by no more than this describe the same window. */
export const USAGE_WINDOW_RESET_TOLERANCE_MS = 5 * 60_000;
