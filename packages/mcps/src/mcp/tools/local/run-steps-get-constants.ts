import { RUN_WAIT_TOOL_NAME } from "./tool-name-constants.js";

/** Closing line of an in-progress steps answer: how to ask again and how to wait for the end. */
export const RUN_PROGRESS_NEXT_STEP_LINE = `Ask again once per question, never in a loop; to wait for the run to end, call ${RUN_WAIT_TOOL_NAME}.`;

/** Description of the local tool that reads a local run's steps. */
export const RUN_STEPS_GET_TOOL_DESCRIPTION = [
  "Read a local run's steps: mid-run or after it ends. Takes a run id or a unique prefix; omit it for the run in progress, or the most recent run when none is.",
  "A run still going answers with its latest step (number, action, status or failure reason), steps done (out of the total for a replay), the run status (running, waiting for the person, finishing, or ended without a result), and the latest step's clean screenshot as a local image file to open. Without step text from the backend it falls back to Studio's newest frame and says why.",
  "Several runs in progress and no id: one line per run (id, test case, latest step), no screenshots; ask again with the id you want.",
  "A run that has ended answers with its ordered steps beside their frames, its status and closing verdict — reach for this after a failed local run instead of parsing action-script.json by hand.",
  `Call it once per question, never in a loop; to wait for a run to end, call ${RUN_WAIT_TOOL_NAME}. Read-only.`,
].join(" ");
