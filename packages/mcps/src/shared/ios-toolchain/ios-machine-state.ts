/** Decides whether this machine can run an iOS test, and what it still lacks. */

import { compareAppleVersions } from "./apple-version.js";
import { readIosSetupMarkerStatus } from "./ios-setup-marker.js";
import { findTemplateSimulator, listIosRuntimes, runXcodeProgram } from "./ios-simulators.js";
import {
  MINIMUM_MACOS_VERSION,
  SW_VERS_EXECUTABLE,
  SYSCTL_EXECUTABLE,
} from "./ios-toolchain-constants.js";
import { getIosToolchainPaths } from "./ios-toolchain-paths.js";
import { IOS_TOOLCHAIN_PINS } from "./ios-toolchain-pins.js";
import { createIosToolchainSystem } from "./ios-toolchain-system.js";
import {
  IosMachineState,
  IosSetupMarkerStatus,
  IosSetupRequirement,
  IosUnsupportedReason,
  type IIosToolchainPins,
  type IIosToolchainSystem,
  type IXcodeInstall,
  type IosMachineReport,
} from "./ios-toolchain-types.js";
import { findXcode } from "./xcode-locator.js";

async function hasAppleSilicon(system: IIosToolchainSystem): Promise<boolean> {
  if (system.architecture === "arm64") {
    return true;
  }
  // An Intel build of Node reports x64 on Apple silicon; the kernel does not.
  const kernelAnswer = await system.runCommand({ command: SYSCTL_EXECUTABLE, args: ["-n", "hw.optional.arm64"] });
  return kernelAnswer.exitCode === 0 && kernelAnswer.stdout.trim() === "1";
}

async function readMacOsVersion(system: IIosToolchainSystem): Promise<string | undefined> {
  const result = await system.runCommand({ command: SW_VERS_EXECUTABLE, args: ["-productVersion"] });
  const version = result.stdout.trim();
  return result.exitCode === 0 && /^\d+(\.\d+)*$/.test(version) ? version : undefined;
}

async function findMissingXcodeRequirements(
  system: IIosToolchainSystem,
  xcode: IXcodeInstall | undefined,
): Promise<IosSetupRequirement[]> {
  if (!xcode) {
    return [
      IosSetupRequirement.Xcode,
      IosSetupRequirement.XcodeLicence,
      IosSetupRequirement.XcodeFirstLaunch,
      IosSetupRequirement.SimulatorRuntime,
    ];
  }
  const [licence, firstLaunch, runtimes] = await Promise.all([
    runXcodeProgram(system, xcode, "xcodebuild", ["-license", "check"]),
    runXcodeProgram(system, xcode, "xcodebuild", ["-checkFirstLaunchStatus"]),
    listIosRuntimes(system, xcode),
  ]);
  return [
    ...(licence.exitCode === 0 ? [] : [IosSetupRequirement.XcodeLicence]),
    ...(firstLaunch.exitCode === 0 ? [] : [IosSetupRequirement.XcodeFirstLaunch]),
    ...(runtimes.length > 0 ? [] : [IosSetupRequirement.SimulatorRuntime]),
  ];
}

export async function readIosMachineState(
  system: IIosToolchainSystem = createIosToolchainSystem(),
  pins: IIosToolchainPins = IOS_TOOLCHAIN_PINS,
): Promise<IosMachineReport> {
  if (system.platform !== "darwin") {
    return { state: IosMachineState.CannotRun, reason: IosUnsupportedReason.NotMac };
  }
  if (!(await hasAppleSilicon(system))) {
    return { state: IosMachineState.CannotRun, reason: IosUnsupportedReason.IntelMac };
  }
  const macOsVersion = await readMacOsVersion(system);
  if (macOsVersion === undefined) {
    return { state: IosMachineState.CannotRun, reason: IosUnsupportedReason.MacOsVersionUnknown };
  }
  if (compareAppleVersions(macOsVersion, MINIMUM_MACOS_VERSION) < 0) {
    return { state: IosMachineState.CannotRun, reason: IosUnsupportedReason.MacOsTooOld, macOsVersion: macOsVersion };
  }

  const xcodeSearch = await findXcode(system, macOsVersion);
  const paths = getIosToolchainPaths(system.dataDirectory, pins);
  const markerStatus = readIosSetupMarkerStatus(system, pins);
  const templateSimulatorUdid = xcodeSearch.install && (await findTemplateSimulator(system, xcodeSearch.install));
  const isDriverInstalled = [paths.companionExecutable, paths.pythonExecutable, paths.clientExecutable].every(system.pathExists);
  const missing = [
    ...(await findMissingXcodeRequirements(system, xcodeSearch.install)),
    ...(isDriverInstalled ? [] : [IosSetupRequirement.Driver]),
    ...(templateSimulatorUdid === undefined ? [IosSetupRequirement.TemplateSimulator] : []),
    ...(markerStatus === IosSetupMarkerStatus.Current ? [] : [IosSetupRequirement.SetupProof]),
  ];

  if (xcodeSearch.install && templateSimulatorUdid !== undefined && missing.length === 0) {
    return {
      state: IosMachineState.Ready,
      macOsVersion: macOsVersion,
      xcode: xcodeSearch.install,
      templateSimulatorUdid: templateSimulatorUdid,
      paths: paths,
    };
  }
  return {
    state: IosMachineState.NeedsSetup,
    macOsVersion: macOsVersion,
    missing: missing,
    xcodeSearch: xcodeSearch,
    markerStatus: markerStatus,
  };
}
