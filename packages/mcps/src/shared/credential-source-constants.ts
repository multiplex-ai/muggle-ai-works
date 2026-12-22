/** Environment variable a headless agent sets to authenticate with an API key. */
export const MUGGLE_API_KEY_ENV_VAR = "MUGGLE_API_KEY";

/** Protected prompt-service route used to check that an API key is accepted. */
export const API_KEY_VERIFY_PATH = "/v1/protected/api-keys";

/** Time limit for the API-key check, so a hung backend never stalls a status call. */
export const API_KEY_VERIFY_TIMEOUT_MS = 10000;

/** HTTP statuses that mean the backend rejected the API key itself. */
export const API_KEY_REJECTED_HTTP_STATUSES: readonly number[] = [401, 403];

/** Error a local run raises when only an API key is available. */
export const API_KEY_LOCAL_RUN_UNSUPPORTED_MESSAGE =
  "Local browser runs need a signed-in Muggle session, and only an API key is available. " +
  "Run the test in the cloud with the muggle-remote-workflow-start-* tools, " +
  "or sign in with `muggle login` (or muggle-remote-auth-login) to run it locally.";

/** Status message when the backend rejects the API key in effect. */
export const API_KEY_REJECTED_STATUS_MESSAGE =
  "The API key in effect was rejected by Muggle AI: it is invalid, revoked or expired. " +
  "Replace MUGGLE_API_KEY or run `muggle login --api-key-stdin` with a valid key.";

/** Status message when the API key could not be checked because the backend was unreachable. */
export const API_KEY_UNVERIFIED_STATUS_MESSAGE =
  "Authenticated with an API key that could not be verified right now; Muggle AI was unreachable.";

/** Note added to API-key status: local browser runs still need an OAuth session. */
export const API_KEY_LOCAL_RUN_STATUS_NOTE =
  "Cloud tools are available. Local browser runs (muggle-local-execute-*) need `muggle login`; use muggle-remote-workflow-start-* to run in the cloud.";

/** Error a local run raises when no credential is available at all. */
export const LOCAL_RUN_NOT_AUTHENTICATED_MESSAGE =
  "Not authenticated. Please run muggle-remote-auth-login first.";
