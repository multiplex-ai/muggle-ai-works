/**
 * Who started a tracked service: prepare, or the user.
 *
 * `external: true` exists so cleanup never kills a process the user started
 * by hand. A service prepare launched carries its launch record — the log its
 * output goes to, or the launcher it was spawned through — and is prepare's to
 * stop: flagging it external would only keep it alive past its lease, with no
 * run on it. So the flag counts only on an entry with no launch record.
 */

import type { ITrackingFileService } from "./service-stack-types.js";

/**
 * Whether prepare launched this service, judged by the launch record it writes.
 *
 * @param entry - A tracking-file service entry.
 * @returns True when the entry names the log or launcher prepare started it with.
 */
export function isPrepareLaunchedService(entry: ITrackingFileService): boolean {
  return (typeof entry.log === "string" && entry.log.length > 0) || typeof entry.launcherPid === "number";
}

/**
 * Whether a tracked service is the user's own, and so never stopped when a lease ends.
 *
 * @param entry - A tracking-file service entry.
 * @returns True only for an entry marked external that prepare did not launch.
 */
export function isUserStartedService(entry: ITrackingFileService): boolean {
  return entry.external === true && !isPrepareLaunchedService(entry);
}
