/** Directory under the Muggle home that holds the local safe. */
export const SECRET_SAFE_DIR_NAME = "safe";

/** Index file listing every safe entry. */
export const SECRET_SAFE_INDEX_FILE_NAME = "index.json";

/** Index file format version. */
export const SECRET_SAFE_INDEX_VERSION = 1;

/** Owner-only file mode for the index and the wrapped key: they hold ciphertext and file locations. */
export const OWNER_ONLY_FILE_MODE = 0o600;

/** Owner-only mode for the safe directory. */
export const OWNER_ONLY_DIR_MODE = 0o700;

/** Windows only: the data key wrapped by DPAPI for the current user. */
export const SECRET_SAFE_DPAPI_KEY_FILE_NAME = "data-key.dpapi";

/** Byte length of the AES-256 data key. */
export const SECRET_SAFE_DATA_KEY_BYTE_LENGTH = 32;

/** Byte length of the AES-GCM nonce, fresh for every sealed value. */
export const SECRET_SAFE_NONCE_BYTE_LENGTH = 12;

/** Cipher that seals every value entry. */
export const SECRET_SAFE_CIPHER = "aes-256-gcm";

/** Prefix of a safe entry reference: `safe:<name>`. */
export const SECRET_SAFE_REF_PREFIX = "safe:";

/** Prefix of the runner environment variable a resolved safe ref is set in. */
export const SECRET_SAFE_ENV_PREFIX = "MUGGLE_SAFE_";

/** A safe entry name: a letter, then letters, digits and underscores. */
export const SECRET_SAFE_ENTRY_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]*$/;

/** A safe ref: the prefix and an entry name. */
export const SECRET_SAFE_REF_PATTERN = /^safe:[A-Za-z][A-Za-z0-9_]*$/;

/** Service name the data key is stored under in the macOS Keychain and libsecret. */
export const SECRET_SAFE_KEY_STORE_SERVICE = "muggle-ai-local-safe";

/** Account name the data key is stored under in the macOS Keychain and libsecret. */
export const SECRET_SAFE_KEY_STORE_ACCOUNT = "data-key";

/** Label libsecret shows for the data key. */
export const SECRET_SAFE_KEY_STORE_LABEL = "Muggle AI local safe data key";

/** Exit code of `security find-generic-password` when no item matches. */
export const MAC_KEYCHAIN_ITEM_NOT_FOUND_EXIT_CODE = 44;

/** PowerShell that wraps the base64 key on stdin with DPAPI for the current user and prints the blob as base64. */
export const WINDOWS_DPAPI_PROTECT_SCRIPT =
  "Add-Type -AssemblyName System.Security; " +
  "$plain = [Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); " +
  "$blob = [Security.Cryptography.ProtectedData]::Protect($plain, $null, 'CurrentUser'); " +
  "[Console]::Out.Write([Convert]::ToBase64String($blob))";

/** PowerShell that unwraps the base64 DPAPI blob on stdin and prints the key as base64. */
export const WINDOWS_DPAPI_UNPROTECT_SCRIPT =
  "Add-Type -AssemblyName System.Security; " +
  "$blob = [Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); " +
  "$plain = [Security.Cryptography.ProtectedData]::Unprotect($blob, $null, 'CurrentUser'); " +
  "[Console]::Out.Write([Convert]::ToBase64String($plain))";
