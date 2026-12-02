import { DURATION_PATTERN, SECONDS_PER_DURATION_UNIT } from "./constants.js";

/** Seconds in a duration flag such as `24h` or `90m`, or null when it is not one. */
export function parseDurationSeconds(duration: string): number | null {
  const durationMatch = DURATION_PATTERN.exec(duration.trim());
  if (!durationMatch) return null;
  return Number(durationMatch[1]) * SECONDS_PER_DURATION_UNIT[durationMatch[2]];
}

/**
 * A slot path Node can open. Under Git Bash a path may arrive in its POSIX form (`/c/Users/me/...`), which Windows
 * Node cannot open, so on Windows that form is turned back into `C:\Users\me\...`.
 */
export function resolveSlotPath(slotPath: string, platform: NodeJS.Platform = process.platform): string {
  if (platform !== "win32") return slotPath;
  const msysDriveMatch = /^\/([A-Za-z])(\/.*)?$/.exec(slotPath);
  if (!msysDriveMatch) return slotPath;
  return `${msysDriveMatch[1].toUpperCase()}:${(msysDriveMatch[2] ?? "/").replace(/\//g, "\\")}`;
}
