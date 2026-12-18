import { BUG_REPORT_CREATE_TOOL_NAME } from "../../packages/mcps/src/shared/recovery-tool-name-constants.js";

/** File in the Muggle data directory holding the details of the last failed Studio download. */
export const SETUP_FAILURE_LOG_FILE_NAME = "setup-failure.log";

/** What to do after a failed Studio download, before the log path. */
export const SETUP_FAILURE_NEXT_STEP =
  `Next: run \`muggle setup\` again. If it fails again, report it with /muggle:muggle-bug-report (or \`${BUG_REPORT_CREATE_TOOL_NAME}\`) and attach`;
