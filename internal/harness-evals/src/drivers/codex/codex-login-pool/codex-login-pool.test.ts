import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { describe, expect, it } from "vitest";

import { CodexLoginPool, loginRetirementReasonOf, withLoginRotation } from "./codex-login-pool.js";
import {
  CODEX_AUTH_POOL_ENV,
  CODEX_LOGIN_RETIREMENT_LABEL_BY_REASON,
  CODEX_LOGIN_SECRET_NAME_SUFFIX,
  CODEX_RETIRED_LOGIN_SUFFIX_BY_REASON,
} from "./constants.js";
import { NoUsableCodexLoginError, unauthorizedLoginWarning } from "./login-retirement.js";
import { LoginRetirementReason, type LoginRotation } from "./types.js";

const USAGE_LIMIT_MESSAGE = "codex exec exited 1: You've hit your usage limit. Upgrade to Pro to keep going.";

/** The error every rep of CI run 47914879773 failed with, on a login whose refresh token had died. */
const UNAUTHORIZED_MESSAGE = "codex exec exited 1: workspace routing discovery unauthorized (401)";

/** The secret each pool login of `seededPool` came from, as resolve-codex-auth records it. */
const SECRET_NAMES = ["CODEX_AUTH_JSON_1", "CODEX_AUTH_JSON", "CODEX_AUTH_JSON_0"];

function loginJson(accountId: string): string {
  return JSON.stringify({ auth_mode: "chatgpt", tokens: { refresh_token: `refresh-${accountId}`, account_id: accountId } });
}

/** A pool of `loginCount` logins and a Codex home seeded with login 0, as seed-home.sh leaves it. */
function seededPool(loginCount: number): { poolDir: string; codexHome: string } {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-login-pool-"));
  const poolDir = path.join(workDir, "pool");
  const codexHome = path.join(workDir, "home");
  fs.mkdirSync(poolDir);
  fs.mkdirSync(codexHome);
  for (let loginIndex = 0; loginIndex < loginCount; loginIndex++) {
    fs.writeFileSync(path.join(poolDir, `${loginIndex}.json`), loginJson(`acct-${loginIndex}`));
    fs.writeFileSync(path.join(poolDir, `${loginIndex}${CODEX_LOGIN_SECRET_NAME_SUFFIX}`), SECRET_NAMES[loginIndex]);
  }
  fs.copyFileSync(path.join(poolDir, "0.json"), path.join(codexHome, "auth.json"));
  return { poolDir: poolDir, codexHome: codexHome };
}

function installedAccount(codexHome: string): string {
  return JSON.parse(fs.readFileSync(path.join(codexHome, "auth.json"), "utf8")).tokens.account_id;
}

describe("contract.json", () => {
  it("gives every retirement reason a marker suffix and a label", () => {
    for (const reason of Object.values(LoginRetirementReason)) {
      expect(CODEX_RETIRED_LOGIN_SUFFIX_BY_REASON[reason]).toMatch(/^\.\w+$/);
      expect(CODEX_LOGIN_RETIREMENT_LABEL_BY_REASON[reason]).toBeTruthy();
    }
  });
});

describe("loginRetirementReasonOf", () => {
  it.each([
    UNAUTHORIZED_MESSAGE,
    "codex exec exited 1: unexpected status 401 Unauthorized: {\"detail\":\"token expired\"}",
    "Your access token could not be refreshed because your refresh token has expired. Please log out and sign in again.",
    "Your access token could not be refreshed because your refresh token was already used. Please log out and sign in again.",
    "Your access token could not be refreshed because your refresh token was revoked. Please log out and sign in again.",
    "Your authentication session could not be refreshed automatically. Please log out and sign in again.",
    "Codex account has no refresh token; sign in again",
    "Token data is not available.",
  ])("retires the login on an auth failure: %s", (message) => {
    expect(loginRetirementReasonOf(new Error(message))).toBe(LoginRetirementReason.AuthFailure);
  });

  it("retires the login on a usage limit", () => {
    expect(loginRetirementReasonOf(new Error(USAGE_LIMIT_MESSAGE))).toBe(LoginRetirementReason.UsageLimit);
    expect(loginRetirementReasonOf("Usage limit reached. You've reached your usage limit.")).toBe(
      LoginRetirementReason.UsageLimit,
    );
  });

  it.each([
    "codex exec exited 1: stream disconnected before completion",
    "rate limit exceeded: Rate limit reached. Please try again in 2s.",
    "MCP OAuth refresh token was rejected; reauthorization required",
    "codex exec exited 1: unexpected status 500 Internal Server Error",
  ])("leaves the login alone on %s", (message) => {
    expect(loginRetirementReasonOf(new Error(message))).toBeNull();
  });
});

describe("CodexLoginPool", () => {
  it("is absent without a pool directory", () => {
    expect(CodexLoginPool.fromEnv("/unused", {})).toBeNull();
  });

  it("swaps the home to the next login and skips retired ones from then on", () => {
    const { poolDir, codexHome } = seededPool(3);
    const pool = CodexLoginPool.fromEnv(codexHome, { [CODEX_AUTH_POOL_ENV]: poolDir }) as CodexLoginPool;
    expect(pool.activeLoginIndex()).toBe(0);
    expect(pool.retireLogin(0, LoginRetirementReason.UsageLimit)).toEqual({
      loginIndex: 0,
      reason: LoginRetirementReason.UsageLimit,
      secretName: "CODEX_AUTH_JSON_1",
      nextLoginIndex: 1,
      isNewlyRetired: true,
    });
    expect(pool.activeLoginIndex()).toBe(1);
    expect(installedAccount(codexHome)).toBe("acct-1");
  });

  it("marks an unauthorized login apart from a used-up one", () => {
    const { poolDir, codexHome } = seededPool(3);
    const pool = new CodexLoginPool(poolDir, codexHome);
    pool.retireLogin(0, LoginRetirementReason.AuthFailure);
    pool.retireLogin(1, LoginRetirementReason.UsageLimit);
    expect(fs.existsSync(path.join(poolDir, `0${CODEX_RETIRED_LOGIN_SUFFIX_BY_REASON[LoginRetirementReason.AuthFailure]}`))).toBe(true);
    expect(pool.retiredLogins()).toEqual([
      { loginIndex: 0, reason: LoginRetirementReason.AuthFailure, secretName: "CODEX_AUTH_JSON_1" },
      { loginIndex: 1, reason: LoginRetirementReason.UsageLimit, secretName: "CODEX_AUTH_JSON" },
    ]);
    expect(installedAccount(codexHome)).toBe("acct-2");
  });

  it("reports a login retired only once, keeping the reason it was first retired for", () => {
    const { poolDir, codexHome } = seededPool(2);
    const pool = new CodexLoginPool(poolDir, codexHome);
    pool.retireLogin(0, LoginRetirementReason.AuthFailure);
    expect(pool.retireLogin(0, LoginRetirementReason.UsageLimit)).toMatchObject({
      reason: LoginRetirementReason.AuthFailure,
      isNewlyRetired: false,
      nextLoginIndex: 1,
    });
  });

  it("starts a later process on the first login no earlier process retired", () => {
    const { poolDir, codexHome } = seededPool(2);
    new CodexLoginPool(poolDir, codexHome).retireLogin(0, LoginRetirementReason.AuthFailure);
    const nextGateHome = path.join(path.dirname(codexHome), "next-gate");
    fs.mkdirSync(nextGateHome);
    fs.copyFileSync(path.join(poolDir, "0.json"), path.join(nextGateHome, "auth.json"));
    expect(new CodexLoginPool(poolDir, nextGateHome).installActiveLogin()).toBe(1);
    expect(installedAccount(nextGateHome)).toBe("acct-1");
  });

  it("reports no usable login once all are retired", () => {
    const { poolDir, codexHome } = seededPool(2);
    const pool = new CodexLoginPool(poolDir, codexHome);
    expect(pool.retireLogin(0, LoginRetirementReason.UsageLimit).nextLoginIndex).toBe(1);
    expect(pool.retireLogin(1, LoginRetirementReason.AuthFailure).nextLoginIndex).toBeNull();
    expect(pool.activeLoginIndex()).toBeNull();
  });

  it("names no secret for a pool that records none", () => {
    const { poolDir, codexHome } = seededPool(2);
    fs.rmSync(path.join(poolDir, `0${CODEX_LOGIN_SECRET_NAME_SUFFIX}`));
    expect(new CodexLoginPool(poolDir, codexHome).retireLogin(0, LoginRetirementReason.AuthFailure).secretName).toBeNull();
  });
});

describe("unauthorizedLoginWarning", () => {
  it("names the secret to re-upload, and nothing of its contents", () => {
    const warning = unauthorizedLoginWarning({
      loginIndex: 2,
      reason: LoginRetirementReason.AuthFailure,
      secretName: "CODEX_AUTH_JSON_0",
    });
    expect(warning).toMatch(/^::warning title=CODEX_AUTH_JSON_0 unauthorized::/);
    expect(warning).toContain("Re-upload the secret");
    expect(warning).not.toMatch(/\r|\n/);
  });

  it("names the pool login when the secret is unknown", () => {
    expect(unauthorizedLoginWarning({ loginIndex: 1, reason: LoginRetirementReason.AuthFailure, secretName: null })).toMatch(
      /^::warning title=Codex pool login 1 unauthorized::/,
    );
  });
});

describe("withLoginRotation", () => {
  it("retries a usage-limited rep on the next login instead of failing it", async () => {
    const { poolDir, codexHome } = seededPool(2);
    const pool = new CodexLoginPool(poolDir, codexHome);
    const accountsTried: string[] = [];
    const rotations: LoginRotation[] = [];
    const workflowCommands: string[] = [];
    const verdict = await withLoginRotation(
      async () => {
        const account = installedAccount(codexHome);
        accountsTried.push(account);
        if (account === "acct-0") throw new Error(USAGE_LIMIT_MESSAGE);
        return "judged";
      },
      {
        pool: pool,
        onRotate: (rotation) => rotations.push(rotation),
        emitWorkflowCommand: (command) => workflowCommands.push(command),
      },
    );
    expect(verdict).toBe("judged");
    expect(accountsTried).toEqual(["acct-0", "acct-1"]);
    expect(rotations.map((rotation) => [rotation.loginIndex, rotation.nextLoginIndex])).toEqual([[0, 1]]);
    expect(workflowCommands).toEqual([]);
  });

  it("reruns a rep whose login failed authentication on the next login, warning which secret to re-upload", async () => {
    const { poolDir, codexHome } = seededPool(3);
    const pool = new CodexLoginPool(poolDir, codexHome);
    const accountsTried: string[] = [];
    const workflowCommands: string[] = [];
    const rotations: LoginRotation[] = [];
    const verdict = await withLoginRotation(
      async () => {
        const account = installedAccount(codexHome);
        accountsTried.push(account);
        if (account === "acct-0") throw new Error(UNAUTHORIZED_MESSAGE);
        return "judged";
      },
      {
        pool: pool,
        onRotate: (rotation) => rotations.push(rotation),
        emitWorkflowCommand: (command) => workflowCommands.push(command),
      },
    );
    expect(verdict).toBe("judged");
    expect(accountsTried).toEqual(["acct-0", "acct-1"]);
    expect(rotations).toMatchObject([{ loginIndex: 0, reason: LoginRetirementReason.AuthFailure, nextLoginIndex: 1 }]);
    expect(workflowCommands).toHaveLength(1);
    expect(workflowCommands[0]).toMatch(/^::warning title=CODEX_AUTH_JSON_1 unauthorized::/);
  });

  it("rotates past a login, and warns of it, once when parallel reps on it all fail", async () => {
    const { poolDir, codexHome } = seededPool(3);
    const pool = new CodexLoginPool(poolDir, codexHome);
    const workflowCommands: string[] = [];
    let releaseFirstAttempts: () => void = () => undefined;
    const firstAttemptsStarted = new Promise<void>((resolve) => (releaseFirstAttempts = resolve));
    let startedOnLoginZero = 0;
    const runParallelRep = (): Promise<string> =>
      withLoginRotation(
        async () => {
          if (installedAccount(codexHome) !== "acct-0") return installedAccount(codexHome);
          startedOnLoginZero++;
          if (startedOnLoginZero === 2) releaseFirstAttempts();
          await firstAttemptsStarted;
          throw new Error(UNAUTHORIZED_MESSAGE);
        },
        { pool: pool, emitWorkflowCommand: (command) => workflowCommands.push(command) },
      );
    expect(await Promise.all([runParallelRep(), runParallelRep()])).toEqual(["acct-1", "acct-1"]);
    expect(pool.activeLoginIndex()).toBe(1);
    expect(workflowCommands).toHaveLength(1);
  });

  it("fails with every login's reason once no usable login is left", async () => {
    const { poolDir, codexHome } = seededPool(2);
    const pool = new CodexLoginPool(poolDir, codexHome);
    const workflowCommands: string[] = [];
    let attempts = 0;
    const rotation = withLoginRotation(
      async () => {
        attempts++;
        throw new Error(attempts === 1 ? UNAUTHORIZED_MESSAGE : USAGE_LIMIT_MESSAGE);
      },
      { pool: pool, emitWorkflowCommand: (command) => workflowCommands.push(command) },
    );
    await expect(rotation).rejects.toThrow(NoUsableCodexLoginError);
    await expect(rotation).rejects.toThrow(
      "no usable Codex login left: login 0 (CODEX_AUTH_JSON_1) failed authentication; login 1 (CODEX_AUTH_JSON) hit its usage limit",
    );
    expect(attempts).toBe(2);
    expect(workflowCommands).toHaveLength(1);
  });

  it("runs no rep once an earlier one left no usable login", async () => {
    const { poolDir, codexHome } = seededPool(1);
    const pool = new CodexLoginPool(poolDir, codexHome);
    pool.retireLogin(0, LoginRetirementReason.AuthFailure);
    let attempts = 0;
    await expect(
      withLoginRotation(
        async () => {
          attempts++;
          return "judged";
        },
        { pool: pool },
      ),
    ).rejects.toThrow(NoUsableCodexLoginError);
    expect(attempts).toBe(0);
  });

  it("passes other errors through without rotating", async () => {
    const { poolDir, codexHome } = seededPool(2);
    const pool = new CodexLoginPool(poolDir, codexHome);
    await expect(
      withLoginRotation(() => Promise.reject(new Error("transport closed")), { pool: pool }),
    ).rejects.toThrow("transport closed");
    expect(pool.activeLoginIndex()).toBe(0);
  });

  it("leaves a usage limit or an auth failure as is without a pool", async () => {
    await expect(
      withLoginRotation(() => Promise.reject(new Error(USAGE_LIMIT_MESSAGE)), { pool: null }),
    ).rejects.toThrow("hit your usage limit");
    await expect(
      withLoginRotation(() => Promise.reject(new Error(UNAUTHORIZED_MESSAGE)), { pool: null }),
    ).rejects.toThrow("unauthorized (401)");
  });
});
