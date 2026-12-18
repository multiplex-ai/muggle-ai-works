/** Remote tool that starts the browser sign-in flow. */
export const AUTH_LOGIN_TOOL_NAME = "muggle-remote-auth-login";

/** Remote tool that finishes a sign-in the browser flow started. */
export const AUTH_POLL_TOOL_NAME = "muggle-remote-auth-poll";

/** Remote tool that opens a checkout for a token package. */
export const WALLET_TOPUP_TOOL_NAME = "muggle-remote-wallet-topup";

/** Remote tool that lists the token packages a top-up can buy. */
export const WALLET_PACKAGE_LIST_TOOL_NAME = "muggle-remote-wallet-package-list";

/** Remote tool that files a bug report with Muggle AI support. */
export const BUG_REPORT_CREATE_TOOL_NAME = "muggle-remote-bug-report-create";

/** Next step on a rejected, expired or abandoned sign-in. */
export const SIGN_IN_AGAIN_NEXT_STEP = `Sign in again with \`${AUTH_LOGIN_TOOL_NAME}\`.`;
