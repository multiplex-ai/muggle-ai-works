/**
 * Where the credential that signs Muggle API calls comes from.
 */
export enum CredentialSource {
  /** The `MUGGLE_API_KEY` environment variable. */
  ApiKeyEnv = "api-key-env",
  /** The stored `api-key.json` file. */
  ApiKeyFile = "api-key-file",
  /** The device-code OAuth session. */
  OAuthSession = "oauth-session",
  /** No credential is available. */
  None = "none",
}

/**
 * The backend's answer when an API key is checked against a protected route.
 */
export enum ApiKeyVerdict {
  /** The backend accepted the key. */
  Accepted = "accepted",
  /** The backend rejected the key as invalid, revoked or expired. */
  Rejected = "rejected",
  /** The backend could not be reached or answered with an unrelated error. */
  Unreachable = "unreachable",
}

/**
 * An API key and the source it was read from.
 */
export interface IResolvedApiKey {
  /** The API key. */
  apiKey: string;
  /** Where the key was read from. */
  source: CredentialSource.ApiKeyEnv | CredentialSource.ApiKeyFile;
}

/**
 * Authentication status across API-key and OAuth credentials.
 */
export interface IEffectiveAuthStatus {
  /** Whether Muggle API calls can be signed with the resolved credential. */
  authenticated: boolean;
  /** Where the credential in effect comes from. */
  credentialSource: CredentialSource;
  /** Whether the backend confirmed the credential on this check. */
  isVerified: boolean;
  /** Whether the backend rejected the resolved API key. */
  isApiKeyRejected: boolean;
  /** OAuth session email, when an OAuth session exists. */
  email?: string;
  /** OAuth session user id, when an OAuth session exists. */
  userId?: string;
  /** OAuth access token expiry, when an OAuth session exists. */
  expiresAt?: string;
  /** Whether the OAuth access token is expired. */
  isExpired?: boolean;
}

/**
 * The account a local run belongs to, as handed to the local browser.
 */
export interface ILocalRunIdentity {
  /** Account id recorded as the run's author and its scripts' owner. */
  userId: string;
  /** Account email. */
  email: string;
  /** OAuth access token; empty under an API key, so the browser's live-update channel connects unauthenticated. */
  accessToken: string;
  /** Where the identity came from. */
  credentialSource: CredentialSource;
}

/**
 * Outcome of signing in with an API key instead of the device-code flow.
 */
export interface IApiKeyLoginResult {
  /** The backend's verdict on the key; only an accepted key is saved. */
  verdict: ApiKeyVerdict;
  /** Path of the saved key file, when the key was accepted. */
  apiKeyFilePath?: string;
}
