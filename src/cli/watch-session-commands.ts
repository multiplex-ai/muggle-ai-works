import { formatGb } from "../memory-wait/waitForFreeMemory.js";
import { finishedSessionRefs, parkSessions } from "../watch/capabilities/park-sessions.js";
import type { ParkReport } from "../watch/capabilities/types.js";
import { readClaudeJobActivity } from "../watch/claude-jobs.js";
import { readClaudeSessions, waitForSessionExit } from "../watch/claude-sessions.js";
import { readLastTurnAtMs } from "../watch/claude-transcripts.js";
import { defaultCommandRunner } from "../watch/command-runner.js";
import { createServiceCommandRunner, runWithServiceGuard } from "../watch/isolation/isolation-runtime.js";
import { formatDuration } from "../watch/format.js";
import { appendWatchEvents, readWatchSnapshot, withWatchLock } from "../watch/ledger.js";
import { resolveWatchPaths } from "../watch/paths.js";
import { USAGE_TAP_RELATIVE_PATH } from "../watch/register/constants.js";
import { dismissSession, readRegister } from "../watch/register/register-store.js";
import { renderRegister } from "../watch/register/render-register.js";
import { UsageTapOutcome } from "../watch/register/types.js";
import { installUsageTap, removeUsageTap } from "../watch/register/usage-tap.js";
import { findShippedFile } from "../watch/service-installer.js";
import { WatchEventKind, WatchEventSource } from "../watch/types.js";
import { USAGE_TAP_MESSAGES } from "./watch-session-constants.js";
import type { WatchParkOptions, WatchSessionsOptions } from "./watch-session-types.js";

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

function renderParkReport(report: ParkReport, isDryRun: boolean): string {
  const rows = report.results.map((outcome) => `  ${outcome.sessionRef}  ${outcome.name ?? ""} — ${outcome.reason}\n`);
  return `${rows.join("")}muggle watch: ${isDryRun ? "parking would free" : "freed"} ${formatGb(report.freedMemoryBytes)}\n`;
}

/** `muggle watch park` — stop finished sessions' processes, keeping their history; the next turn brings one back. */
export function watchParkCommand(sessionRefs: string[], options: WatchParkOptions): void {
  const isFinishedNamed = options.finished === true;
  if (isFinishedNamed === sessionRefs.length > 0) {
    failWith("name a session or pass --finished");
    return;
  }
  const paths = resolveWatchPaths();
  const isDryRun = options.dryRun === true;
  const nowMs = Date.now();
  const refs = isFinishedNamed ? finishedSessionRefs(readRegister(paths.watchDir).entries, nowMs) : sessionRefs;
  if (refs.length === 0) {
    process.stdout.write("muggle watch: no finished session has been idle for a day\n");
    return;
  }
  const runCommand = createServiceCommandRunner(defaultCommandRunner, paths, process.env, WatchEventSource.Cli);
  const park = (): ParkReport | null => {
    const sessions = readClaudeSessions(runCommand, paths.claudeSessionRegistryDir);
    if (sessions === null) return null;
    const report = parkSessions(refs, {
      watchDir: paths.watchDir,
      nowMs: nowMs,
      sessions: sessions,
      readActivity: (shortId) => readClaudeJobActivity(paths.claudeJobsDir, shortId),
      runCommand: runCommand,
      waitForExit: (sessionId) => waitForSessionExit(runCommand, paths.claudeSessionRegistryDir, sessionId),
      isDryRun: isDryRun,
      isFinishedRequired: isFinishedNamed,
      readLastTurnAtMs: (transcriptPath) => (transcriptPath === undefined ? undefined : readLastTurnAtMs(transcriptPath)),
    });
    const parkedRefs = report.results.filter((outcome) => outcome.isParked).map((outcome) => outcome.sessionRef);
    appendWatchEvents(
      paths.watchDir,
      parkedRefs.map((ref) => ({ at: new Date(nowMs).toISOString(), kind: WatchEventKind.SessionHeld, subject: `session ${ref}`, message: "parked", source: WatchEventSource.Cli })),
    );
    return report;
  };
  const report = runWithServiceGuard(paths, process.platform, () => withWatchLock(paths.watchDir, park), WatchEventSource.Cli);
  if (report === undefined) failWith("a pass is running; try again in a minute");
  else if (report === null) failWith("could not list Claude sessions (`claude agents --json` failed)");
  else {
    process.stdout.write(renderParkReport(report, isDryRun));
    if (!isFinishedNamed && report.results.some((outcome) => !outcome.isParked) && !isDryRun) process.exitCode = 1;
  }
}
