/** Finds the app a build produced and checks that the simulator can run it. */

import * as fs from "node:fs";
import * as path from "node:path";

import { PLUTIL_EXECUTABLE, type IIosToolchainSystem } from "../ios-toolchain/index.js";
import { DEVICE_PLATFORM, SIMULATOR_PLATFORM, SKIPPED_BUILD_ENTRY_PATTERN } from "./ios-build-constants.js";
import { IosAppProblem, type IIosAppInspection, type IIosAppSearch } from "./ios-build-types.js";

function findApps(directory: string): string[] {
  return fs
    .readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !SKIPPED_BUILD_ENTRY_PATTERN.test(entry.name))
    .sort((left, right) => left.name.localeCompare(right.name))
    .flatMap((entry) => {
      const entryPath = path.join(directory, entry.name);
      return entry.name.endsWith(".app") ? [entryPath] : findApps(entryPath);
    });
}

async function readInfoValue(system: IIosToolchainSystem, appPath: string, key: string, format: string): Promise<string> {
  const result = await system.runCommand({
    command: PLUTIL_EXECUTABLE,
    args: ["-extract", key, format, "-o", "-", path.join(appPath, "Info.plist")],
  });
  return result.exitCode === 0 ? result.stdout.trim() : "";
}

async function inspectApp(system: IIosToolchainSystem, appPath: string): Promise<IIosAppInspection> {
  if (!fs.existsSync(path.join(appPath, "Info.plist"))) {
    return { problem: fs.existsSync(appPath) ? IosAppProblem.Incomplete : IosAppProblem.Missing };
  }
  const [platforms, bundleIdentifier, executable] = await Promise.all([
    readInfoValue(system, appPath, "CFBundleSupportedPlatforms", "json"),
    readInfoValue(system, appPath, "CFBundleIdentifier", "raw"),
    readInfoValue(system, appPath, "CFBundleExecutable", "raw"),
  ]);
  if (!platforms.includes(`"${SIMULATOR_PLATFORM}"`)) {
    return { problem: platforms.includes(`"${DEVICE_PLATFORM}"`) ? IosAppProblem.DeviceBuild : IosAppProblem.UnknownPlatform };
  }
  if (!bundleIdentifier || !executable || !fs.existsSync(path.join(appPath, executable))) {
    return { problem: IosAppProblem.Incomplete };
  }
  return { bundleIdentifier: bundleIdentifier };
}

/** Checks the named app, or the only simulator app in the build folder when none is named. */
export async function findBuiltApp(
  system: IIosToolchainSystem,
  buildDirectory: string,
  namedAppPath: string | undefined,
): Promise<IIosAppSearch> {
  const candidates = namedAppPath === undefined ? findApps(buildDirectory) : [namedAppPath];
  const inspections = await Promise.all(
    candidates.map(async (appPath) => ({ appPath: appPath, ...(await inspectApp(system, appPath)) })),
  );
  const usable = inspections.filter((inspection) => inspection.problem === undefined);
  const matches = usable.length > 0 ? usable : inspections;
  if (matches.length === 1) {
    return { appPaths: [matches[0].appPath], bundleIdentifier: matches[0].bundleIdentifier, problem: matches[0].problem };
  }
  return {
    appPaths: matches.map((inspection) => inspection.appPath),
    problem: matches.length === 0 ? IosAppProblem.Missing : IosAppProblem.Several,
  };
}

/** Reads the change time, which copying a bundle cannot carry over from an older one. */
export function readAppChangeTime(appPath: string): number | undefined {
  return fs.statSync(appPath, { throwIfNoEntry: false })?.ctimeMs;
}
