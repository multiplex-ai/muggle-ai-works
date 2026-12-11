/** Ceiling for one harness status command, which starts every configured server. */
export const LOAD_STATUS_TIMEOUT_MS = 120_000;

/** Report file the Load eval writes when `--report` is not given. */
export const DEFAULT_LOAD_REPORT_PATH = "harness-load-eval-report.json";

/** Printed when the Load eval entry point gets arguments it cannot use. */
export const LOAD_RUN_USAGE = "Usage: load/run.ts (--hosts <id...> | --plan <plan.json>) [--report <report.json>] [--require-harness-cli]";
