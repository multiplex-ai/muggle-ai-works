import { ARCHIVE_KEY_MISSING_MESSAGE } from "../constants.js";
import { keyFingerprint, sealJson } from "../crypto/envelope.js";
import { readSyncState } from "../collector/sync-state-store.js";
import type { ArchiveApi, MachineSettings, SessionHubPaths } from "../types.js";
import { ensureMachineSettings, readMachineSettings, writeMachineSettings } from "./machine-settings-store.js";

/**
 * Turns sync on for this machine: pins the archive public key the phone registered, registers the machine's own
 * public key so handoffs can be sealed to it, and records the opt-in.
 *
 * @returns The enabled settings and the archive key's fingerprint, for the user to compare with the phone's.
 * @throws When the phone has not created the archive key yet.
 */
export async function enableMachine(settingsFile: string, archive: ArchiveApi, nowMs: number): Promise<{ settings: MachineSettings; archiveKeyFingerprint: string }> {
  const settings = ensureMachineSettings(settingsFile);
  const archivePublicKey = await archive.getArchivePublicKey();
  if (archivePublicKey === null) throw new Error(ARCHIVE_KEY_MISSING_MESSAGE);
  await archive.registerMachine({
    machineId: settings.machineId,
    publicKey: settings.machineKeyPair.publicKey,
    sealedLabel: sealJson({ machineLabel: settings.machineLabel }, archivePublicKey),
  });
  const enabledSettings: MachineSettings = { ...settings, isSyncEnabled: true, archivePublicKey: archivePublicKey, enabledAt: new Date(nowMs).toISOString() };
  writeMachineSettings(settingsFile, enabledSettings);
  return { settings: enabledSettings, archiveKeyFingerprint: keyFingerprint(archivePublicKey) };
}

/** Turns sync off for this machine; nothing is read for upload or sent until it is enabled again. */
export function disableMachine(settingsFile: string): MachineSettings | null {
  const settings = readMachineSettings(settingsFile);
  if (settings === null) return null;
  const disabledSettings: MachineSettings = { ...settings, isSyncEnabled: false };
  writeMachineSettings(settingsFile, disabledSettings);
  return disabledSettings;
}

/** This machine's settings, or null before first use, and how many of its sessions were collected. */
export function describeMachine(paths: SessionHubPaths): { settings: MachineSettings | null; collectedSessionCount: number } {
  return { settings: readMachineSettings(paths.settingsFile), collectedSessionCount: Object.keys(readSyncState(paths.syncStateFile).sources).length };
}
