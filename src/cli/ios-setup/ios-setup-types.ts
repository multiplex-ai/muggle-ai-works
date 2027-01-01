/** Type definitions for `muggle ios-setup`. */

import type {
  IIosToolchainPins,
  IIosToolchainSystem,
  IosMachineReport,
  IXcodeInstall,
} from "../../../packages/mcps/src/shared/ios-toolchain/index.js";
import type { IIosLocalRunProofJob, IIosLocalRunProofResult } from "../../../packages/mcps/src/mcp/local/types/ios-local-run-types.js";
import type { CommandRunner, ConfirmationPrompter, PrintLine } from "../local-setup/local-setup-types.js";

/** Flags of `muggle ios-setup`. */
export interface IIosSetupOptions {
  /** Print the plan and change nothing. */
  dryRun?: boolean;
  /** Skip the one confirmation. */
  yes?: boolean;
  /** Print the plan or the report as JSON. */
  json?: boolean;
  /** Update the driver alone, and only where setup finished once. */
  refresh?: boolean;
}

/** The setup's steps, in run order. */
export enum IosSetupStepId {
  Machine = "machine",
  Xcode = "xcode",
  XcodeAgreements = "xcode-agreements",
  SimulatorRuntime = "simulator-runtime",
  Driver = "driver",
  Studio = "studio",
  TemplateSimulator = "template-simulator",
  Proof = "proof",
}

export enum IosSetupStepState {
  InPlace = "in-place",
  ToRun = "to-run",
  /** Only the user can do it. */
  WaitingOnYou = "waiting-on-you",
  /** This machine cannot go on. */
  Blocked = "blocked",
}

export enum IosSetupStepOutcome {
  Done = "done",
  Skipped = "skipped",
  WaitingOnYou = "waiting-on-you",
  Failed = "failed",
  NotRun = "not-run",
}

/** How a run of the setup ended. */
export enum IosSetupStatus {
  Complete = "complete",
  WaitingOnYou = "waiting-on-you",
  Failed = "failed",
}

/** Approximate unless the step downloads pinned files. */
export interface IIosSetupStepSize {
  downloadBytes: number;
  diskBytes: number;
}

export interface IIosPlannedStep {
  stepId: IosSetupStepId;
  title: string;
  state: IosSetupStepState;
  /** What the step found, will do, or asks of the user. */
  action: string;
  /** Present while the step still has something to download. */
  size?: IIosSetupStepSize;
}

export interface IIosSetupPlan {
  steps: IIosPlannedStep[];
  requiredDiskBytes: number;
  /** Absent when it could not be read. */
  freeDiskBytes?: number;
  /** The plan as printed, for a front-end to relay verbatim. */
  summaryLines: string[];
}

export interface IIosStepReport {
  stepId: IosSetupStepId;
  title: string;
  outcome: IosSetupStepOutcome;
  detail: string;
}

export interface IIosSetupReport {
  status: IosSetupStatus;
  plan: IIosSetupPlan;
  steps: IIosStepReport[];
  closingLine: string;
}

/** The Studio install, as setup uses it. */
export interface IIosSetupStudio {
  isInstalled: () => boolean;
  /** Whether the installed Studio can run an iOS app on this Mac. */
  canRunIos: () => Promise<boolean>;
  /** Installs the version this release of Muggle pins; throws when it does not finish. */
  install: () => Promise<void>;
}

/** Has Studio run a proof job; undefined when Studio ended without a result. */
export type IosProofLauncher = (job: IIosLocalRunProofJob) => Promise<IIosLocalRunProofResult | undefined>;

/** Saves a URL to a file; throws when the download does not finish. */
export type FileDownloader = (url: string, filePath: string) => Promise<void>;

/** What a found Xcode still lacks before it runs. */
export interface IXcodeAgreementNeeds {
  licence: boolean;
  firstLaunch: boolean;
}

/** One item in a folder. */
export interface IDownloadEntry {
  name: string;
  sizeBytes: number;
}

/** The folders the Xcode install works in. */
export interface IXcodeFiles {
  /** Undefined when macOS or the file system refuses. */
  listFiles: (directory: string) => IDownloadEntry[] | undefined;
  canWrite: (directory: string) => boolean;
  /** An empty folder to unpack into. */
  createStagingDirectory: () => string;
  removeDirectory: (directory: string) => void;
  /** Pauses between two looks at the Downloads folder. */
  wait: () => Promise<void>;
}

/** What the driver install touches outside the file system. */
export interface IDriverInstallTools {
  dataDirectory: string;
  pins: IIosToolchainPins;
  downloadFile: FileDownloader;
  runCommand: CommandRunner;
}

/** Everything the setup touches outside its own logic, injected so tests run nothing real. */
export interface IIosSetupDependencies {
  system: IIosToolchainSystem;
  pins: IIosToolchainPins;
  installDriver: () => Promise<void>;
  /** Runs the long installs, which stream their output. */
  runCommand: CommandRunner;
  readFreeDiskBytes: (directory: string) => Promise<number | undefined>;
  studio: IIosSetupStudio;
  xcodeFiles: IXcodeFiles;
  /** Tells the user what a running step waits for; never on stdout, which `--json` owns. */
  notify: PrintLine;
  launchProof: IosProofLauncher;
}

/** What every step reads while inspecting or running. */
export interface IIosSetupContext {
  dependencies: IIosSetupDependencies;
  machine: IosMachineReport;
  xcode?: IXcodeInstall;
}

export type IosStepPlan = Pick<IIosPlannedStep, "state" | "action" | "size">;

/** One setup step: how it reads whether its result is in place, and how it brings it about. */
export interface IIosSetupStep {
  stepId: IosSetupStepId;
  inspect: (context: IIosSetupContext) => Promise<IosStepPlan>;
  /** Returns what it did; throws when it could not. Absent when only the user can do the step. */
  run?: (context: IIosSetupContext) => Promise<string>;
}

export interface IPreparedIosSetup {
  plan: IIosSetupPlan;
  context: IIosSetupContext;
}

/** What the refresh after an upgrade touches. */
export interface IIosUpgradeRefreshTools {
  /** Runs the installed `muggle` and returns its exit code, null when it did not start. */
  runCli: (args: readonly string[]) => Promise<number | null>;
  warn: PrintLine;
}

/** One line for the status check. */
export interface IIosTestingStatus {
  isReady: boolean;
  description: string;
}

/** What the command reads from and writes to, injected so tests drive it without a terminal. */
export interface IIosSetupCommandIo {
  dependencies: IIosSetupDependencies;
  confirm: ConfirmationPrompter;
  isInteractive: boolean;
  print: PrintLine;
  printError: PrintLine;
}
