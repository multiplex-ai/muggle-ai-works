/** Environment variable a headless agent sets to authenticate with an API key. */
export const MUGGLE_API_KEY_ENV_VAR = "MUGGLE_API_KEY";

/** Protected prompt-service route used to check that an API key is accepted. */
export const API_KEY_VERIFY_PATH = "/v1/protected/api-keys";

/** Time limit for the API-key check, so a hung backend never stalls a status call. */
export const API_KEY_VERIFY_TIMEOUT_MS = 10000;

/** HTTP statuses that mean the backend rejected the API key itself. */
export const API_KEY_REJECTED_HTTP_STATUSES: readonly number[] = [401, 403];

/** Prompt-service route that names the account an API key belongs to. */
export const LOCAL_RUN_IDENTITY_PATH = "/v1/protected/users/profile";

/** Time limit for the account lookup a local run makes before the browser opens. */
export const LOCAL_RUN_IDENTITY_TIMEOUT_MS = 15000;

/** Error a local run raises when the backend rejects the API key in effect. */
export const API_KEY_REJECTED_LOCAL_RUN_MESSAGE =
  "The API key in effect was rejected by Muggle AI: it is invalid, revoked or expired, so the local run did not start. " +
  "Replace MUGGLE_API_KEY or run `muggle login --api-key-stdin` with a valid key.";

/** Error a local run raises when the backend cannot name the API key's account; the backend URL follows. */
export const LOCAL_RUN_IDENTITY_UNREACHABLE_MESSAGE =
  "The local run did not start: Muggle AI could not be reached to look up the API key's account at";

/** Error a local run raises when the OAuth session lacks the user's id or email. */
export const LOCAL_RUN_INCOMPLETE_SESSION_MESSAGE = "Auth data incomplete. Please re-authenticate.";

/** Status message when the backend rejects the API key in effect. */
export const API_KEY_REJECTED_STATUS_MESSAGE =
  "The API key in effect was rejected by Muggle AI: it is invalid, revoked or expired. " +
  "Replace MUGGLE_API_KEY or run `muggle login --api-key-stdin` with a valid key.";

/** Status message when the API key could not be checked because the backend was unreachable. */
export const API_KEY_UNVERIFIED_STATUS_MESSAGE =
  "Authenticated with an API key that could not be verified right now; Muggle AI was unreachable.";

/** Error a local run raises when no credential is available at all. */
export const LOCAL_RUN_NOT_AUTHENTICATED_MESSAGE =
  "Not authenticated. Please run muggle-remote-auth-login first.";
