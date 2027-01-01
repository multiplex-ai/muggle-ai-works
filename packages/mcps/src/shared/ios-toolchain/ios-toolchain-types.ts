/** Type definitions for running iOS tests on this machine. */

/** Whether this machine can run an iOS test. */
export enum IosMachineState {
  /** No setup would make it possible here. */
  CannotRun = "cannot-run",
  /** Possible here once what is missing is in place. */
  NeedsSetup = "needs-setup",
  Ready = "ready",
}

/** Why a machine can never run the iOS simulator and its driver. */
export enum IosUnsupportedReason {
  NotMac = "not-mac",
  IntelMac = "intel-mac",
  MacOsTooOld = "macos-too-old",
  /** The version could not be read, so nothing is known about the machine's support. */
  MacOsVersionUnknown = "macos-version-unknown",
}

/** One thing that must be in place before an iOS test can run, in setup order. */
export enum IosSetupRequirement {
  Xcode = "xcode",
  XcodeLicence = "xcode-licence",
  XcodeFirstLaunch = "xcode-first-launch",
  SimulatorRuntime = "simulator-runtime",
  Driver = "driver",
  /** The simulator every run clones. */
  TemplateSimulator = "template-simulator",
  /** Setup has finished with the current pins. */
  SetupProof = "setup-proof",
}

/** Why an installed Xcode cannot be used. */
export enum XcodeProblem {
  TooOld = "too-old",
  NeedsNewerMacOs = "needs-newer-macos",
  /** Still unpacking or damaged: its version or its command-line programs are absent. */
  Incomplete = "incomplete",
}

/** State of the record that setup finished. */
export enum IosSetupMarkerStatus {
  Missing = "missing",
  /** Setup finished with different pins. */
  Stale = "stale",
  Current = "current",
}

/** One file setup downloads, fixed by its hash. */
export interface IPinnedDownload {
  name: string;
  version: string;
  sourceUrl: string;
  /** Lowercase hex. */
  sha256: string;
  sizeBytes: number;
}

/** Everything setup downloads into Muggle's folder. */
export interface IIosToolchainPins {
  companion: IPinnedDownload;
  python: IPinnedDownload;
  client: IPinnedDownload;
  /** The client's full dependency set, so installing it resolves nothing from the network. */
  clientDependencies: readonly IPinnedDownload[];
}

/** Where each tool sits inside one toolchain directory. */
export interface IIosToolchainLayout {
  /** The one folder Studio is given: it holds both `idb` and `idb_companion`. */
  driverDirectory: string;
  companionExecutable: string;
  /** A script that runs the client in the private Python. */
  clientExecutable: string;
  /** Created by unpacking the Python archive into the toolchain directory. */
  pythonDirectory: string;
  pythonExecutable: string;
}

/** Where Muggle keeps its iOS tools. */
export interface IIosToolchainPaths extends IIosToolchainLayout {
  rootDirectory: string;
  setupMarkerFile: string;
  /** Holds one pin set, so a refresh never overwrites tools that work. */
  toolchainDirectory: string;
}

/** The record written once setup's proof passes. */
export interface IIosSetupMarker {
  pinsFingerprint: string;
  completedAt: string;
}

/** An Xcode this machine can use. */
export interface IXcodeInstall {
  appPath: string;
  /** Value for `DEVELOPER_DIR`. */
  developerDirectory: string;
  version: string;
}

/** An installed Xcode this machine cannot use. */
export interface IRejectedXcode {
  appPath: string;
  version?: string;
  problem: XcodeProblem;
}

/** Every Xcode found, and the one to use. */
export interface IXcodeSearch {
  install?: IXcodeInstall;
  rejected: IRejectedXcode[];
  /** The system's developer tools are the Command Line Tools, which have no simulator. */
  isCommandLineToolsSelected: boolean;
}

export interface IIosCannotRunReport {
  state: IosMachineState.CannotRun;
  reason: IosUnsupportedReason;
  macOsVersion?: string;
}

export interface IIosNeedsSetupReport {
  state: IosMachineState.NeedsSetup;
  macOsVersion: string;
  /** In setup order; includes what cannot be checked until Xcode is in place. */
  missing: IosSetupRequirement[];
  xcodeSearch: IXcodeSearch;
  markerStatus: IosSetupMarkerStatus;
}

export interface IIosReadyReport {
  state: IosMachineState.Ready;
  macOsVersion: string;
  xcode: IXcodeInstall;
  templateSimulatorUdid: string;
  paths: IIosToolchainPaths;
}

export type IosMachineReport = IIosCannotRunReport | IIosNeedsSetupReport | IIosReadyReport;

/** One external command to run. */
export interface IIosToolchainCommand {
  command: string;
  args: readonly string[];
  /** Added to this process's environment. */
  env?: Record<string, string>;
}

export interface IIosToolchainCommandResult {
  /** Null when the process never started or was killed. */
  exitCode: number | null;
  stdout: string;
}

/** The fields read from `simctl list runtimes -j`. */
export interface ISimulatorRuntimeList {
  runtimes: ISimulatorRuntime[];
}

export interface ISimulatorRuntime {
  identifier: string;
  isAvailable: boolean;
  version: string;
  supportedDeviceTypes?: ISimulatorDeviceType[];
}

export interface ISimulatorDeviceType {
  name: string;
  identifier: string;
  productFamily: string;
}

/** The fields read from `simctl list devices -j`, keyed by runtime identifier. */
export interface ISimulatorDeviceList {
  devices: Record<string, { name: string; udid: string; isAvailable: boolean }[]>;
}

/** The machine as the iOS checks see it, injected so tests run on any OS. */
export interface IIosToolchainSystem {
  platform: NodeJS.Platform;
  architecture: string;
  homeDirectory: string;
  /** Muggle's own data directory. */
  dataDirectory: string;
  /** Never throws. */
  runCommand: (request: IIosToolchainCommand) => Promise<IIosToolchainCommandResult>;
  pathExists: (absolutePath: string) => boolean;
  /** Entry names; empty when the directory cannot be read. */
  listDirectory: (directory: string) => string[];
  /** Null when the file cannot be read. */
  readTextFile: (filePath: string) => string | null;
  /** Creates missing parent directories. */
  writeTextFile: (filePath: string, contents: string) => void;
  /** Does nothing when the file is absent. */
  removeFile: (filePath: string) => void;
}
