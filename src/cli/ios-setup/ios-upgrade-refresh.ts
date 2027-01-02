/** Updates iOS testing after `muggle upgrade`, only where it was set up. */

import { spawn } from "node:child_process";

import {
  createIosToolchainSystem,
  IosSetupMarkerStatus,
  readIosSetupMarkerStatus,
  type IIosToolchainSystem,
} from "../../../packages/mcps/src/shared/ios-toolchain/index.js";

import { REFRESH_FAILED } from "./ios-setup-constants.js";
import type { IIosUpgradeRefreshTools } from "./ios-setup-types.js";

function runInstalledCli(args: readonly string[]): Promise<number | null> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [process.argv[1], ...args], { stdio: "inherit", windowsHide: true });
    child.on("error", () => resolve(null));
    child.on("close", resolve);
  });
}

/** Starts the version npm just installed, because this process still holds the earlier pins. A failure only warns. */
export async function refreshIosSetupAfterUpgrade(
  dataDirectory: string,
  tools: IIosUpgradeRefreshTools = { runCli: runInstalledCli, warn: (line) => console.warn(line) },
  system: IIosToolchainSystem = createIosToolchainSystem(),
): Promise<void> {
  if (readIosSetupMarkerStatus({ ...system, dataDirectory: dataDirectory }) === IosSetupMarkerStatus.Missing) {
    return;
  }
  if ((await tools.runCli(["ios-setup", "--refresh"])) !== 0) {
    tools.warn(REFRESH_FAILED);
  }
}
