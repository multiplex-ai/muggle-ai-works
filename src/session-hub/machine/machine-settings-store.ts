import { randomUUID } from "crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { hostname } from "os";
import { dirname } from "path";
import { PRIVATE_FILE_MODE } from "../constants.js";
import { generateEnvelopeKeyPair } from "../crypto/envelope.js";
import type { MachineSettings } from "../types.js";

/** This machine's settings, or null before Session Hub was first set up here. */
export function readMachineSettings(settingsFile: string): MachineSettings | null {
  if (!existsSync(settingsFile)) return null;
  return JSON.parse(readFileSync(settingsFile, "utf8")) as MachineSettings;
}

/** Writes the settings readable by this user only, since they hold the machine's private key. */
export function writeMachineSettings(settingsFile: string, settings: MachineSettings): void {
  mkdirSync(dirname(settingsFile), { recursive: true });
  writeFileSync(settingsFile, `${JSON.stringify(settings, null, 2)}\n`, { mode: PRIVATE_FILE_MODE });
  chmodSync(settingsFile, PRIVATE_FILE_MODE);
}

/**
 * The machine's settings, created on first use with a new machine id and key pair and sync off: nothing leaves the
 * machine until the user enables it.
 */
export function ensureMachineSettings(settingsFile: string): MachineSettings {
  const existingSettings = readMachineSettings(settingsFile);
  if (existingSettings !== null) return existingSettings;
  const createdSettings: MachineSettings = {
    machineId: randomUUID(),
    machineLabel: hostname(),
    isSyncEnabled: false,
    machineKeyPair: generateEnvelopeKeyPair(),
    archivePublicKey: null,
    enabledAt: null,
  };
  writeMachineSettings(settingsFile, createdSettings);
  return createdSettings;
}
