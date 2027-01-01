/** The record that iOS setup finished with a given pin set. */

import { computePinsFingerprint, getIosToolchainPaths } from "./ios-toolchain-paths.js";
import { IOS_TOOLCHAIN_PINS } from "./ios-toolchain-pins.js";
import {
  IosSetupMarkerStatus,
  type IIosSetupMarker,
  type IIosToolchainPins,
  type IIosToolchainSystem,
} from "./ios-toolchain-types.js";

export function readIosSetupMarkerStatus(
  system: IIosToolchainSystem,
  pins: IIosToolchainPins = IOS_TOOLCHAIN_PINS,
): IosSetupMarkerStatus {
  const contents = system.readTextFile(getIosToolchainPaths(system.dataDirectory, pins).setupMarkerFile);
  let fingerprint: unknown;
  try {
    fingerprint = (JSON.parse(contents ?? "null") as Partial<IIosSetupMarker> | null)?.pinsFingerprint;
  } catch {
    return IosSetupMarkerStatus.Missing;
  }
  if (typeof fingerprint !== "string") {
    return IosSetupMarkerStatus.Missing;
  }
  return fingerprint === computePinsFingerprint(pins) ? IosSetupMarkerStatus.Current : IosSetupMarkerStatus.Stale;
}

/** Call before setup changes anything, so an interrupted run never reads as finished. */
export function clearIosSetupMarker(system: IIosToolchainSystem): void {
  system.removeFile(getIosToolchainPaths(system.dataDirectory).setupMarkerFile);
}

/** Call only after setup's proof passes. */
export function writeIosSetupMarker(system: IIosToolchainSystem, pins: IIosToolchainPins = IOS_TOOLCHAIN_PINS): void {
  const marker: IIosSetupMarker = { pinsFingerprint: computePinsFingerprint(pins), completedAt: new Date().toISOString() };
  system.writeTextFile(
    getIosToolchainPaths(system.dataDirectory, pins).setupMarkerFile,
    `${JSON.stringify(marker, null, 2)}\n`,
  );
}
