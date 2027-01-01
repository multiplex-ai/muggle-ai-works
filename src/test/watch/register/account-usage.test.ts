import { mkdirSync, utimesSync, writeFileSync } from "fs";
import { dirname } from "path";
import { describe, expect, it } from "vitest";
import { isAtLimit, isNearLimit, limitResetsAtMs, readAccountUsage } from "../../../watch/register/account-usage.js";
import type { AccountUsage } from "../../../watch/register/types.js";
import { WorkSessionAgent, type CodexSessionRecord, type WorkSession } from "../../../watch/types.js";
import { makeTempDir } from "../fixtures.js";

const NOW_MS = Date.parse("2026-12-31T12:00:00Z");
const RESETS_AT_S = 1_798_869_600;
const HOUR_MS = 3_600_000;

function usageFileWith(contents: string, writtenAtMs: number = NOW_MS): string {
  const usageFile = `${makeTempDir("usage")}/watch/claude-usage.json`;
  mkdirSync(dirname(usageFile), { recursive: true });
  writeFileSync(usageFile, contents);
  utimesSync(usageFile, writtenAtMs / 1000, writtenAtMs / 1000);
  return usageFile;
}

const statusLineInput = (usedPercent: number, resetsAtSeconds: number = RESETS_AT_S): string =>
  JSON.stringify({ session_id: "s", rate_limits: { seven_day: { used_percentage: usedPercent, resets_at: resetsAtSeconds } } });

function readClaude(usageFile: string, previous: AccountUsage[] = [], login: { accountUuid: string; effectiveAtMs?: number; observedAtMs: number } = { accountUuid: "a1", observedAtMs: NOW_MS }, claudeSessions: WorkSession[] = []): AccountUsage | undefined {
  return readAccountUsage({ claudeUsageFile: usageFile, claudeLogin: login, claudeSessions: claudeSessions, codexRecords: [], previous: previous, nowMs: NOW_MS })[0];
}

describe("readAccountUsage for Claude", () => {
  it("reads each window for the signed-in account", () => {
    const usage = readClaude(usageFileWith(statusLineInput(86)));
    expect(usage).toEqual({ agent: WorkSessionAgent.Claude, accountId: "a1", windows: [{ name: "seven_day", usedPercent: 86, resetsAtMs: RESETS_AT_S * 1000 }], readAtMs: NOW_MS });
    expect(usage && [isNearLimit(usage), isAtLimit(usage)]).toEqual([true, false]);
  });

  it("keeps the higher reading of one window, since an idle session repeats an old one", () => {
    const previous = [readClaude(usageFileWith(statusLineInput(86))) as AccountUsage];
    expect(readClaude(usageFileWith(statusLineInput(40)), previous)?.windows[0].usedPercent).toBe(86);
    expect(readClaude(usageFileWith(statusLineInput(91)), previous)?.windows[0].usedPercent).toBe(91);
  });

  it("starts over when the window has moved on", () => {
    const previous = [readClaude(usageFileWith(statusLineInput(86))) as AccountUsage];
    expect(readClaude(usageFileWith(statusLineInput(2, RESETS_AT_S + 7 * 86_400)), previous)?.windows).toEqual([{ name: "seven_day", usedPercent: 2, resetsAtMs: (RESETS_AT_S + 7 * 86_400) * 1000 }]);
  });

  it("keeps the last good reading when two status lines wrote over each other", () => {
    const previous = [readClaude(usageFileWith(statusLineInput(86))) as AccountUsage];
    expect(readClaude(usageFileWith('{"rate_limits":{"seven_day":{"used_per'), previous)).toEqual(previous[0]);
  });

  it("drops a window past its reset and a reading taken under an earlier login", () => {
    expect(readClaude(usageFileWith(statusLineInput(86, NOW_MS / 1000 - 1)))).toBeUndefined();
    expect(readClaude(usageFileWith(statusLineInput(86), NOW_MS - HOUR_MS), [], { accountUuid: "a2", effectiveAtMs: NOW_MS - 60_000, observedAtMs: NOW_MS })).toBeUndefined();
  });

  it("after a login, trusts only a session started under it, since an older one can repeat the last account's numbers", () => {
    const login = { accountUuid: "a2", effectiveAtMs: NOW_MS - 2 * HOUR_MS, observedAtMs: NOW_MS };
    const startedAgo = (hours: number): WorkSession[] => [{ agent: WorkSessionAgent.Claude, sessionId: "s", startedAtMs: NOW_MS - hours * HOUR_MS }];
    const usageFile = usageFileWith(statusLineInput(100));
    expect(readClaude(usageFile, [], login, startedAgo(3))).toBeUndefined();
    expect(readClaude(usageFile, [], login, [])).toBeUndefined();
    expect(readClaude(usageFile, [], login, startedAgo(1))?.windows[0].usedPercent).toBe(100);
  });
});

describe("readAccountUsage for Codex", () => {
  it("takes the newest reading per account, from the tail the session list read", () => {
    const record = (accountId: string, usedPercent: number, lastActivityAtMs: number): CodexSessionRecord => ({
      agent: WorkSessionAgent.Codex,
      sessionId: `${accountId}-${lastActivityAtMs}`,
      accountId: accountId,
      lastActivityAtMs: lastActivityAtMs,
      rolloutPath: "/r",
      rolloutBytes: 1,
      usageWindows: [{ name: "primary", usedPercent: usedPercent, resetsAtMs: RESETS_AT_S * 1000 }],
    });
    const usage = readAccountUsage({
      claudeUsageFile: "/absent",
      claudeLogin: undefined,
      claudeSessions: [],
      codexRecords: [record("c1", 10, NOW_MS - HOUR_MS), record("c1", 49, NOW_MS), record("c2", 100, NOW_MS)],
      previous: [],
      nowMs: NOW_MS,
    });
    expect(usage.map((account) => [account.accountId, account.windows[0].usedPercent])).toEqual([["c1", 49], ["c2", 100]]);
    expect(isAtLimit(usage[1])).toBe(true);
    expect(limitResetsAtMs(usage[1])).toBe(RESETS_AT_S * 1000);
    expect(limitResetsAtMs(usage[0])).toBeUndefined();
  });
});
