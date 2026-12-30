/** Prompt-service route prefix of the Muggle Test API. */
export const MUGGLE_TEST_PREFIX = "/v1/protected/muggle-test";

/** Prompt-service route of the caller's taste profile (GET / PUT / DELETE). */
export const TASTE_PROFILE_PATH = `${MUGGLE_TEST_PREFIX}/taste-profile`;

/** Prompt-service route listing the channels of a project's connected Slack workspace (GET, `?projectId`). */
export const SLACK_CHANNELS_PATH = `${MUGGLE_TEST_PREFIX}/slack/channels`;

/** Prompt-service route saving the Slack channel a project's reports post to (POST). */
export const SLACK_CHANNEL_PATH = `${MUGGLE_TEST_PREFIX}/slack/channel`;

/**
 * Path segment, after a project's route, of the decisions posted to its Slack channel (POST; GET `/<slackDecisionId>`).
 */
export const SLACK_DECISIONS_SEGMENT = "slack/decisions";

/** Prompt-service route disconnecting Slack from a project (DELETE, `?projectId`). */
export const SLACK_CONNECTION_PATH = `${MUGGLE_TEST_PREFIX}/slack/connection`;

/** Prompt-service route of the report generation workflows (GET lists them, `?projectId`). */
export const REPORT_GENERATION_WORKFLOWS_PATH = `${MUGGLE_TEST_PREFIX}/workflow/report-generation`;

/** Prompt-service route prefix of the iOS pool relay. */
export const IOS_POOL_PREFIX = "/v1/protected/ios-pool";

/** Prompt-service route of the caller's personal low-balance alert setting (GET / PUT). */
export const PERSONAL_LOW_BALANCE_ALERT_PATH = "/v1/protected/wallet/low-balance-alert";

/** Prompt-service route prefix of the organization routes. */
export const ORGANIZATIONS_PREFIX = "/v1/protected/organizations";

/** Path segment, after the organization id, of an organization's wallet settings (GET / PATCH). */
export const ORGANIZATION_WALLET_SETTINGS_SEGMENT = "wallet/settings";

/** Path segment, after a user or organization id, of its wallet balance (GET). */
export const WALLET_BALANCE_SEGMENT = "wallet/balance";

/** Path segment, after the organization id, of an organization's token purchase checkout (POST). */
export const ORGANIZATION_WALLET_TOP_UP_SEGMENT = "wallet/topup";

/** Prompt-service route of the personal wallet's auto top-up settings (GET reads them, PUT replaces them). */
export const WALLET_AUTO_TOP_UP_PATH = "/v1/protected/wallet/auto-topup";

/** Prompt-service route prefix of per-user routes; a user's credential reaches only its own. */
export const USERS_PREFIX = "/v1/protected/users";

/** Prompt-service route of report exports (POST creates one; GET `/<exportId>` reads one). */
export const REPORT_EXPORTS_PATH = `${MUGGLE_TEST_PREFIX}/report/exports`;
