import { SecretEntryDestination, SecretEntryPrivacyCue } from "./secret-entry-types.js";

/** Seconds the form waits for the user when the caller names no timeout. */
export const SECRET_ENTRY_DEFAULT_TIMEOUT_SECONDS = 300;

/** Longest timeout a caller may ask for. */
export const SECRET_ENTRY_MAX_TIMEOUT_SECONDS = 900;

/** Random bytes in the per-request token. */
export const SECRET_ENTRY_TOKEN_BYTE_LENGTH = 32;

/** Request header the page sends the token in. */
export const SECRET_ENTRY_TOKEN_HEADER = "x-muggle-entry-token";

/** The only address the server binds. */
export const SECRET_ENTRY_BIND_HOST = "127.0.0.1";

/** Route accepting the form's values. */
export const SECRET_ENTRY_SUBMIT_PATH = "/submit";

/** Route a saved entry's pick button posts to. */
export const SECRET_ENTRY_PICK_PATH = "/pick";

/** Route the page's cancel button posts to. */
export const SECRET_ENTRY_CANCEL_PATH = "/cancel";

/** Largest request body the server reads. */
export const SECRET_ENTRY_MAX_BODY_BYTES = 64 * 1024;

/** Random bytes in each response's CSP nonce. */
export const SECRET_ENTRY_CSP_NONCE_BYTE_LENGTH = 16;

/** A project secret name the form may write. Safe entry names follow the stricter `SECRET_SAFE_ENTRY_NAME_PATTERN`. */
export const SECRET_ENTRY_PROJECT_SECRET_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

/** Heading and page title of the entry form; a secret here is any value the user holds, such as an API key, a token or a password. */
export const SECRET_ENTRY_PAGE_HEADING = "Enter secrets";

/** The page's submit button when the caller names none. */
export const SECRET_ENTRY_DEFAULT_SUBMIT_LABEL = "Save";

/** What the page says once every field is stored, when the caller names nothing else. */
export const SECRET_ENTRY_DEFAULT_COMPLETED_MESSAGE = "Saved. You can close this tab.";

/** The privacy cue of a tool or CLI entry, by where its values go. */
export const SECRET_ENTRY_PRIVACY_CUE_BY_DESTINATION: Record<SecretEntryDestination, SecretEntryPrivacyCue> = {
  [SecretEntryDestination.Project]: SecretEntryPrivacyCue.ProjectCloud,
  [SecretEntryDestination.Safe]: SecretEntryPrivacyCue.LocalSafe,
};

/** Label the page shows in place of a project name for the safe destination. */
export const SECRET_ENTRY_SAFE_TARGET_LABEL = "Local safe on this computer";

/** Error a field gets when the entry closed before it was stored. */
export const SECRET_ENTRY_NOT_STORED_ERROR = "Not stored before the entry closed.";

/** Error a typed field gets when submitted empty. */
export const SECRET_ENTRY_EMPTY_VALUE_ERROR = "Enter a value.";

/** Error a field gets when its storer threw. */
export const SECRET_ENTRY_STORE_FAILED_ERROR = "Could not be saved.";

/** Headers on every page response. */
export const SECRET_ENTRY_RESPONSE_HEADERS = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
};
