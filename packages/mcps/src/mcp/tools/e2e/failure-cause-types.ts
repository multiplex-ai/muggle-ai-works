/** Why a cloud run failed or was refused, as the backend stores it on the run. */
export enum FailureCauseCode {
  SiteHostUnresolvable = "site-host-unresolvable",
  SiteUnreachable = "site-unreachable",
  SiteBlockedAgent = "site-blocked-agent",
  LoginRejected = "login-rejected",
  AccountBlocked = "account-blocked",
  OutOfBalance = "out-of-balance",
  ProjectTokenCapReached = "project-token-cap-reached",
  OrganizationBillingPaused = "organization-billing-paused",
  CapacitySubscriptionRequired = "capacity-subscription-required",
  PremiumRequiresPurchasedTokens = "premium-requires-purchased-tokens",
  PrerequisiteNotPassed = "prerequisite-not-passed",
  NoRecording = "no-recording",
  RecordingOutOfDate = "recording-out-of-date",
  BugFound = "bug-found",
  GoalNotReachable = "goal-not-reachable",
  RunnerFailed = "runner-failed",
  CancelledByUser = "cancelled-by-user",
  AutoTopUpDeclined = "auto-top-up-declined",
  DeliveryChannelRejected = "delivery-channel-rejected",
}

/** Who can fix a failed run, as the backend stores it beside the cause. */
export enum FixOwner {
  You = "you",
  Site = "site",
  Owner = "owner",
  Muggle = "muggle",
}

/** The structured failure the backend stores on a run's data. */
export interface IFailureCause {
  code: string;
  fixOwner?: string;
  facts?: Record<string, unknown>;
}

/** What happened and what to do next, per failure cause. */
export interface IFailureCauseCatalogEntry {
  summary: string;
  nextAction: string;
}

/** The guidance a run read or start attaches beside a stored failure cause. */
export interface IFailureGuidance {
  code: string;
  whoFixes?: string;
  summary: string;
  nextAction: string;
  facts?: Record<string, unknown>;
}
