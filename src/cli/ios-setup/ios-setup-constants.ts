/** Constants for `muggle ios-setup`: sizes, addresses, commands and wording. */

import { IosUnsupportedReason, XcodeProblem } from "../../../packages/mcps/src/shared/ios-toolchain/index.js";

import { IosSetupStepId, IosSetupStepOutcome, IosSetupStepState, type IIosSetupStepSize } from "./ios-setup-types.js";

export const IOS_SETUP_COMMAND = "muggle ios-setup";

export const MEGABYTE = 1024 ** 2;
export const GIGABYTE = 1024 ** 3;

/** Estimates: Apple publishes no exact figure, and it changes with each version. */
export const XCODE_SIZE: IIosSetupStepSize = { downloadBytes: 3 * GIGABYTE, diskBytes: 25 * GIGABYTE };
export const SIMULATOR_RUNTIME_SIZE: IIosSetupStepSize = { downloadBytes: 8 * GIGABYTE, diskBytes: 16 * GIGABYTE };
export const STUDIO_SIZE: IIosSetupStepSize = { downloadBytes: 150 * MEGABYTE, diskBytes: 750 * MEGABYTE };
/** The archives and what they unpack to, while both are on disk. */
export const DRIVER_DISK_BYTES = 350 * MEGABYTE;

/** Xcode 26 itself needs this, although the driver runs on any macOS 15. */
export const MINIMUM_MACOS_FOR_XCODE = "15.6";
/** Xcode 26.4 and later need this macOS. */
export const MINIMUM_MACOS_FOR_LATEST_XCODE = "26.2";
export const LAST_XCODE_BEFORE_LATEST_MACOS = "26.3";
export const FIRST_XCODE_FOR_LATEST_MACOS = "26.4";
export const XCODE_DOWNLOAD_URL = "https://developer.apple.com/download/all/?q=Xcode";

/** A release as Apple names it, betas left out, and as a browser renames a second copy. */
export const XCODE_ARCHIVE_PATTERN = /^Xcode_(\d+(?:\.\d+)*)(?:_(?:Apple_silicon|Universal))?(?:[ -]?\(?\d+\)?)?\.xip$/;
export const XCODE_APP_DOWNLOAD_PATTERN = /^Xcode[^/]*\.app$/;
/** Apple's own signing chain, or its team's. */
export const APPLE_SIGNATURE_REQUIREMENT = '=anchor apple or (anchor apple generic and certificate leaf[subject.OU] = "59GAB85EFG")';
/** `xip` unpacks only into the current folder. */
export const XCODE_EXPAND_SCRIPT = 'cd "$1" && exec /usr/bin/xip --expand "$2"';
/** Shows macOS's own password window; Muggle never sees the password. */
export const ADMINISTRATOR_SCRIPT: readonly string[] = [
  "on run argv",
  "do shell script (item 1 of argv) with administrator privileges with prompt (item 2 of argv)",
  "end run",
];
export const ADMINISTRATOR_PROMPT = "Muggle needs your password to accept Apple's Xcode licence and finish installing Xcode.";

export const OPEN_EXECUTABLE = "/usr/bin/open";
export const SHELL_EXECUTABLE = "/bin/sh";
export const MOVE_EXECUTABLE = "/bin/mv";
export const CODESIGN_EXECUTABLE = "/usr/bin/codesign";
export const OSASCRIPT_EXECUTABLE = "/usr/bin/osascript";

export const XCODE_COMMAND_TIMEOUT_MS = 3_600_000;
export const XCODE_WAIT_POLL_MS = 5_000;
/** Three hours, for a slow connection. */
export const XCODE_WAIT_POLLS = 2_160;
export const DOWNLOAD_PAGE_OPENED = "Waiting for your download. Sign in with your Apple account on the page that opened:";
export const DOWNLOADS_UNREADABLE =
  "Muggle may not read your Downloads folder. When the download ends, open it, then move Xcode into Applications. Setup goes on by itself.";

export const TAR_EXECUTABLE = "/usr/bin/tar";
/** Files, folders and symbolic links; no hard links or devices. */
export const SAFE_ARCHIVE_ENTRY_PATTERN = /^[-dl]/;
/** An install in progress, named after the process building it. */
export const PARTIAL_TOOLCHAIN_PATTERN = /\.partial-(\d+)$/;

/**
 * `/bin/sh` rather than Python on the first line, because a path with spaces breaks there. The companion is named
 * outright: the client otherwise prefers a copy installed elsewhere, and its libraries must sit beside the real file.
 */
export const CLIENT_LAUNCHER_SCRIPT = `#!/bin/sh
driver_directory=$(CDPATH= cd -- "\${0%/*}" && pwd -P) || exit 1
unset IDB_COMPANION IDB_COMPANION_TLS
export IDB_COMPANION_PATH="$driver_directory/idb_companion"
exec "$driver_directory/../python/bin/python3" -I -m idb.cli.main "$@"
`;

export const DRIVER_COMMAND_TIMEOUT_MS = 300_000;
export const DOWNLOAD_TIMEOUT_MS = 1_800_000;
export const SIMULATOR_RUNTIME_TIMEOUT_MS = 7_200_000;
export const STUDIO_INSTALL_TIMEOUT_MS = 1_800_000;

/** Named outright so the download matches the only chip local runs support. */
export const SIMULATOR_RUNTIME_ARGS: readonly string[] = ["-downloadPlatform", "iOS", "-architectureVariant", "arm64"];

export const IOS_SETUP_STEP_TITLES: Readonly<Record<IosSetupStepId, string>> = {
  [IosSetupStepId.Machine]: "Mac",
  [IosSetupStepId.Xcode]: "Xcode",
  [IosSetupStepId.XcodeAgreements]: "Xcode licence and first launch",
  [IosSetupStepId.SimulatorRuntime]: "iOS simulator",
  [IosSetupStepId.Driver]: "Simulator driver",
  [IosSetupStepId.Studio]: "Muggle Studio",
  [IosSetupStepId.TemplateSimulator]: "Template simulator",
  [IosSetupStepId.Proof]: "Final check",
};

export const IOS_SETUP_STATE_LABELS: Readonly<Record<IosSetupStepState, string>> = {
  [IosSetupStepState.InPlace]: "in place",
  [IosSetupStepState.ToRun]: "to do",
  [IosSetupStepState.WaitingOnYou]: "needs you",
  [IosSetupStepState.Blocked]: "not possible",
};

export const IOS_SETUP_OUTCOME_LABELS: Readonly<Record<IosSetupStepOutcome, string>> = {
  [IosSetupStepOutcome.Done]: "done",
  [IosSetupStepOutcome.Skipped]: "in place",
  [IosSetupStepOutcome.WaitingOnYou]: "needs you",
  [IosSetupStepOutcome.Failed]: "failed",
  [IosSetupStepOutcome.NotRun]: "not run",
};

export const UNSUPPORTED_MACHINE_EXPLANATIONS: Readonly<Record<IosUnsupportedReason, string>> = {
  [IosUnsupportedReason.NotMac]: "iOS simulators run only on a Mac. Muggle AI's infrastructure can run iOS tests instead.",
  [IosUnsupportedReason.IntelMac]:
    "The simulator driver needs Apple silicon, and this Mac has an Intel chip. Muggle AI's infrastructure can run iOS tests instead.",
  [IosUnsupportedReason.MacOsTooOld]:
    "iOS testing needs macOS 15 or later. Update macOS, or use Muggle AI's infrastructure to run iOS tests.",
  [IosUnsupportedReason.MacOsVersionUnknown]: "The macOS version could not be read, so nothing was changed. Run this again.",
};

export const XCODE_PROBLEM_LABELS: Readonly<Record<XcodeProblem, string>> = {
  [XcodeProblem.TooOld]: "is too old",
  [XcodeProblem.NeedsNewerMacOs]: "needs a newer macOS",
  [XcodeProblem.Incomplete]: "is incomplete or still installing",
};

export const STUDIO_UPGRADE_ACTION = "The installed Studio cannot run iOS apps yet. Update Muggle with `muggle upgrade`.";

/** The steps an upgrade may run unasked; every other one downloads gigabytes or needs the user. */
export const REFRESHABLE_STEP_IDS: ReadonlySet<IosSetupStepId> = new Set([
  IosSetupStepId.Driver,
  IosSetupStepId.TemplateSimulator,
  IosSetupStepId.Proof,
]);
export const REFRESH_NEEDS_USER = `iOS testing on this Mac needs more than a driver update. Run \`${IOS_SETUP_COMMAND}\` to see what.`;
export const REFRESH_FAILED = `iOS testing was not updated. Run \`${IOS_SETUP_COMMAND}\` to try again.`;

export const CONFIRMATION_QUESTION = "Run these steps? [y/N] ";
export const CONFIRMATION_DECLINED = "Nothing changed.";
export const CONFIRMATION_NEEDS_TERMINAL = `\`${IOS_SETUP_COMMAND}\` confirms once before it installs anything. Run it in a terminal, or pass --yes after reading the plan (\`${IOS_SETUP_COMMAND} --dry-run\`).`;
