/** Wording of the test preflight's reasons. */

import { IosSetupRequirement } from "../ios-toolchain/index.js";

export const INFRASTRUCTURE_LABEL = "Muggle AI's infrastructure";

export const PLATFORM_LABELS: Partial<Record<NodeJS.Platform, string>> = {
  linux: "Linux",
  win32: "Windows",
};

export const SETUP_REQUIREMENT_LABELS: Record<IosSetupRequirement, string> = {
  [IosSetupRequirement.Xcode]: "a supported Xcode",
  [IosSetupRequirement.XcodeLicence]: "the Xcode licence",
  [IosSetupRequirement.XcodeFirstLaunch]: "Xcode's first-launch install",
  [IosSetupRequirement.SimulatorRuntime]: "an iOS simulator",
  [IosSetupRequirement.TemplateSimulator]: "Muggle's template simulator",
  [IosSetupRequirement.Driver]: "the simulator driver",
  [IosSetupRequirement.SetupProof]: "the final setup check",
};

/** Reported missing without Xcode only because they cannot be checked then. */
export const REQUIREMENTS_UNKNOWN_WITHOUT_XCODE: ReadonlySet<IosSetupRequirement> = new Set([
  IosSetupRequirement.XcodeLicence,
  IosSetupRequirement.XcodeFirstLaunch,
  IosSetupRequirement.SimulatorRuntime,
  IosSetupRequirement.TemplateSimulator,
]);
