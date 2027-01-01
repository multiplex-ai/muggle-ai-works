import { readFileSync } from "../service-isolation/guarded-fs.js";
import { USAGE_WINDOW_EXHAUSTED_PERCENT } from "./constants.js";

interface CachedUsageWindow {
  utilization?: unknown;
  resets_at?: unknown;
  locked_reason?: unknown;
}

// When a window at or above `thresholdPercent` reopens; undefined for a window that is below it now.
function windowAtThresholdResetsAtMs(window: unknown, thresholdPercent: number, nowMs: number): number | undefined {
  if (typeof window !== "object" || window === null) return undefined;
  const { utilization, resets_at: resetsAt, locked_reason: lockedReason } = window as CachedUsageWindow;
  const resetsAtMs = typeof resetsAt === "string" ? Date.parse(resetsAt) : Number.NaN;
  // A window whose reset time has passed is open again, however stale the cache that recorded it.
  if (Number.isNaN(resetsAtMs) || resetsAtMs <= nowMs) return undefined;
  const isUtilizationAtThreshold = typeof utilization === "number" && utilization >= thresholdPercent;
  return isUtilizationAtThreshold || (lockedReason !== null && lockedReason !== undefined) ? resetsAtMs : undefined;
}

function resetTimesOfWindowsAtThreshold(claudeGlobalConfigFile: string, thresholdPercent: number, nowMs: number): number[] {
  let usageWindows: Record<string, unknown>;
  try {
    const config = JSON.parse(readFileSync(claudeGlobalConfigFile, "utf-8")) as {
      cachedUsageUtilization?: { utilization?: Record<string, unknown> };
    };
    usageWindows = config.cachedUsageUtilization?.utilization ?? {};
  } catch {
    return [];
  }
  return Object.values(usageWindows).flatMap((usageWindow) => {
    const windowResetsAtMs = windowAtThresholdResetsAtMs(usageWindow, thresholdPercent, nowMs);
    return windowResetsAtMs === undefined ? [] : [windowResetsAtMs];
  });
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
  const resetsAtMs = resetTimesOfWindowsAtThreshold(claudeGlobalConfigFile, USAGE_WINDOW_EXHAUSTED_PERCENT, nowMs);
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

/**
 * Whether any cached usage window that has not reset is at `thresholdPercent` or above, or locked, so
 * optional model work can wait. False when the cache is absent or unreadable.
 */
export function isClaudeUsageAtLeast(claudeGlobalConfigFile: string, thresholdPercent: number, nowMs: number): boolean {
  return resetTimesOfWindowsAtThreshold(claudeGlobalConfigFile, thresholdPercent, nowMs).length > 0;
}
