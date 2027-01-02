import { IosRunVerdictEnum } from "../../e2e/contracts/ios-pool-types.js";

/** Content type of a step screenshot sent to the run screenshot store. */
export const RUN_SCREENSHOT_CONTENT_TYPE = "image/jpeg";

/** Operation of the summary step closing a published run, as a web run's closing halt step names it. */
export const PUBLISHED_RUN_SUMMARY_ACTION = "halt";

/** Leads the summary step's comment, the line the walkthrough reads the run's verdict text from. */
export const PUBLISHED_RUN_VERDICT_COMMENT_PREFIX = "Verdict: ";

/** Leads a published step's comment with how the step ended. */
export const PUBLISHED_STEP_OUTCOME_COMMENT_PREFIX = "Outcome: ";

/** The run-summary status a published iOS run carries for each pool verdict. */
export const RUN_SUMMARY_STATUS_BY_IOS_VERDICT: Readonly<Record<IosRunVerdictEnum, string>> = {
  [IosRunVerdictEnum.Passed]: "success",
  [IosRunVerdictEnum.Failed]: "bug_detected",
  [IosRunVerdictEnum.GoalUnachievable]: "goal_not_achievable",
};

/** The platform an iOS run names in the run record it shares with web runs. */
export const IOS_RUN_PLATFORM = "ios";

/** Where screenshots wait on disk between the stack that ran the run and the upload that stores them. */
export const IOS_RUN_PUBLISH_TEMP_PREFIX = "muggle-ios-run-publish-";
