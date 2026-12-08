/** Why a pool login is out of rotation for the rest of the job; each value keys its marker suffix and label in contract.json. */
export enum LoginRetirementReason {
  UsageLimit = "usage-limit",
  AuthFailure = "auth-failure",
}

/** A pool login taken out of rotation. */
export interface RetiredLogin {
  loginIndex: number;
  reason: LoginRetirementReason;
  /** The repo secret the login came from, or null when the pool does not record it. */
  secretName: string | null;
}

/** What retiring a rep's login did to the pool. */
export interface LoginRotation extends RetiredLogin {
  /** The login now installed in the Codex home, or null when none is left. */
  nextLoginIndex: number | null;
  /** False when another rep or eval process retired this login first, and so already reported it. */
  isNewlyRetired: boolean;
}

/** The pool operations `withLoginRotation` needs. */
export interface CodexLoginPoolLike {
  /** The lowest pool login not yet retired, or null when every one is. */
  activeLoginIndex(): number | null;
  /** Mark `loginIndex` retired for `reason` and install the next usable login. */
  retireLogin(loginIndex: number, reason: LoginRetirementReason): LoginRotation;
  /** Every login retired so far, by this process or another, lowest first. */
  retiredLogins(): RetiredLogin[];
}

export interface LoginRotationOptions {
  /** Null under API-key auth or a single unpooled login: a usage limit then stays a no-result rep, an auth failure a failed one. */
  pool: CodexLoginPoolLike | null;
  onRotate?: (rotation: LoginRotation, error: unknown) => void;
  /** Receives the `::warning` workflow command naming a login that failed authentication; defaults to stderr, which the Actions runner reads commands from. */
  emitWorkflowCommand?: (workflowCommand: string) => void;
}
