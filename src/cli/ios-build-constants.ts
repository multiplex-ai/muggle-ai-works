/** Constants for `muggle ios-build`. */

import {
  IosAppProblem,
  IosBuildCommandProblem,
  IosBuildOutcome,
} from "../../packages/mcps/src/shared/ios-build/index.js";

/** 1 when the build ran and failed, 2 when nothing ran; success leaves the exit code alone. */
export const IOS_BUILD_EXIT_CODES: Record<IosBuildOutcome, number | undefined> = {
  [IosBuildOutcome.Built]: undefined,
  [IosBuildOutcome.BuildFailed]: 1,
  [IosBuildOutcome.AppRejected]: 1,
  [IosBuildOutcome.NeedsApproval]: 2,
  [IosBuildOutcome.NeedsCommand]: 2,
  [IosBuildOutcome.CommandRejected]: 2,
  [IosBuildOutcome.XcodeNotReady]: 2,
  [IosBuildOutcome.Cancelled]: 130,
};

export const IOS_APP_PROBLEM_TEXT: Record<IosAppProblem, string> = {
  [IosAppProblem.Missing]:
    "no app was found. Have the command write it under $MUGGLE_IOS_BUILD_DIR, or name it with --app-path.",
  [IosAppProblem.Several]: "it produced several apps. Name one with --app-path.",
  [IosAppProblem.DeviceBuild]: "the app is built for a physical iPhone. Build for the iOS Simulator instead.",
  [IosAppProblem.UnknownPlatform]: "the app's Info.plist does not name its platform in CFBundleSupportedPlatforms.",
  [IosAppProblem.Incomplete]: "the app lacks its bundle identifier or its program.",
  [IosAppProblem.NotRebuilt]: "the app was already there and the command did not change it. Delete it and build again.",
};

export const IOS_BUILD_COMMAND_PROBLEM_TEXT: Record<IosBuildCommandProblem, string> = {
  [IosBuildCommandProblem.Empty]: "it is empty.",
  [IosBuildCommandProblem.HiddenCharacters]: "it contains a line break or hidden characters. Put longer commands in a script.",
  [IosBuildCommandProblem.CheckoutPath]: "it names this checkout's full path. Use a path relative to the app's directory.",
  [IosBuildCommandProblem.AbsoluteAppPath]: "--app-path must be relative to the app's directory.",
};
