/** Finds an Xcode this machine can use, reading the system's selection but never changing it. */

import * as path from "node:path";

import { compareAppleVersions } from "./apple-version.js";
import {
  COMMAND_LINE_TOOLS_DIRECTORY,
  MDFIND_EXECUTABLE,
  MINIMUM_XCODE_VERSION,
  PLUTIL_EXECUTABLE,
  SYSTEM_APPLICATIONS_DIRECTORY,
  XCODE_APP_NAME_PATTERN,
  XCODE_BUNDLE_IDENTIFIER,
  XCODE_DEVELOPER_DIRECTORY_SUFFIX,
  XCODE_SELECT_EXECUTABLE,
} from "./ios-toolchain-constants.js";
import {
  XcodeProblem,
  type IIosToolchainSystem,
  type IRejectedXcode,
  type IXcodeInstall,
  type IXcodeSearch,
} from "./ios-toolchain-types.js";

async function readSelectedDirectory(system: IIosToolchainSystem): Promise<string> {
  const selection = await system.runCommand({ command: XCODE_SELECT_EXECUTABLE, args: ["-p"] });
  return selection.exitCode === 0 ? selection.stdout.trim() : "";
}

function toAppPath(developerDirectory: string): string {
  return developerDirectory.endsWith(XCODE_DEVELOPER_DIRECTORY_SUFFIX)
    ? developerDirectory.slice(0, -XCODE_DEVELOPER_DIRECTORY_SUFFIX.length)
    : developerDirectory;
}

async function listXcodeApps(system: IIosToolchainSystem): Promise<string[]> {
  const installedApps = [SYSTEM_APPLICATIONS_DIRECTORY, path.posix.join(system.homeDirectory, "Applications")].flatMap((directory) =>
    system
      .listDirectory(directory)
      .filter((name) => XCODE_APP_NAME_PATTERN.test(name))
      .map((name) => path.posix.join(directory, name)),
  );
  const spotlight = await system.runCommand({
    command: MDFIND_EXECUTABLE,
    args: [`kMDItemCFBundleIdentifier == '${XCODE_BUNDLE_IDENTIFIER}'`],
  });
  return [...installedApps, ...spotlight.stdout.split("\n").filter(Boolean)];
}

async function readInfoValue(system: IIosToolchainSystem, appPath: string, key: string): Promise<string | undefined> {
  const result = await system.runCommand({
    command: PLUTIL_EXECUTABLE,
    args: ["-extract", key, "raw", "-o", "-", `${appPath}/Contents/Info.plist`],
  });
  return result.exitCode === 0 ? result.stdout.trim() : undefined;
}

/** Undefined when the app is not Xcode. */
async function inspectXcodeApp(
  system: IIosToolchainSystem,
  appPath: string,
  macOsVersion: string,
): Promise<IXcodeInstall | IRejectedXcode | undefined> {
  const [bundleIdentifier, version, minimumMacOsVersion] = await Promise.all(
    ["CFBundleIdentifier", "CFBundleShortVersionString", "LSMinimumSystemVersion"].map((key) => readInfoValue(system, appPath, key)),
  );
  if (bundleIdentifier !== undefined && bundleIdentifier !== XCODE_BUNDLE_IDENTIFIER) {
    return undefined;
  }
  if (version === undefined) {
    return { appPath: appPath, problem: XcodeProblem.Incomplete };
  }
  if (compareAppleVersions(version, MINIMUM_XCODE_VERSION) < 0) {
    return { appPath: appPath, version: version, problem: XcodeProblem.TooOld };
  }
  if (minimumMacOsVersion !== undefined && compareAppleVersions(macOsVersion, minimumMacOsVersion) < 0) {
    return { appPath: appPath, version: version, problem: XcodeProblem.NeedsNewerMacOs };
  }
  const developerDirectory = `${appPath}${XCODE_DEVELOPER_DIRECTORY_SUFFIX}`;
  const hasPrograms = ["simctl", "xcodebuild"].every((program) => system.pathExists(`${developerDirectory}/usr/bin/${program}`));
  return hasPrograms
    ? { appPath: appPath, developerDirectory: developerDirectory, version: version }
    : { appPath: appPath, version: version, problem: XcodeProblem.Incomplete };
}

/** Prefers the system's selected Xcode when it is supported, since the user's app builds with it; otherwise the newest. */
export async function findXcode(system: IIosToolchainSystem, macOsVersion: string): Promise<IXcodeSearch> {
  const selectedDirectory = await readSelectedDirectory(system);
  const selectedAppPath = toAppPath(selectedDirectory);
  const appPaths = new Set(await listXcodeApps(system));
  if (selectedAppPath.endsWith(".app")) {
    appPaths.add(selectedAppPath);
  }

  const inspected = await Promise.all([...appPaths].map((appPath) => inspectXcodeApp(system, appPath, macOsVersion)));
  const installs: IXcodeInstall[] = [];
  const rejected: IRejectedXcode[] = [];
  for (const xcode of inspected) {
    if (xcode === undefined) {
      continue;
    }
    if ("problem" in xcode) {
      rejected.push(xcode);
    } else {
      installs.push(xcode);
    }
  }
  installs.sort((first, second) => compareAppleVersions(second.version, first.version));
  const install = installs.find((candidate) => candidate.appPath === selectedAppPath) ?? installs[0];

  return {
    ...(install ? { install: install } : {}),
    rejected: rejected,
    isCommandLineToolsSelected: selectedDirectory === COMMAND_LINE_TOOLS_DIRECTORY,
  };
}
