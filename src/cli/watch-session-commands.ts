import { resolveWatchPaths } from "../watch/paths.js";
import { USAGE_TAP_RELATIVE_PATH } from "../watch/register/constants.js";
import { UsageTapOutcome } from "../watch/register/types.js";
import { installUsageTap, removeUsageTap } from "../watch/register/usage-tap.js";
import { findShippedFile } from "../watch/service-installer.js";
import { USAGE_TAP_MESSAGES } from "./watch-session-constants.js";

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
