import { RUNNER_FAILURE_NEXT_STEP } from "./runner-exit-message-constants.js";

/**
 * The error message stored for a Studio that could not be started, with the way out.
 *
 * Node surfaces a Windows Application Control block (Smart App Control / WDAC refusing to launch the unsigned binary)
 * as a bare `spawn UNKNOWN` with no stderr — undiagnosable unless translated into the cause and the way out. Any other
 * spawn failure gets the log path and the retry-then-report step.
 *
 * @param params.error - The spawn error.
 * @param params.electronAppPath - The Studio binary that was spawned.
 * @param params.logsDir - The run's directory the failure is logged in.
 * @param params.platform - The OS; the running one unless a test passes its own.
 * @returns The message; its first line is the headline.
 */
export function describeElectronSpawnFailure(params: {
  error: NodeJS.ErrnoException;
  electronAppPath: string;
  logsDir: string;
  platform?: NodeJS.Platform;
}): string {
  const base = `Failed to start electron-app: ${params.error.message}`;
  const platform = params.platform ?? process.platform;
  const blockedByAppControl =
    platform === "win32" && (params.error.code === "UNKNOWN" || params.error.code === "EPERM");
  if (!blockedByAppControl) {
    return [base, `  Binary: ${params.electronAppPath}`, `  Logs: ${params.logsDir}`, RUNNER_FAILURE_NEXT_STEP].join("\n");
  }
  return [
    base,
    "",
    "This is almost certainly Windows Smart App Control (or a WDAC policy) blocking the",
    "Muggle desktop app because it is not yet code-signed: the OS refuses to launch the",
    "binary before it starts, so there is no output and the run fails in 0ms.",
    "",
    `  Binary: ${params.electronAppPath}`,
    "  Confirm: launch the binary directly, or check Event Viewer > Applications and Services",
    '  Logs > Microsoft > Windows > CodeIntegrity (events 3033/3077) for "An Application',
    '  Control policy has blocked this file."',
    "",
    "  To run Muggle now: Settings > Privacy & security > Windows Security > App & browser",
    "  control > Smart App Control > Off. A signed build that passes Smart App Control is on the way.",
  ].join("\n");
}
