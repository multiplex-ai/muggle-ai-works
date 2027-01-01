/** Remembers the command proven to build each app. */

import type { IIosToolchainSystem } from "../ios-toolchain/index.js";
import { computeIosBuildFingerprint, getIosBuildCommandFile } from "./ios-build-target.js";
import { IosBuildCommandStatus, type IIosBuildCommandRecord, type IIosBuildTarget } from "./ios-build-types.js";

/** Undefined when nothing is remembered, or the record no longer matches the command the user was shown. */
export function readIosBuildCommand(system: IIosToolchainSystem, target: IIosBuildTarget): IIosBuildCommandRecord | undefined {
  try {
    const record = JSON.parse(
      system.readTextFile(getIosBuildCommandFile(system.dataDirectory, target)) ?? "null",
    ) as IIosBuildCommandRecord | null;
    return record && record.fingerprint === computeIosBuildFingerprint(target, record.command, record.appPath) ? record : undefined;
  } catch {
    return undefined;
  }
}

export function writeIosBuildCommand(
  system: IIosToolchainSystem,
  target: IIosBuildTarget,
  plan: Pick<IIosBuildCommandRecord, "command" | "appPath" | "fingerprint">,
  status: IosBuildCommandStatus,
): void {
  const record: IIosBuildCommandRecord = {
    command: plan.command,
    appPath: plan.appPath,
    fingerprint: plan.fingerprint,
    status: status,
  };
  system.writeTextFile(getIosBuildCommandFile(system.dataDirectory, target), `${JSON.stringify(record, null, 2)}\n`);
}
