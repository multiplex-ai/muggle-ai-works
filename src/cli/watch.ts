import { getActiveRuntimeTarget, PreferenceKey, reapServiceStack, resolvePreferences } from "../../packages/mcps/src/index.js";
import { createDefaultCaptureDeps } from "../taste-capture/capture-deps.js";
import { runCaptureStep } from "../taste-capture/capture-step.js";
import { createDefaultSessionHubDeps } from "../session-hub/session-hub-deps.js";
import { runSessionHubPass } from "../session-hub/session-hub-pass.js";
import { createDefaultReviewDeps } from "../taste-review/review-deps.js";
import { runReviewStep } from "../taste-review/review-step.js";
import { WATCH_QOS_UPLOAD_SETTLE_MS } from "../watch-qos/constants.js";
import { resolveWatchQosPaths } from "../watch-qos/ledger.js";
import { createTelemetryWatchQosUploadDeps } from "../watch-qos/telemetry-upload.js";
import { WatchQosUploadOutcome } from "../watch-qos/types.js";
import { uploadWatchQosLedger } from "../watch-qos/uploader.js";
import { resolveCapabilityStates } from "../watch/capabilities/capability-switches.js";
import { runWithServiceGuard } from "../watch/isolation/isolation-runtime.js";
import { renderWatchStatus } from "../watch/render.js";
import {
  ReloadAction,
  WatchFindingSeverity,
  WatcherRecoveryOutcome,
  WatchServiceInstallOutcome,
  type ReloadReport,
  type WatchServiceInstallReport,
} from "../watch/types.js";
import {
  applyWatchServiceChoice,
  applyWatchServicePreference,
  createDefaultWatchServiceInstallDeps,
  installWatchService,
  uninstallWatchService,
} from "../watch/install-service.js";
import {
  createDefaultWatchTickDeps,
  loadLastWatchSnapshot,
  registerWatchSlot,
  runReloadPluginsPass,
  runWatchTick,
  unregisterWatchSlot,
} from "../watch/watch-service.js";
import type {
  WatchInstallFlags,
  WatchReloadPluginsFlags,
  WatchSlotFlags,
  WatchStatusFlags,
  WatchTickFlags,
} from "./watch-types.js";
import {
  APPLICATIONINSIGHTS_CONNECTION_STRING,
  TELEMETRY_ENVIRONMENT_BY_RUNTIME_TARGET,
} from "./telemetry-environment-constants.js";

function failWith(message: string): void {
  process.stderr.write(`muggle watch: ${message}\n`);
  process.exitCode = 1;
}

// A started telemetry client keeps the process alive, so a tick that sent anything exits on its own once the client
// has had time to export the batch.
function uploadWatchQos(): void {
  try {
    const report = uploadWatchQosLedger(
      createTelemetryWatchQosUploadDeps(
        resolveWatchQosPaths(),
        APPLICATIONINSIGHTS_CONNECTION_STRING,
        TELEMETRY_ENVIRONMENT_BY_RUNTIME_TARGET[getActiveRuntimeTarget()],
      ),
    );
    if (report.outcome !== WatchQosUploadOutcome.Sent) return;
    setTimeout(() => process.exit(process.exitCode ?? 0), WATCH_QOS_UPLOAD_SETTLE_MS);
  } catch {
    // The upload retries on the next tick; it must never fail the tick itself.
  }
}

// The scheduled tick is the one process that runs whether or not any session is testing, so it is what ends a lease
// whose stack went idle — a backend run's lease included, which no session's MCP server ever schedules a reap for.
async function reapIdleStackLeases(): Promise<void> {
  try {
    await reapServiceStack();
  } catch {
    // The next tick reaps again; a ledger failure must never fail the watch itself.
  }
}

// Opt-in work that rides the scheduled tick, after the watch has released its lock.
function captureChatChoices(): void {
  try {
    runCaptureStep(createDefaultCaptureDeps());
  } catch {
    // Unread turns stay for the next tick; capture must never fail or add output to the tick.
  }
}

async function syncSessionHub(): Promise<void> {
  try {
    await runSessionHubPass(await createDefaultSessionHubDeps());
  } catch {
    // Whatever was not confirmed is sent on the next tick; sync must never fail or add output to the tick.
  }
}

function collectReviewComments(): void {
  try {
    runReviewStep(createDefaultReviewDeps());
  } catch {
    // Unread comments stay for the next tick; collection must never fail or add output to the tick.
  }
}

/**
 * `muggle watch tick` — end every idle stack lease, one pass of the standing watch under the path guard and program
 * allowlist with the capabilities the user switched on, the chat capture, review comment collection and Session Hub sync
 * the user opted into, then an upload of the watch quality ledger; the scheduled task runs this.
 */
export async function watchTickCommand(flags: WatchTickFlags): Promise<void> {
  await reapIdleStackLeases();
  try {
    const deps = createDefaultWatchTickDeps({
      isAutoReloadEnabled: flags.autoReload,
      isRecoveryEnabled: flags.recovery,
      isRemoteControlKeptOn: flags.remoteControl,
      isLimitResumeEnabled: flags.limitResume,
      isMcpRecoverEnabled: flags.mcpRecover,
      capabilities: resolveCapabilityStates(resolvePreferences()),
      isIsolated: true,
    });
    const snapshot = runWithServiceGuard(deps.paths, deps.platform, () => runWatchTick(deps));
    captureChatChoices();
    collectReviewComments();
    await syncSessionHub();
    uploadWatchQos();
    if (flags.json) {
      process.stdout.write(`${JSON.stringify(snapshot, null, 2)}\n`);
      return;
    }
    const alertCount = snapshot.findings.filter((current) => current.severity === WatchFindingSeverity.Alert).length;
    const resumedCount = snapshot.recoveries.filter((recovery) => recovery.outcome === WatcherRecoveryOutcome.Resumed).length;
    process.stdout.write(
      `muggle watch: ${snapshot.sessions.length} sessions, ${snapshot.slots.length} PR watches, ` +
        `${snapshot.findings.length} findings (${alertCount} alerts), ${resumedCount} owner sessions resumed\n`,
    );
  } catch (error) {
    failWith(error instanceof Error ? error.message : String(error));
  }
}

/** `muggle watch status` — the last tick's snapshot. */
export function watchStatusCommand(flags: WatchStatusFlags): void {
  const snapshot = loadLastWatchSnapshot();
  if (!snapshot) {
    failWith("no snapshot yet — install the service (scripts/muggle-watch/install-muggle-watch.ps1) or run `muggle watch tick`");
    return;
  }
  process.stdout.write(flags.json ? `${JSON.stringify(snapshot, null, 2)}\n` : renderWatchStatus(snapshot, Date.now()));
}

function renderReloadReport(report: ReloadReport, isDryRun: boolean): string {
  const lines = report.decisions.map((decision) => {
    const label = decision.name ?? decision.shortId ?? decision.sessionId;
    const failed = report.failedSessionIds.includes(decision.sessionId) ? " (restart failed)" : "";
    const refused = report.untrustedSessionIds.includes(decision.sessionId)
      ? ` (left running: ${decision.cwd ?? "its workspace"} refuses a background restart — run /reload-plugins in it)`
      : "";
    return `  ${decision.action.padEnd(16)} ${label}  ${decision.reason}${failed}${refused}`;
  });
  const respawnVerb = isDryRun ? "would restart" : "restarted";
  const respawnCount = isDryRun
    ? report.decisions.filter((decision) => decision.action === ReloadAction.Respawn).length
    : report.respawnedSessionIds.length;
  return [`muggle watch reload-plugins: ${respawnVerb} ${respawnCount}`, ...lines, ""].join("\n");
}

/** `muggle watch reload-plugins` — fan a plugin reload out across every active Claude session. */
export function watchReloadPluginsCommand(flags: WatchReloadPluginsFlags): void {
  try {
    const isDryRun = flags.dryRun === true;
    const report = runReloadPluginsPass(
      createDefaultWatchTickDeps({
        isAutoReloadEnabled: true,
        isRecoveryEnabled: false,
        isRemoteControlKeptOn: false,
        isLimitResumeEnabled: false,
        isMcpRecoverEnabled: false,
      }),
      isDryRun,
    );
    if (!report) {
      failWith("could not list Claude sessions (`claude agents --json` failed)");
      return;
    }
    process.stdout.write(flags.json ? `${JSON.stringify(report, null, 2)}\n` : renderReloadReport(report, isDryRun));
  } catch (error) {
    failWith(error instanceof Error ? error.message : String(error));
  }
}

/**
 * `muggle watch install` — register or refresh the watch's scheduled task;
 * `--from-preference` acts on `autoInstallWatchService` instead, which is how
 * postinstall calls it, `--from-init-choice` acts on the value `muggle init` just
 * saved, and `--uninstall` disables the service: it removes the scheduled entry and keeps the ledger.
 */
export function watchInstallCommand(flags: WatchInstallFlags): void {
  const deps = createDefaultWatchServiceInstallDeps();
  const isNoWait = !flags.wait;
  let report: WatchServiceInstallReport;
  if (flags.uninstall) report = uninstallWatchService(deps);
  else if (flags.fromInitChoice) report = applyWatchServiceChoice(resolvePreferences()[PreferenceKey.AutoInstallWatchService], deps, isNoWait);
  else if (flags.fromPreference) report = applyWatchServicePreference(resolvePreferences()[PreferenceKey.AutoInstallWatchService], deps, isNoWait);
  else report = installWatchService(deps, isNoWait);
  if (report.outcome === WatchServiceInstallOutcome.Failed || (report.outcome === WatchServiceInstallOutcome.Unsupported && !flags.fromPreference && !flags.fromInitChoice)) {
    failWith(`${report.outcome}: ${report.detail}`);
    return;
  }
  process.stdout.write(`muggle watch install: ${report.outcome}${report.detail ? ` — ${report.detail}` : ""}\n`);
}

/** `muggle watch register --slot <dir>` — opt a PR-watch slot into out-of-session recovery. */
export function watchRegisterCommand(flags: WatchSlotFlags): void {
  try {
    registerWatchSlot(flags.slot);
    process.stdout.write(`muggle watch: registered ${flags.slot}\n`);
  } catch (error) {
    failWith(error instanceof Error ? error.message : String(error));
  }
}

/** `muggle watch unregister --slot <dir>` — withdraw a slot from recovery; it is still reported on. */
export function watchUnregisterCommand(flags: WatchSlotFlags): void {
  const wasRegistered = unregisterWatchSlot(flags.slot);
  process.stdout.write(`muggle watch: ${wasRegistered ? "unregistered" : "was not registered:"} ${flags.slot}\n`);
}
