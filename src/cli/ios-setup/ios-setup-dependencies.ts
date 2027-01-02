/** The real machine behind `muggle ios-setup`. */

import { createWriteStream } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream } from "node:stream/web";

import { isElectronAppInstalled, resolveElectronAppPathOrNull } from "../../../packages/mcps/src/index.js";
import { createIosToolchainSystem, getIosToolchainPaths, IOS_TOOLCHAIN_PINS } from "../../../packages/mcps/src/shared/ios-toolchain/index.js";
import { executeIosLocalProof } from "../../../packages/mcps/src/mcp/local/services/ios-local-run/index.js";
import { readStudioCapabilitiesAsync } from "../../../packages/mcps/src/mcp/local/services/studio-run-session.js";
import { StudioCapabilityEnum } from "../../../packages/mcps/src/mcp/local/services/studio-run-session-types.js";
import { readFreeDiskBytes, runExternalCommand } from "../local-setup/local-setup-dependencies.js";
import { describeCommandExit } from "../local-setup/local-setup-steps.js";

import { installDriver } from "./driver-install.js";
import { DOWNLOAD_TIMEOUT_MS, STUDIO_INSTALL_TIMEOUT_MS } from "./ios-setup-constants.js";
import type { IIosSetupDependencies, IIosSetupStudio } from "./ios-setup-types.js";
import { createXcodeFiles } from "./xcode-files.js";

async function downloadFile(url: string, filePath: string): Promise<void> {
  const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
  if (!response.ok || !response.body) {
    throw new Error(`Downloading ${url} failed: HTTP ${response.status}.`);
  }
  await pipeline(Readable.fromWeb(response.body as ReadableStream), createWriteStream(filePath));
}

const studio: IIosSetupStudio = {
  isInstalled: () => resolveElectronAppPathOrNull() !== null || isElectronAppInstalled(),
  canRunIos: async () => {
    const executablePath = resolveElectronAppPathOrNull();
    return (
      executablePath !== null &&
      (await readStudioCapabilitiesAsync({ executablePath: executablePath, platformName: process.platform })).includes(StudioCapabilityEnum.IosRun)
    );
  },
  install: async () => {
    // A process of its own, because that command exits the process it runs in when it fails.
    const outcome = await runExternalCommand({
      command: process.execPath,
      args: [process.argv[1], "setup"],
      timeoutMs: STUDIO_INSTALL_TIMEOUT_MS,
      showsOutput: true,
    });
    if (outcome.exitCode !== 0) {
      throw new Error(`Studio's install did not finish (${describeCommandExit(outcome)}).`);
    }
  },
};

export function createIosSetupDependencies(): IIosSetupDependencies {
  const system = createIosToolchainSystem();
  return {
    system: system,
    pins: IOS_TOOLCHAIN_PINS,
    installDriver: () =>
      installDriver({
        dataDirectory: system.dataDirectory,
        pins: IOS_TOOLCHAIN_PINS,
        downloadFile: downloadFile,
        runCommand: runExternalCommand,
      }),
    runCommand: runExternalCommand,
    readFreeDiskBytes: readFreeDiskBytes,
    studio: studio,
    xcodeFiles: createXcodeFiles(getIosToolchainPaths(system.dataDirectory).rootDirectory),
    notify: (line) => console.error(line),
    launchProof: executeIosLocalProof,
  };
}
