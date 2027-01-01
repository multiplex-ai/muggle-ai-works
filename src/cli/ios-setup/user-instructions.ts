/** What setup asks of the user: the steps that need their Apple account or password. */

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

export function describeXcodeInstall(search: IXcodeSearch, macOsVersion: string): string {
  const rejected = search.rejected.map(
    ({ appPath, version, problem }) => `${appPath}${version ? ` (${version})` : ""} ${XCODE_PROBLEM_LABELS[problem]}.`,
  );
  const macOsUpdate =
    compareAppleVersions(macOsVersion, MINIMUM_MACOS_FOR_XCODE) < 0 ? [`Update macOS to ${MINIMUM_MACOS_FOR_XCODE} or later first.`] : [];
  const versions =
    compareAppleVersions(macOsVersion, MINIMUM_MACOS_FOR_LATEST_XCODE) < 0
      ? `Xcode ${MINIMUM_XCODE_VERSION} to ${LAST_XCODE_BEFORE_LATEST_MACOS}, which this macOS can run,`
      : `Xcode ${MINIMUM_XCODE_VERSION} or later`;
  return [
    ...rejected,
    ...macOsUpdate,
    `Download ${versions} from ${XCODE_DOWNLOAD_URL} with your Apple account, and put it in your Applications folder.`,
    "An Xcode kept elsewhere is found only when it is the one selected with xcode-select.",
  ].join(" ");
}

function quoteForShell(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

/** One line to paste. `env` carries the Xcode pointer because sudo drops it. */
export function buildXcodeAgreementsCommand(xcode: IXcodeInstall, needs: { licence: boolean; firstLaunch: boolean }): string {
  const xcodebuild = [
    "sudo env",
    `${DEVELOPER_DIR_ENV_VAR}=${quoteForShell(xcode.developerDirectory)}`,
    quoteForShell(`${xcode.developerDirectory}/usr/bin/xcodebuild`),
  ].join(" ");
  return [
    ...(needs.licence ? [`${xcodebuild} -license accept`] : []),
    ...(needs.firstLaunch ? [`${xcodebuild} -runFirstLaunch`] : []),
  ].join(" && ");
}
