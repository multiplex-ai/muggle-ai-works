import { formatDuration } from "../watch/format.js";
import { readWatchSnapshot, withWatchLock } from "../watch/ledger.js";
import { resolveWatchPaths } from "../watch/paths.js";
import { USAGE_TAP_RELATIVE_PATH } from "../watch/register/constants.js";
import { dismissSession, readRegister } from "../watch/register/register-store.js";
import { renderRegister } from "../watch/register/render-register.js";
import { UsageTapOutcome } from "../watch/register/types.js";
import { installUsageTap, removeUsageTap } from "../watch/register/usage-tap.js";
import { findShippedFile } from "../watch/service-installer.js";
import { USAGE_TAP_MESSAGES } from "./watch-session-constants.js";
import type { WatchSessionsOptions } from "./watch-session-types.js";

function failWith(message: string): void {
  process.stderr.write(`muggle watch: ${message}\n`);
  process.exitCode = 1;
}

function reportUsageTap(outcome: UsageTapOutcome): void {
  const message = USAGE_TAP_MESSAGES[outcome];
  if (outcome === UsageTapOutcome.SettingsUnreadable) failWith(message);
  else process.stdout.write(`muggle watch: ${message}\n`);
}

/** `muggle watch usage-tap on` — have Claude's status line save the account's usage for the watch. */
export function watchUsageTapOnCommand(): void {
  const paths = resolveWatchPaths();
  const tapScriptPath = findShippedFile(USAGE_TAP_RELATIVE_PATH);
  if (tapScriptPath === null) {
    failWith(`${USAGE_TAP_RELATIVE_PATH} is missing from this install`);
    return;
  }
  reportUsageTap(installUsageTap(paths.claudeSettingsFile, paths.watchDir, tapScriptPath));
}

/** `muggle watch usage-tap off` — put the user's own status line command back. */
export function watchUsageTapOffCommand(): void {
  reportUsageTap(removeUsageTap(resolveWatchPaths().claudeSettingsFile));
}

function dismissSessionNamed(watchDir: string, sessionRef: string): void {
  const isDismissed = withWatchLock(watchDir, () => dismissSession(watchDir, sessionRef));
  if (isDismissed === undefined) failWith("a pass is running; try again in a minute");
  else if (!isDismissed) failWith(`no session ${sessionRef} in the list`);
  else process.stdout.write(`muggle watch: ${sessionRef} is hidden until its next turn\n`);
}

/** `muggle watch sessions` — every Claude and Codex session the last pass recorded, what needs action first. */
export function watchSessionsCommand(options: WatchSessionsOptions): void {
  const { watchDir } = resolveWatchPaths();
  if (options.dismiss !== undefined) {
    dismissSessionNamed(watchDir, options.dismiss);
    return;
  }
  const register = readRegister(watchDir);
  if (options.json === true) {
    process.stdout.write(`${JSON.stringify(register, null, 2)}\n`);
    return;
  }
  if (register.entries.length === 0) {
    process.stdout.write("muggle watch: no sessions recorded yet; the next pass records them\n");
    return;
  }
  const nowMs = Date.now();
  process.stdout.write(renderRegister(register, nowMs, options.all === true));
  const snapshot = readWatchSnapshot(watchDir);
  if (snapshot !== null) process.stdout.write(`As of the last pass, ${formatDuration(nowMs - Date.parse(snapshot.takenAt))} ago.\n`);
}
