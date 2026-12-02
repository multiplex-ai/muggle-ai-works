import { readFileSync } from "fs";
import { USAGE_WINDOW_EXHAUSTED_PERCENT } from "./constants.js";

interface CachedUsageWindow {
  utilization?: unknown;
  resets_at?: unknown;
  locked_reason?: unknown;
}

// When an exhausted window reopens; undefined for a window that is not exhausted now.
function exhaustedWindowResetsAtMs(window: unknown, nowMs: number): number | undefined {
  if (typeof window !== "object" || window === null) return undefined;
  const { utilization, resets_at: resetsAt, locked_reason: lockedReason } = window as CachedUsageWindow;
  const resetsAtMs = typeof resetsAt === "string" ? Date.parse(resetsAt) : Number.NaN;
  // A window whose reset time has passed is open again, however stale the cache that recorded it.
  if (Number.isNaN(resetsAtMs) || resetsAtMs <= nowMs) return undefined;
  const isUtilizationExhausted = typeof utilization === "number" && utilization >= USAGE_WINDOW_EXHAUSTED_PERCENT;
  return isUtilizationExhausted || (lockedReason !== null && lockedReason !== undefined) ? resetsAtMs : undefined;
}

/**
 * When the account's usage limit lifts, per the usage Claude last cached in its
 * global config (`cachedUsageUtilization`, what `/usage` shows): the latest reset
 * among the windows exhausted now, since the account stays limited until every
 * one of them reopens.
 *
 * @returns Undefined when no window is exhausted, or the cache is absent or unreadable.
 */
export function claudeUsageLimitResetsAtMs(claudeGlobalConfigFile: string, nowMs: number): number | undefined {
  let usageWindows: Record<string, unknown>;
  try {
    const config = JSON.parse(readFileSync(claudeGlobalConfigFile, "utf-8")) as {
      cachedUsageUtilization?: { utilization?: Record<string, unknown> };
    };
    usageWindows = config.cachedUsageUtilization?.utilization ?? {};
  } catch {
    return undefined;
  }
  const resetsAtMs = Object.values(usageWindows).flatMap((usageWindow) => {
    const windowResetsAtMs = exhaustedWindowResetsAtMs(usageWindow, nowMs);
    return windowResetsAtMs === undefined ? [] : [windowResetsAtMs];
  });
  return resetsAtMs.length === 0 ? undefined : Math.max(...resetsAtMs);
}

/**
 * Whether the account is at a usage limit that has not reset yet, per the
 * usage Claude last cached in its global config (`cachedUsageUtilization`,
 * what `/usage` shows). False when the cache is absent or unreadable.
 */
export function isClaudeUsageLimitInForce(claudeGlobalConfigFile: string, nowMs: number): boolean {
  return claudeUsageLimitResetsAtMs(claudeGlobalConfigFile, nowMs) !== undefined;
}
