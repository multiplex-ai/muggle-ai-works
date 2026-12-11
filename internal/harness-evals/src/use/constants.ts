/** Repetitions of each scenario in a Use run. */
export const USE_REPS_PER_SCENARIO = 3;

/** Passing reps out of `USE_REPS_PER_SCENARIO` a scenario needs; other rep counts scale it. */
export const USE_PASSING_REPS = 2;

/** Ceiling for one headless session. */
export const USE_SESSION_TIMEOUT_MS = 300_000;

/** The scenario file below the eval package root. */
export const USE_SCENARIOS_RELATIVE_SEGMENTS: readonly string[] = ["scenarios", "use-scenarios.json"];

/** Argument of the skill lookup tool that names the skill. */
export const SKILL_GET_NAME_ARGUMENT_KEY = "name";

/** Report file the Use eval writes when `--report` is not given. */
export const DEFAULT_USE_REPORT_PATH = "harness-use-eval-report.json";

/** Printed when the Use eval entry point gets arguments it cannot use. */
export const USE_RUN_USAGE =
  "Usage: use/run.ts (--hosts <id...> | --plan <plan.json>) [--reps <n>] [--report <report.json>] [--require-harness-cli]";
