import { BUG_REPORT_CREATE_TOOL_NAME } from "../../../shared/recovery-tool-name-constants.js";

/** Exit code Studio ends a run with when it finished but did not pass: the verdict, not a crash. */
export const STUDIO_VERDICT_EXIT_CODE = 26;

/** Read when Studio exited cleanly before writing the script a generation records. */
export const STUDIO_EARLY_CLEAN_EXIT_MESSAGE =
  "Studio exited (code 0) before writing a generated script — was the window closed?";

/** Read when Studio finished the run without passing it. */
export const STUDIO_VERDICT_EXIT_MESSAGE =
  "Studio finished the run without passing it: the Studio Verdict line says why.";

/** Next step when Studio stopped in a way no verdict explains. */
export const RUNNER_FAILURE_NEXT_STEP =
  `Run again. If it stops the same way, report it with \`${BUG_REPORT_CREATE_TOOL_NAME}\` and attach the logs above.`;
