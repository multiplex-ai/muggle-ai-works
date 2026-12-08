/**
 * Mid-run rotation through resolve-codex-auth's pool of ChatGPT-subscription
 * logins. A login that hits its usage limit or fails authentication gets a
 * retirement marker in the pool directory, which every eval process of the job
 * reads, so it is tried once; the Codex home's auth.json is swapped to the
 * lowest login without one.
 */

import * as fs from "node:fs";
import * as path from "node:path";

import { isUsageLimitError } from "../usage-limit.js";
import {
  AUTH_FAILURE_SIGNATURE,
  CODEX_AUTH_POOL_ENV,
  CODEX_INSTALLED_LOGIN_FILENAME,
  CODEX_LOGIN_SECRET_NAME_SUFFIX,
  CODEX_RETIRED_LOGIN_SUFFIX_BY_REASON,
  POOL_LOGIN_FILENAME,
} from "./constants.js";
import { NoUsableCodexLoginError, unauthorizedLoginWarning } from "./login-retirement.js";
import {
  LoginRetirementReason,
  type CodexLoginPoolLike,
  type LoginRotation,
  type LoginRotationOptions,
  type RetiredLogin,
} from "./types.js";

/** The pool of subscription logins one Codex home rotates through. */
export class CodexLoginPool implements CodexLoginPoolLike {
  private readonly loginIndexes: number[];

  constructor(
    private readonly poolDir: string,
    private readonly codexHome: string,
  ) {
    this.loginIndexes = fs
      .readdirSync(poolDir)
      .flatMap((filename) => {
        const match = POOL_LOGIN_FILENAME.exec(filename);
        return match ? [Number(match[1])] : [];
      })
      .sort((left, right) => left - right);
  }

  /**
   * The pool `$CODEX_AUTH_POOL_DIR` names, for `codexHome`.
   *
   * @returns null when the variable is unset (API-key auth) or names an empty or missing directory.
   */
  static fromEnv(codexHome: string, env: NodeJS.ProcessEnv = process.env): CodexLoginPool | null {
    const poolDir = env[CODEX_AUTH_POOL_ENV];
    if (!poolDir || !fs.existsSync(poolDir)) return null;
    const pool = new CodexLoginPool(poolDir, codexHome);
    return pool.loginIndexes.length > 0 ? pool : null;
  }

  activeLoginIndex(): number | null {
    return this.loginIndexes.find((loginIndex) => this.retirementReasonOf(loginIndex) === null) ?? null;
  }

  /**
   * Put the active login in the Codex home, unless it already holds it — a process started after
   * an earlier one retired login 0 would otherwise begin on the login seed-home.sh copied.
   *
   * @returns the installed login's index, or null when every login is retired.
   */
  installActiveLogin(): number | null {
    const activeLoginIndex = this.activeLoginIndex();
    if (activeLoginIndex === null) return null;
    if (this.installedLoginIndex() !== activeLoginIndex) {
      const authPath = path.join(this.codexHome, "auth.json");
      fs.mkdirSync(this.codexHome, { recursive: true });
      fs.copyFileSync(path.join(this.poolDir, `${activeLoginIndex}.json`), authPath);
      fs.chmodSync(authPath, 0o600);
      fs.writeFileSync(path.join(this.codexHome, CODEX_INSTALLED_LOGIN_FILENAME), String(activeLoginIndex));
    }
    return activeLoginIndex;
  }

  retireLogin(loginIndex: number, reason: LoginRetirementReason): LoginRotation {
    const isNewlyRetired = this.markRetired(loginIndex, reason);
    return {
      loginIndex: loginIndex,
      reason: this.retirementReasonOf(loginIndex) ?? reason,
      secretName: this.secretNameOf(loginIndex),
      nextLoginIndex: this.installActiveLogin(),
      isNewlyRetired: isNewlyRetired,
    };
  }

  retiredLogins(): RetiredLogin[] {
    return this.loginIndexes.flatMap((loginIndex) => {
      const reason = this.retirementReasonOf(loginIndex);
      return reason === null ? [] : [{ loginIndex: loginIndex, reason: reason, secretName: this.secretNameOf(loginIndex) }];
    });
  }

  /**
   * Create the login's retirement marker exclusively, so of the reps and processes that saw the same
   * login fail, exactly one reports it.
   *
   * @returns false when the login already carried a marker.
   */
  private markRetired(loginIndex: number, reason: LoginRetirementReason): boolean {
    if (this.retirementReasonOf(loginIndex) !== null) return false;
    try {
      fs.writeFileSync(this.retiredMarkerPath(loginIndex, reason), "", { flag: "wx" });
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
      throw error;
    }
  }

  private retirementReasonOf(loginIndex: number): LoginRetirementReason | null {
    return (
      Object.values(LoginRetirementReason).find((reason) => fs.existsSync(this.retiredMarkerPath(loginIndex, reason))) ??
      null
    );
  }

  private retiredMarkerPath(loginIndex: number, reason: LoginRetirementReason): string {
    return path.join(this.poolDir, `${loginIndex}${CODEX_RETIRED_LOGIN_SUFFIX_BY_REASON[reason]}`);
  }

  private secretNameOf(loginIndex: number): string | null {
    const secretNamePath = path.join(this.poolDir, `${loginIndex}${CODEX_LOGIN_SECRET_NAME_SUFFIX}`);
    return fs.existsSync(secretNamePath) ? fs.readFileSync(secretNamePath, "utf8").trim() || null : null;
  }

  private installedLoginIndex(): number {
    const markerPath = path.join(this.codexHome, CODEX_INSTALLED_LOGIN_FILENAME);
    return fs.existsSync(markerPath) ? Number(fs.readFileSync(markerPath, "utf8").trim()) : 0;
  }
}

/**
 * Why a rep's error takes its login out of rotation: the login's usage limit, or Codex rejecting
 * the login itself.
 *
 * @returns null for any other error, which says nothing about the login.
 */
export function loginRetirementReasonOf(error: unknown): LoginRetirementReason | null {
  if (isUsageLimitError(error)) return LoginRetirementReason.UsageLimit;
  const text = error instanceof Error ? error.message : String(error);
  return AUTH_FAILURE_SIGNATURE.test(text) ? LoginRetirementReason.AuthFailure : null;
}

function writeWorkflowCommandToStderr(workflowCommand: string): void {
  process.stderr.write(`${workflowCommand}\n`);
}

/**
 * Run `runRep`, and when its login hits its usage limit or fails authentication, retire that login,
 * swap the Codex home to the pool's next one, and run it again; the retry is the same rep, not
 * another one. Reps already in flight on a login that fails each retire the same login, so it is
 * rotated past, and reported, once.
 *
 * @throws NoUsableCodexLoginError once every pool login is retired, and any other error as is.
 */
export async function withLoginRotation<T>(runRep: () => Promise<T>, options: LoginRotationOptions): Promise<T> {
  const pool = options.pool;
  for (;;) {
    const startingLoginIndex = pool?.activeLoginIndex() ?? null;
    if (pool && startingLoginIndex === null) throw new NoUsableCodexLoginError(pool.retiredLogins());
    try {
      return await runRep();
    } catch (error) {
      const retirementReason = loginRetirementReasonOf(error);
      if (!pool || startingLoginIndex === null || retirementReason === null) throw error;
      const rotation = pool.retireLogin(startingLoginIndex, retirementReason);
      if (rotation.isNewlyRetired && rotation.reason === LoginRetirementReason.AuthFailure) {
        (options.emitWorkflowCommand ?? writeWorkflowCommandToStderr)(unauthorizedLoginWarning(rotation));
      }
      if (rotation.nextLoginIndex === null) throw new NoUsableCodexLoginError(pool.retiredLogins(), { cause: error });
      options.onRotate?.(rotation, error);
    }
  }
}
