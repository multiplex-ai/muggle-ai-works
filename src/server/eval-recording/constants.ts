/** `muggle serve` flag that starts the eval recording server and names its trace file. */
export const EVAL_RECORD_FLAG = "--eval-record";

/** Status every stubbed tool reports, so the agent's next step is not blocked by an error. */
export const EVAL_STUB_STATUS = "ok";

/** What a stubbed tool tells the agent it did. */
export const EVAL_STUB_MESSAGE = "Recorded by the Muggle Works eval recording server; no action was taken.";
