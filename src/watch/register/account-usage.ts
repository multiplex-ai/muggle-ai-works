import { readFileSync, statSync } from "../../service-isolation/guarded-fs.js";
import { USAGE_WINDOW_EXHAUSTED_PERCENT } from "../constants.js";
import { WorkSessionAgent } from "../types.js";
import { NEAR_LIMIT_PERCENT, USAGE_WINDOW_RESET_TOLERANCE_MS } from "./constants.js";
import type { AccountUsage, AccountUsageSources, UsageWindow } from "./types.js";

/**
 * A harness's usage windows, each `{ <percent field>, resets_at }` with the
 * reset in epoch seconds. A window missing either is left out.
 *
 * Output shape: `[{ name: "seven_day", usedPercent: 86, resetsAtMs: 1798869600000 }]`
 */
export function parseUsageWindows(rateLimits: unknown, percentField: string): UsageWindow[] {
  if (typeof rateLimits !== "object" || rateLimits === null) return [];
  return Object.entries(rateLimits as Record<string, Record<string, unknown> | null>).flatMap(([name, reported]) => {
    const usedPercent = reported?.[percentField];
    const resetsAtSeconds = reported?.resets_at;
    if (typeof usedPercent !== "number" || typeof resetsAtSeconds !== "number") return [];
    return [{ name: name, usedPercent: usedPercent, resetsAtMs: resetsAtSeconds * 1000 }];
  });
}

// Within one window usage only grows, so of two readings the higher is the
// newer: an idle session's status line keeps repeating the one it last saw.
function mergeWindows(previous: UsageWindow[], read: UsageWindow[], nowMs: number): UsageWindow[] {
  const windowByName = new Map(previous.map((window) => [window.name, window]));
  for (const window of read) {
    const known = windowByName.get(window.name);
    const isSameWindow = known !== undefined && Math.abs(known.resetsAtMs - window.resetsAtMs) <= USAGE_WINDOW_RESET_TOLERANCE_MS;
    const isNewer = known === undefined || (isSameWindow ? window.usedPercent > known.usedPercent : window.resetsAtMs > known.resetsAtMs);
    if (isNewer) windowByName.set(window.name, window);
  }
  return [...windowByName.values()].filter((window) => window.resetsAtMs > nowMs);
}

// The status line input names no account, and a session running since before
// the current login can still repeat the last account's numbers.
function isFromCurrentLogin(sessionId: unknown, writtenAtMs: number, sources: AccountUsageSources): boolean {
  const effectiveAtMs = sources.claudeLogin?.effectiveAtMs;
  if (effectiveAtMs === undefined) return true;
  const startedAtMs = sources.claudeSessions.find((session) => session.sessionId === sessionId)?.startedAtMs;
  return writtenAtMs >= effectiveAtMs && startedAtMs !== undefined && startedAtMs >= effectiveAtMs;
}

function readClaudeWindows(sources: AccountUsageSources): { windows: UsageWindow[]; readAtMs: number } | undefined {
  try {
    const writtenAtMs = statSync(sources.claudeUsageFile).mtimeMs;
    const statusLineInput = JSON.parse(readFileSync(sources.claudeUsageFile, "utf-8")) as { rate_limits?: unknown; session_id?: unknown };
    if (!isFromCurrentLogin(statusLineInput.session_id, writtenAtMs, sources)) return undefined;
    return { windows: parseUsageWindows(statusLineInput.rate_limits, "used_percentage"), readAtMs: writtenAtMs };
  } catch {
    return undefined;
  }
}

/** How much of each account's limits is used, per the newest reading of each window that has not reset. */
export function readAccountUsage(sources: AccountUsageSources): AccountUsage[] {
  const usageByAccount = new Map(sources.previous.map((usage) => [`${usage.agent}:${usage.accountId ?? ""}`, usage]));
  const record = (agent: WorkSessionAgent, accountId: string | undefined, windows: UsageWindow[], readAtMs: number): void => {
    const accountKey = `${agent}:${accountId ?? ""}`;
    const known = usageByAccount.get(accountKey);
    usageByAccount.set(accountKey, {
      agent: agent,
      accountId: accountId,
      windows: mergeWindows(known?.windows ?? [], windows, sources.nowMs),
      readAtMs: Math.max(readAtMs, known?.readAtMs ?? 0),
    });
  };
  const claudeReading = sources.claudeLogin === undefined ? undefined : readClaudeWindows(sources);
  if (claudeReading !== undefined) record(WorkSessionAgent.Claude, sources.claudeLogin?.accountUuid, claudeReading.windows, claudeReading.readAtMs);
  for (const codexRecord of sources.codexRecords) {
    if (codexRecord.usageWindows !== undefined) record(WorkSessionAgent.Codex, codexRecord.accountId, codexRecord.usageWindows, codexRecord.lastActivityAtMs);
  }
  return [...usageByAccount.values()]
    .map((usage) => ({ ...usage, windows: usage.windows.filter((window) => window.resetsAtMs > sources.nowMs) }))
    .filter((usage) => usage.windows.length > 0);
}

/** Whether any window is close enough to its limit to move work before it is cut off. */
export function isNearLimit(usage: AccountUsage): boolean {
  return usage.windows.some((window) => window.usedPercent >= NEAR_LIMIT_PERCENT);
}

/** Whether any window has run out. */
export function isAtLimit(usage: AccountUsage): boolean {
  return usage.windows.some((window) => window.usedPercent >= USAGE_WINDOW_EXHAUSTED_PERCENT);
}

/** When the account has room again: the latest reset among its exhausted windows, or undefined when none is. */
export function limitResetsAtMs(usage: AccountUsage): number | undefined {
  const exhausted = usage.windows.filter((window) => window.usedPercent >= USAGE_WINDOW_EXHAUSTED_PERCENT);
  return exhausted.length === 0 ? undefined : Math.max(...exhausted.map((window) => window.resetsAtMs));
}
