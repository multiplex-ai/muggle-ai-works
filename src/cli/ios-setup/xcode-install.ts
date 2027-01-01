/** Installs Xcode: the user signs in and downloads it from Apple, and setup does everything after. */

import * as path from "node:path";

import {
  compareAppleVersions,
  inspectXcodeApp,
  IosMachineState,
  MINIMUM_XCODE_VERSION,
  readIosMachineState,
  SYSTEM_APPLICATIONS_DIRECTORY,
  type IXcodeInstall,
} from "../../../packages/mcps/src/shared/ios-toolchain/index.js";

import { describeCommandExit } from "../local-setup/local-setup-steps.js";

import {
  APPLE_SIGNATURE_REQUIREMENT,
  CODESIGN_EXECUTABLE,
  DOWNLOAD_PAGE_OPENED,
  DOWNLOADS_UNREADABLE,
  FIRST_XCODE_FOR_LATEST_MACOS,
  MINIMUM_MACOS_FOR_LATEST_XCODE,
  MOVE_EXECUTABLE,
  OPEN_EXECUTABLE,
  SHELL_EXECUTABLE,
  XCODE_APP_DOWNLOAD_PATTERN,
  XCODE_ARCHIVE_PATTERN,
  XCODE_COMMAND_TIMEOUT_MS,
  XCODE_EXPAND_SCRIPT,
  XCODE_WAIT_POLLS,
} from "./ios-setup-constants.js";
import type { IDownloadEntry, IIosSetupContext, IIosSetupDependencies } from "./ios-setup-types.js";
import { buildXcodeDownloadUrl, describeXcodeChoice } from "./user-instructions.js";

async function runOrThrow(dependencies: IIosSetupDependencies, purpose: string, command: string, args: readonly string[]): Promise<void> {
  const outcome = await dependencies.runCommand({ command: command, args: args, timeoutMs: XCODE_COMMAND_TIMEOUT_MS });
  if (outcome.exitCode !== 0) {
    throw new Error(`${purpose} (${describeCommandExit(outcome)}).`);
  }
}

export function verifyAppleSignature(dependencies: IIosSetupDependencies, filePath: string): Promise<void> {
  return runOrThrow(dependencies, `${filePath} is not signed by Apple, so it was not used`, CODESIGN_EXECUTABLE, [
    "--verify",
    "-R",
    APPLE_SIGNATURE_REQUIREMENT,
    filePath,
  ]);
}

function canMacOsRun(xcodeVersion: string, macOsVersion: string): boolean {
  return (
    compareAppleVersions(xcodeVersion, MINIMUM_XCODE_VERSION) >= 0 &&
    (compareAppleVersions(macOsVersion, MINIMUM_MACOS_FOR_LATEST_XCODE) >= 0 ||
      compareAppleVersions(xcodeVersion, FIRST_XCODE_FOR_LATEST_MACOS) < 0)
  );
}

/** Newest first. Safari unpacks an archive by itself, so the app may be there instead. */
export function listXcodeDownloads(entries: readonly IDownloadEntry[], macOsVersion: string): IDownloadEntry[] {
  const archives = entries.flatMap((entry) => {
    const version = XCODE_ARCHIVE_PATTERN.exec(entry.name)?.[1];
    return version !== undefined && canMacOsRun(version, macOsVersion) ? [{ entry: entry, version: version }] : [];
  });
  return [
    ...entries.filter(({ name }) => XCODE_APP_DOWNLOAD_PATTERN.test(name)),
    ...archives.sort((first, second) => compareAppleVersions(second.version, first.version)).map(({ entry }) => entry),
  ];
}

/** A browser may create the file before it has all of it. */
function isFinished(entry: IDownloadEntry, entries: readonly IDownloadEntry[], previous: readonly IDownloadEntry[]): boolean {
  const isStable = previous.some(({ name, sizeBytes }) => name === entry.name && sizeBytes === entry.sizeBytes);
  return entry.sizeBytes > 0 && isStable && !entries.some(({ name }) => name === `${entry.name}.part`);
}

async function moveIntoApplications({ dependencies, machine }: IIosSetupContext, appPath: string): Promise<void> {
  const { system, xcodeFiles } = dependencies;
  const macOsVersion = machine.state === IosMachineState.CannotRun ? "" : machine.macOsVersion;
  const xcode = await inspectXcodeApp(system, appPath, macOsVersion);
  if (xcode === undefined || "problem" in xcode) {
    throw new Error(`The downloaded Xcode${xcode?.version ? ` ${xcode.version}` : ""} cannot be used here. ${describeXcodeChoice(macOsVersion)}`);
  }
  await verifyAppleSignature(dependencies, appPath);

  const directory = xcodeFiles.canWrite(SYSTEM_APPLICATIONS_DIRECTORY)
    ? SYSTEM_APPLICATIONS_DIRECTORY
    : path.posix.join(system.homeDirectory, "Applications");
  const taken = system.listDirectory(directory);
  const name = ["Xcode.app", `Xcode_${xcode.version}.app`].find((candidate) => !taken.includes(candidate));
  if (name === undefined) {
    throw new Error(`${directory} already holds an Xcode_${xcode.version}.app that cannot be used. Remove it, then run this again.`);
  }
  await runOrThrow(dependencies, `Xcode could not be moved into ${directory}`, MOVE_EXECUTABLE, [
    "-n",
    appPath,
    path.posix.join(directory, name),
  ]);
}

async function installDownload(context: IIosSetupContext, downloadPath: string): Promise<void> {
  const { xcodeFiles, notify } = context.dependencies;
  if (downloadPath.endsWith(".app")) {
    notify("Checking Apple's signature, then moving Xcode into Applications.");
    await moveIntoApplications(context, downloadPath);
    return;
  }
  notify(`Found ${path.posix.basename(downloadPath)}. Unpacking it and checking Apple's signature; this takes several minutes.`);
  const stagingDirectory = xcodeFiles.createStagingDirectory();
  try {
    await runOrThrow(context.dependencies, `${downloadPath} could not be unpacked. Delete it and download it again`, SHELL_EXECUTABLE, [
      "-c",
      XCODE_EXPAND_SCRIPT,
      "sh",
      stagingDirectory,
      downloadPath,
    ]);
    const appName = xcodeFiles.listFiles(stagingDirectory)?.find(({ name }) => XCODE_APP_DOWNLOAD_PATTERN.test(name))?.name;
    if (appName === undefined) {
      throw new Error(`${downloadPath} holds no Xcode.`);
    }
    await moveIntoApplications(context, path.posix.join(stagingDirectory, appName));
  } finally {
    xcodeFiles.removeDirectory(stagingDirectory);
  }
}

/** Reads the machine again into the context, so later steps see an Xcode that has just arrived. */
async function findInstalledXcode(context: IIosSetupContext): Promise<IXcodeInstall | undefined> {
  const { system, pins } = context.dependencies;
  context.machine = await readIosMachineState(system, pins);
  if (context.machine.state === IosMachineState.NeedsSetup) {
    context.xcode = context.machine.xcodeSearch.install;
  }
  return context.xcode;
}

/** Waits for the user's download, or for an Xcode they put in Applications themselves. */
export async function installXcode(context: IIosSetupContext, macOsVersion: string): Promise<string> {
  const { dependencies } = context;
  const { system, xcodeFiles, notify } = dependencies;
  const downloadsDirectory = path.posix.join(system.homeDirectory, "Downloads");
  let previous: readonly IDownloadEntry[] = [];
  let isPageOpen = false;

  for (let poll = 0; poll < XCODE_WAIT_POLLS; poll++) {
    const installed = await findInstalledXcode(context);
    if (installed) {
      return `Xcode ${installed.version} is at ${installed.appPath}.`;
    }
    const entries = xcodeFiles.listFiles(downloadsDirectory);
    const downloads = listXcodeDownloads(entries ?? [], macOsVersion);
    const finished = downloads.find((entry) => isFinished(entry, entries ?? [], previous));
    if (finished) {
      await installDownload(context, path.posix.join(downloadsDirectory, finished.name));
      const moved = await findInstalledXcode(context);
      if (!moved) {
        throw new Error("Xcode was moved into Applications, but it is not complete.");
      }
      return `Xcode ${moved.version} is at ${moved.appPath}. You can delete the download.`;
    }
    if (!isPageOpen && downloads.length === 0) {
      const url = buildXcodeDownloadUrl(macOsVersion);
      await dependencies.runCommand({ command: OPEN_EXECUTABLE, args: [url], timeoutMs: XCODE_COMMAND_TIMEOUT_MS });
      notify(`${DOWNLOAD_PAGE_OPENED} ${url}\n${describeXcodeChoice(macOsVersion)}`);
      if (entries === undefined) {
        notify(DOWNLOADS_UNREADABLE);
      }
      isPageOpen = true;
    }
    previous = entries ?? [];
    await xcodeFiles.wait();
  }
  throw new Error("No Xcode download arrived.");
}
