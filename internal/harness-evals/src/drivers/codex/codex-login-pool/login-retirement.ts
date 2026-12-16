import {
  CODEX_LOGIN_RETIREMENT_LABEL_BY_REASON,
  UNAUTHORIZED_LOGIN_WARNING_MESSAGE,
  UNAUTHORIZED_LOGIN_WARNING_TITLE,
  UNNAMED_POOL_LOGIN_LABEL,
  USAGE_LIMIT_SIGNATURE,
} from "./constants.js";
import type { LoginRotation, RetiredLogin } from "./types.js";

/**
 * One retired login, for a log line or an error.
 *
 * Output shape: `login 1 (CODEX_AUTH_JSON_0) failed authentication`
 */
export function describeRetiredLogin(retiredLogin: RetiredLogin): string {
  const secretNote = retiredLogin.secretName ? ` (${retiredLogin.secretName})` : "";
  return `login ${retiredLogin.loginIndex}${secretNote} ${CODEX_LOGIN_RETIREMENT_LABEL_BY_REASON[retiredLogin.reason]}`;
}

/**
 * A rotation, for the rep's log line.
 *
 * Output shape: `Codex login 0 (CODEX_AUTH_JSON) hit its usage limit — rerunning on login 1`
 */
export function describeLoginRotation(rotation: LoginRotation): string {
  return `Codex ${describeRetiredLogin(rotation)} — rerunning on login ${rotation.nextLoginIndex}`;
}

/**
 * The GitHub Actions warning naming the secret to re-upload for a login that failed authentication.
 * It carries the secret's name only, never its value.
 *
 * Output shape: `::warning title=CODEX_AUTH_JSON_0 unauthorized::Codex rejected this ChatGPT login, …`
 */
export function unauthorizedLoginWarning(retiredLogin: RetiredLogin): string {
  const loginName = retiredLogin.secretName ?? `${UNNAMED_POOL_LOGIN_LABEL} ${retiredLogin.loginIndex}`;
  const title = UNAUTHORIZED_LOGIN_WARNING_TITLE.replace("{secretName}", loginName);
  return `::warning title=${title}::${UNAUTHORIZED_LOGIN_WARNING_MESSAGE}`;
}

/** Every pool login is used up or unauthorized, so no rep can run on this job's credentials. */
export class NoUsableCodexLoginError extends Error {
  constructor(
    readonly retiredLogins: RetiredLogin[],
    options?: ErrorOptions,
  ) {
    super(`no usable Codex login left: ${retiredLogins.map(describeRetiredLogin).join("; ")}`, options);
    this.name = "NoUsableCodexLoginError";
  }
}

/**
 * Whether an SDK or Codex error is the account's usage allowance running out. Such a rep says nothing about the
 * target, so it is counted as no result; it is not retried, because the allowance resets hours later.
 */
export function isUsageLimitError(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error);
  return USAGE_LIMIT_SIGNATURE.test(text);
}
