/** How long a session may run when `--timeout-ms` names no limit. */
export const DEFAULT_SESSION_TIMEOUT_MS = 10 * 60_000;

/** How often a live session's output is read against its stop rule. */
export const SESSION_POLL_INTERVAL_MS = 250;

/** Characters of the harness's stderr the session-end line keeps. */
export const STDERR_TAIL_CHARS = 4000;

/** `harness-run`'s exit code for a command line it cannot run. */
export const USAGE_ERROR_EXIT_CODE = 2;

/** Prefix of the scratch directory holding one session's tool-call trace. */
export const TOOL_CALL_TRACE_DIRECTORY_PREFIX = "harness-run-";

/** The tool-call trace file inside that directory. */
export const TOOL_CALL_TRACE_FILE_NAME = "tool-calls.ndjson";

/** `harness-run`'s command line. */
export const HEADLESS_RUN_USAGE = "Usage: harness-run --host <id> --prompt <text> --cwd <dir> [--model <name>] [--max-turns <n>] "
  + "[--timeout-ms <ms>] [--max-tool-calls <n>] [--stop-at-skill-open]";

/** The `harness-run` flags that take a value. */
export const HEADLESS_RUN_VALUE_FLAGS: readonly string[] = [
  "--host",
  "--prompt",
  "--cwd",
  "--model",
  "--max-turns",
  "--timeout-ms",
  "--max-tool-calls",
];
