/** Constants for building the user's iOS app for the simulator. */

import { IosSetupRequirement } from "../ios-toolchain/index.js";

/** Names the folder a build command should write to; each checkout has its own. */
export const IOS_BUILD_DIRECTORY_ENV_VAR = "MUGGLE_IOS_BUILD_DIR";
export const IOS_BUILD_DIRECTORY_PREFIX = `$${IOS_BUILD_DIRECTORY_ENV_VAR}/`;

export const IOS_BUILD_SHELL = "/bin/sh";
export const IOS_BUILD_TIMEOUT_MS = 30 * 60 * 1000;
/** How long a stopped build may take to end before it is killed. */
export const IOS_BUILD_STOP_GRACE_MS = 5_000;

export const IOS_BUILDS_DIRECTORY_NAME = "builds";
export const IOS_BUILD_COMMANDS_DIRECTORY_NAME = "build-commands";
export const IOS_BUILD_FINGERPRINT_LENGTH = 16;

export const IOS_BUILD_LOG_TAIL_LINES = 40;
export const IOS_BUILD_LOG_TAIL_BYTES = 64 * 1024;

/** What a build needs; the simulator and its driver matter only to the test. */
export const IOS_BUILD_REQUIREMENTS: readonly IosSetupRequirement[] = [
  IosSetupRequirement.Xcode,
  IosSetupRequirement.XcodeLicence,
  IosSetupRequirement.XcodeFirstLaunch,
];

/** Control, formatting and line-separator characters. */
export const HIDDEN_CHARACTERS_PATTERN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

export const SIMULATOR_PLATFORM = "iPhoneSimulator";
export const DEVICE_PLATFORM = "iPhoneOS";
/** Build-folder entries that never hold the finished app. */
export const SKIPPED_BUILD_ENTRY_PATTERN = /(\.noindex|^SourcePackages|-Runner\.app)$/;
