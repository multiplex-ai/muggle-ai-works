import { runSyncPass } from "./collector/collector.js";
import { readSyncState, writeSyncState } from "./collector/sync-state-store.js";
import { sealJson } from "./crypto/envelope.js";
import { runHandoffPass } from "./handoff/handoff-executor.js";
import { readMachineSettings, writeMachineSettings } from "./machine/machine-settings-store.js";
import { SyncIdleReason, SyncOutcome, type SessionHubDeps, type SessionHubPassReport } from "./types.js";

function idleReport(idleReason: SyncIdleReason): SessionHubPassReport {
  const outcomes = Object.fromEntries(Object.values(SyncOutcome).map((outcome) => [outcome, 0])) as Record<SyncOutcome, number>;
  return { idleReason: idleReason, outcomes: outcomes, handoffs: [] };
}

/**
 * One Session Hub pass on this machine: upload what changed, report presence with the sealed checkout inventory, then
 * prepare the handoffs waiting here. It reads no session and sends nothing unless the user enabled this machine and
 * the phone has not paused or removed it; a removal turns sync off here too.
 */
export async function runSessionHubPass(deps: SessionHubDeps): Promise<SessionHubPassReport> {
  const settings = readMachineSettings(deps.paths.settingsFile);
  if (settings === null || !settings.isSyncEnabled) return idleReport(SyncIdleReason.SyncOff);
  if (settings.archivePublicKey === null) return idleReport(SyncIdleReason.NotPaired);
  const machine = await deps.archive.getMachine(settings.machineId);
  if (machine === null) {
    writeMachineSettings(deps.paths.settingsFile, { ...settings, isSyncEnabled: false });
    return idleReport(SyncIdleReason.MachineRemoved);
  }
  if (machine.isSyncPaused) return idleReport(SyncIdleReason.PausedFromPhone);

  const synced = await runSyncPass(settings, settings.archivePublicKey, readSyncState(deps.paths.syncStateFile), deps);
  writeSyncState(deps.paths.syncStateFile, synced.state);
  await deps.archive.reportMachinePresence(settings.machineId, sealJson(synced.state.checkouts, settings.archivePublicKey));
  const handedOff = await runHandoffPass(settings, settings.archivePublicKey, synced.state, deps);
  writeSyncState(deps.paths.syncStateFile, handedOff.state);
  return { idleReason: null, outcomes: synced.outcomes, handoffs: handedOff.handoffs };
}
