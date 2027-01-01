/** Works out a build command from an Xcode project, reading files only. */

import * as path from "node:path";

import type { IIosToolchainSystem } from "../ios-toolchain/index.js";
import { IOS_BUILD_DIRECTORY_ENV_VAR } from "./ios-build-constants.js";

function quoteForShell(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

function listSharedSchemes(system: IIosToolchainSystem, containerPath: string): string[] {
  return system
    .listDirectory(path.join(containerPath, "xcshareddata", "xcschemes"))
    .filter((name) => name.endsWith(".xcscheme"))
    .map((name) => path.basename(name, ".xcscheme"));
}

/** Undefined when there is no project, or choosing the project or scheme would be a guess. */
export function suggestIosBuildCommand(system: IIosToolchainSystem, appDirectory: string): string | undefined {
  const entries = system.listDirectory(appDirectory);
  const workspaces = entries.filter((name) => name.endsWith(".xcworkspace"));
  const projects = entries.filter((name) => name.endsWith(".xcodeproj"));
  const containers = workspaces.length > 0 ? workspaces : projects;
  if (containers.length !== 1) {
    return undefined;
  }

  const [container] = containers;
  const containerName = path.parse(container).name;
  const schemes = [
    ...new Set([container, ...projects].flatMap((name) => listSharedSchemes(system, path.join(appDirectory, name)))),
  ];
  // Xcode creates a scheme named after the project's main target when none is shared.
  const scheme = schemes.length === 0 || schemes.includes(containerName) ? containerName : schemes[0];
  if (schemes.length > 1 && scheme !== containerName) {
    return undefined;
  }
  return [
    "xcodebuild",
    workspaces.length > 0 ? "-workspace" : "-project",
    quoteForShell(container),
    "-scheme",
    quoteForShell(scheme),
    "-configuration Debug",
    "-destination 'generic/platform=iOS Simulator'",
    `-derivedDataPath "$${IOS_BUILD_DIRECTORY_ENV_VAR}"`,
    "build",
  ].join(" ");
}
