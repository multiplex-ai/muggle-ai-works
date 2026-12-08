/**
 * Constants for the Works-local Gmail grant: file layout under the data directory,
 * the BYO OAuth client's Google endpoints and scopes, and the needs-reconnect marker.
 */

/** Subdirectory of `getDataDir()` holding every Gmail grant file. */
export const GMAIL_DIR_NAME = "gmail";

/** Encrypted BYO OAuth client config (client id + secret). */
export const GMAIL_CLIENT_CONFIG_FILE_NAME = "client-config.json";

/** Encrypted grant store: one file keyed by Muggle Test project id. */
export const GMAIL_GRANT_STORE_FILE_NAME = "grants.json";

/** Owner-only 32-byte key file: the fallback home of the key when no OS credential store is reachable. */
export const GMAIL_LOCAL_KEY_FILE_NAME = "local-key";

/** Environment variable that turns the OS credential store off so the key stays in `GMAIL_LOCAL_KEY_FILE_NAME`. */
export const GMAIL_OS_KEYSTORE_ENV_VAR = "MUGGLE_GMAIL_OS_KEYSTORE";

/** Value of `GMAIL_OS_KEYSTORE_ENV_VAR` that disables the OS credential store. */
export const GMAIL_OS_KEYSTORE_DISABLED_VALUE = "off";

/** Owner read/write only, matching Muggle's own credential files. */
export const GMAIL_FILE_MODE = 0o600;

/** Schema version stamped on the decrypted grant store. */
export const GMAIL_GRANT_STORE_VERSION = 1;

/** AES-256-GCM, keyed by the Gmail data key. */
export const GMAIL_CIPHER_ALGORITHM = "aes-256-gcm";

/** Key file length in bytes; AES-256 needs 32. */
export const GMAIL_LOCAL_KEY_BYTES = 32;

/** GCM nonce length in bytes; 12 is the standard for AES-GCM. */
export const GMAIL_CIPHER_IV_BYTES = 12;

/** A cipher envelope is three base64 segments joined by a dot: nonce, auth tag, ciphertext. */
export const GMAIL_CIPHER_ENVELOPE_SEGMENT_COUNT = 3;

/** The restricted scope Studio's readEmail action needs. */
export const GMAIL_READONLY_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";

/** Scopes requested at consent; `openid email` yields the id token the connected inbox is read from. */
export const GMAIL_OAUTH_SCOPES: readonly string[] = [GMAIL_READONLY_SCOPE, "openid", "email"];

/** Google's OAuth 2.0 authorization endpoint. */
export const GOOGLE_OAUTH_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";

/** Google's OAuth 2.0 token endpoint. */
export const GOOGLE_OAUTH_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";

/** PKCE challenge method: SHA-256, Google's requirement for native-app flows. */
export const GMAIL_PKCE_CHALLENGE_METHOD = "S256";

/** Bytes of CSRF `state` generated per consent flow, before base64url encoding. */
export const GMAIL_STATE_BYTES = 32;

/** Google's error code when a refresh token is revoked or expired: the user must reconnect. */
export const GMAIL_INVALID_GRANT_ERROR_CODE = "invalid_grant";

/** Mint a new access token this long before the cached one expires, to absorb clock skew and call latency. */
export const GMAIL_ACCESS_TOKEN_REFRESH_SKEW_MS = 60_000;

/** How long the loopback consent listener waits for the redirect before giving up. */
export const GMAIL_CONSENT_TIMEOUT_MS = 300_000;

/** Prefix shown in place of a masked value. */
export const GMAIL_MASK_PREFIX = "…";

/** Characters of a local-part left visible when masking an email address. */
export const GMAIL_MASK_VISIBLE_CHARS = 2;

/** HTML returned to the browser once the loopback listener captures the code. */
export const GMAIL_CONSENT_SUCCESS_HTML =
  "<!doctype html><title>Muggle Gmail connected</title>" +
  "<body style=\"font-family:system-ui;padding:2rem\">" +
  "<h1>Gmail connected</h1><p>You can close this tab and return to your terminal.</p></body>";
