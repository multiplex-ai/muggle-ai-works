/** Where Muggle keeps its iOS tools, and the fingerprint that ties them to the pins. */

import { createHash } from "node:crypto";
import * as path from "node:path";

import {
  IOS_ROOT_DIRECTORY_NAME,
  IOS_SETUP_MARKER_FILE_NAME,
  IOS_TOOLCHAINS_DIRECTORY_NAME,
  PINS_FINGERPRINT_DIRECTORY_LENGTH,
} from "./ios-toolchain-constants.js";
import { IOS_TOOLCHAIN_PINS } from "./ios-toolchain-pins.js";
import type { IIosToolchainLayout, IIosToolchainPaths, IIosToolchainPins } from "./ios-toolchain-types.js";

/** Identifies a pin set by what is installed; a download that only moved keeps its fingerprint. */
export function computePinsFingerprint(pins: IIosToolchainPins): string {
  const contents = [pins.companion, pins.python, pins.client, ...pins.clientDependencies].map(
    (pin) => `${pin.name}@${pin.version}:${pin.sha256}`,
  );
  return createHash("sha256").update(contents.join("\n")).digest("hex");
}

export function getIosToolchainLayout(toolchainDirectory: string): IIosToolchainLayout {
  const driverDirectory = path.join(toolchainDirectory, "driver");
  const pythonDirectory = path.join(toolchainDirectory, "python");
  return {
    driverDirectory: driverDirectory,
    companionExecutable: path.join(driverDirectory, "idb_companion"),
    clientExecutable: path.join(driverDirectory, "idb"),
    pythonDirectory: pythonDirectory,
    pythonExecutable: path.join(pythonDirectory, "bin", "python3"),
  };
}

export function getIosToolchainPaths(dataDirectory: string, pins: IIosToolchainPins = IOS_TOOLCHAIN_PINS): IIosToolchainPaths {
  const rootDirectory = path.join(dataDirectory, IOS_ROOT_DIRECTORY_NAME);
  const toolchainDirectory = path.join(
    rootDirectory,
    IOS_TOOLCHAINS_DIRECTORY_NAME,
    computePinsFingerprint(pins).slice(0, PINS_FINGERPRINT_DIRECTORY_LENGTH),
  );
  return {
    rootDirectory: rootDirectory,
    setupMarkerFile: path.join(rootDirectory, IOS_SETUP_MARKER_FILE_NAME),
    toolchainDirectory: toolchainDirectory,
    ...getIosToolchainLayout(toolchainDirectory),
  };
}
