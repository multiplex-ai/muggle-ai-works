import loginPoolContract from "./contract.json" with { type: "json" };
import { LoginRetirementReason } from "./types.js";

/** The env var naming resolve-codex-auth's ordered pool of subscription logins: `0.json`, `1.json`, … */
export const CODEX_AUTH_POOL_ENV = loginPoolContract.poolDirEnv;

/** A pool login's filename; the capture is its index. */
export const POOL_LOGIN_FILENAME = new RegExp(loginPoolContract.loginFilenamePattern);

/** Beside a pool login, the file naming the repo secret resolve-codex-auth read it from. */
export const CODEX_LOGIN_SECRET_NAME_SUFFIX = loginPoolContract.secretNameSuffix;

/** In a Codex home, the file naming which pool login its auth.json holds; absent means login 0, which seed-home.sh copies. */
export const CODEX_INSTALLED_LOGIN_FILENAME = loginPoolContract.installedLoginFilename;

/** Beside a pool login, the marker saying why it was retired; every eval process in the job then skips it. */
export const CODEX_RETIRED_LOGIN_SUFFIX_BY_REASON: Record<LoginRetirementReason, string> =
  loginPoolContract.retiredLoginSuffixByReason;

/** How a log line says why a login was retired: `login 1 (CODEX_AUTH_JSON_0) failed authentication`. */
export const CODEX_LOGIN_RETIREMENT_LABEL_BY_REASON: Record<LoginRetirementReason, string> =
  loginPoolContract.retirementLabelByReason;

/** An SDK or Codex error saying the account ran out of its session, weekly, org spend, or other usage allowance. */
export const USAGE_LIMIT_SIGNATURE = new RegExp(loginPoolContract.usageLimitSignature, "i");

/**
 * A Codex error saying the login itself was rejected: a 401, or an access token whose refresh token
 * expired, was already used, or was revoked. Codex 0.174's own wording, plus the 401 CI logged.
 */
export const AUTH_FAILURE_SIGNATURE = new RegExp(loginPoolContract.authFailureSignature, "i");

/** The `::warning` title for a login that failed authentication; `{secretName}` is replaced. */
export const UNAUTHORIZED_LOGIN_WARNING_TITLE = loginPoolContract.unauthorizedLoginWarningTitle;

/** The `::warning` message for a login that failed authentication. */
export const UNAUTHORIZED_LOGIN_WARNING_MESSAGE = loginPoolContract.unauthorizedLoginWarningMessage;

/** What the title names in place of a secret when the pool records none: `Codex pool login 1`. */
export const UNNAMED_POOL_LOGIN_LABEL = loginPoolContract.unnamedPoolLoginLabel;
