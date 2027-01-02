/** Wording and commands for the parts that need the user's Apple account or password. */

import {
  compareAppleVersions,
  DEVELOPER_DIR_ENV_VAR,
  MINIMUM_XCODE_VERSION,
  type IXcodeInstall,
  type IXcodeSearch,
} from "../../../packages/mcps/src/shared/ios-toolchain/index.js";

import {
  LAST_XCODE_BEFORE_LATEST_MACOS,
  MINIMUM_MACOS_FOR_LATEST_XCODE,
  MINIMUM_MACOS_FOR_XCODE,
  XCODE_DOWNLOAD_URL,
  XCODE_PROBLEM_LABELS,
} from "./ios-setup-constants.js";
import type { IXcodeAgreementNeeds } from "./ios-setup-types.js";

function needsOlderXcode(macOsVersion: string): boolean {
  return compareAppleVersions(macOsVersion, MINIMUM_MACOS_FOR_LATEST_XCODE) < 0;
}

/** Which Xcode to pick on Apple's page. */
export function describeXcodeChoice(macOsVersion: string): string {
  return needsOlderXcode(macOsVersion)
    ? `Download Xcode ${LAST_XCODE_BEFORE_LATEST_MACOS} (Apple silicon), the newest this macOS can run.`
    : `Download the newest Xcode release that runs on macOS ${macOsVersion}.`;
}

export function buildXcodeDownloadUrl(macOsVersion: string): string {
  return needsOlderXcode(macOsVersion) ? `${XCODE_DOWNLOAD_URL}%20${LAST_XCODE_BEFORE_LATEST_MACOS}` : XCODE_DOWNLOAD_URL;
}

export function canMacOsRunXcode(macOsVersion: string): boolean {
  return compareAppleVersions(macOsVersion, MINIMUM_MACOS_FOR_XCODE) >= 0;
}

export function describeXcodeInstall(search: IXcodeSearch, macOsVersion: string): string {
  const rejected = search.rejected.map(
    ({ appPath, version, problem }) => `${appPath}${version ? ` (${version})` : ""} ${XCODE_PROBLEM_LABELS[problem]}.`,
  );
  const action = canMacOsRunXcode(macOsVersion)
    ? [
        `Setup opens ${buildXcodeDownloadUrl(macOsVersion)}, where you sign in with your Apple account; Muggle never sees the sign-in.`,
        describeXcodeChoice(macOsVersion),
        "Setup waits for it, checks that Apple signed it, and puts it in your Applications folder.",
      ]
    : [`Update macOS to ${MINIMUM_MACOS_FOR_XCODE} or later first; Xcode ${MINIMUM_XCODE_VERSION} needs it.`];
  return [...rejected, ...action].join(" ");
}

function quoteForShell(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

/** What needs an administrator. `env` carries the Xcode pointer, which a privileged shell drops. */
export function buildXcodeAgreementsCommand(xcode: IXcodeInstall, needs: IXcodeAgreementNeeds, prefix = ""): string {
  const xcodebuild = [
    `${prefix}/usr/bin/env`,
    `${DEVELOPER_DIR_ENV_VAR}=${quoteForShell(xcode.developerDirectory)}`,
    quoteForShell(`${xcode.developerDirectory}/usr/bin/xcodebuild`),
  ].join(" ");
  return [
    ...(needs.licence ? [`${xcodebuild} -license accept`] : []),
    ...(needs.firstLaunch ? [`${xcodebuild} -runFirstLaunch`] : []),
  ].join(" && ");
}
