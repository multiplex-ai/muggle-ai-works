import {
  BUG_REPORT_CREATE_TOOL_NAME,
  WALLET_PACKAGE_LIST_TOOL_NAME,
  WALLET_TOPUP_TOOL_NAME,
} from "../../../shared/recovery-tool-name-constants.js";
import { FailureCauseCode, FixOwner, type IFailureCauseCatalogEntry } from "./failure-cause-types.js";

/** Field of a run's data that holds its structured failure. */
export const FAILURE_CAUSE_FIELD = "failureCause";

/** Field a run read or start adds beside the failure, carrying its guidance. */
export const FAILURE_GUIDANCE_FIELD = "failureGuidance";

const TOP_UP_ACTION = `Offer the user a top-up with \`${WALLET_TOPUP_TOOL_NAME}\` (packages from \`${WALLET_PACKAGE_LIST_TOOL_NAME}\`), then run again.`;

const REPORT_TO_MUGGLE_ACTION = `Retry once. If it fails the same way, report it with \`${BUG_REPORT_CREATE_TOOL_NAME}\` and include the run ID.`;

/** Reader-facing label of each party that can fix a failed run. */
export const FIX_OWNER_LABELS: Record<FixOwner, string> = {
  [FixOwner.You]: "You",
  [FixOwner.Site]: "Your site",
  [FixOwner.Owner]: "The project or organization owner",
  [FixOwner.Muggle]: "Muggle AI",
};

/** Guidance for a cause this build does not know: the run is treated as stopped on Muggle AI's side. */
export const UNKNOWN_FAILURE_CAUSE_ENTRY: IFailureCauseCatalogEntry = {
  summary: "The run stopped on Muggle AI's side.",
  nextAction: REPORT_TO_MUGGLE_ACTION,
};

/** What happened and the next action, for every failure cause the backend stores. */
export const FAILURE_CAUSE_CATALOG: Record<FailureCauseCode, IFailureCauseCatalogEntry> = {
  [FailureCauseCode.SiteHostUnresolvable]: {
    summary: "The site's domain does not exist, so the run could not reach it.",
    nextAction: "Correct the project URL with `muggle-remote-project-update`, then run again.",
  },
  [FailureCauseCode.SiteUnreachable]: {
    summary: "The site did not load: it was down, erroring, or too slow to answer.",
    nextAction: "Check that the site is up, then run again. If the URL is wrong, correct it with `muggle-remote-project-update`.",
  },
  [FailureCauseCode.SiteBlockedAgent]: {
    summary: "The run stopped at a screen it could not pass.",
    nextAction: "Look at the run's last screenshot, let the agent through that screen, then run again.",
  },
  [FailureCauseCode.LoginRejected]: {
    summary: "The site rejected the saved login.",
    nextAction: "Update the saved credentials with `muggle-remote-secret-update`, then run again.",
  },
  [FailureCauseCode.AccountBlocked]: {
    summary: "The site blocked or disabled the account the run signed in with.",
    nextAction: "Unblock the account on the site, or save another one with `muggle-remote-secret-update`, then run again.",
  },
  [FailureCauseCode.OutOfBalance]: {
    summary: "The wallet ran out of tokens.",
    nextAction: TOP_UP_ACTION,
  },
  [FailureCauseCode.ProjectTokenCapReached]: {
    summary: "This project used its monthly token cap.",
    nextAction: "Ask the project owner to raise the cap, or wait for next month's allowance.",
  },
  [FailureCauseCode.OrganizationBillingPaused]: {
    summary: "The organization's billing is paused, so runs cannot start.",
    nextAction: "Ask an organization owner to resume billing on the dashboard.",
  },
  [FailureCauseCode.CapacitySubscriptionRequired]: {
    summary: "The organization has no run capacity.",
    nextAction: "Ask an organization owner to add capacity on the dashboard's Capacity page.",
  },
  [FailureCauseCode.PremiumRequiresPurchasedTokens]: {
    summary: "Premium runs use purchased tokens, and the wallet has none.",
    nextAction: TOP_UP_ACTION,
  },
  [FailureCauseCode.PrerequisiteNotPassed]: {
    summary: "A prerequisite test case did not pass, so this run did not start.",
    nextAction: "Fix and rerun the prerequisite named in the facts, then run this test case.",
  },
  [FailureCauseCode.NoRecording]: {
    summary: "This test case has not been recorded yet.",
    nextAction: "Record it with `muggle-remote-workflow-start-test-script-generation`, then run it.",
  },
  [FailureCauseCode.RecordingOutOfDate]: {
    summary: "The site changed since this test case was recorded.",
    nextAction: "Record it again with `muggle-remote-workflow-start-test-script-generation`.",
  },
  [FailureCauseCode.BugFound]: {
    summary: "The run found a bug on the site.",
    nextAction: "Open the failing step, fix the bug, then run again.",
  },
  [FailureCauseCode.GoalNotReachable]: {
    summary: "The test's goal could not be reached on the site.",
    nextAction: "Open the failing step. If the goal is wrong, edit the test case with `muggle-remote-test-case-update`; otherwise fix the site.",
  },
  [FailureCauseCode.RunnerFailed]: {
    summary: "The run stopped on Muggle AI's side: the runner failed, never started, or waited too long for capacity.",
    nextAction: REPORT_TO_MUGGLE_ACTION,
  },
  [FailureCauseCode.CancelledByUser]: {
    summary: "A person cancelled this run.",
    nextAction: "Run it again if it is still needed.",
  },
  [FailureCauseCode.AutoTopUpDeclined]: {
    summary: "The card was declined for the auto top-up.",
    nextAction: "Update the payment method with `muggle-remote-wallet-pm-create-setup-session`, then run again.",
  },
  [FailureCauseCode.DeliveryChannelRejected]: {
    summary: "A report delivery channel rejected the report.",
    nextAction: "Reconnect the rejecting channel (Slack or email), then send the report again.",
  },
};
