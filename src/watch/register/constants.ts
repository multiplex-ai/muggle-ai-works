import { SessionHealth } from "./types.js";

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

/** How long a session with work left and nothing running sits before it counts as slacking. */
export const SLACKING_AFTER_MS = 10 * 60_000;

/** The order the list shows health states in: what needs action first. */
export const HEALTH_DISPLAY_ORDER: readonly SessionHealth[] = [
  SessionHealth.AtLimit,
  SessionHealth.Slacking,
  SessionHealth.NeedsYou,
  SessionHealth.Working,
  SessionHealth.Watching,
  SessionHealth.Unknown,
  SessionHealth.Finished,
];

/** Characters of a session's name the list shows. */
export const LIST_NAME_COLUMN_WIDTH = 32;

/** How long after its last turn a finished session still in memory is offered for parking. */
export const PARK_AFTER_IDLE_MS = 24 * 60 * 60_000;

/** What the list prints for a fact the session's harness does not record. */
export const UNKNOWN_FACT = "unknown";

/** The status line command's JSON string in Claude's settings, replaced in place so the file keeps the user's own formatting. */
export const STATUS_LINE_COMMAND_LITERAL = /("statusLine"\s*:\s*\{[^{}]*?"command"\s*:\s*)("(?:[^"\\]|\\.)*")/;
