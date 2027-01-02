/** Type definitions for building the user's iOS app for the simulator. */

import type { GitCommandRunner } from "../checkout-freshness-types.js";
import type { IIosToolchainSystem, IosMachineReport } from "../ios-toolchain/index.js";

export enum IosBuildOutcome {
  Built = "built",
  /** The command failed or ran out of time. No test ran. */
  BuildFailed = "build-failed",
  /** The command succeeded but left no app the simulator can run. No test ran. */
  AppRejected = "app-rejected",
  /** Nothing ran: the user has not seen this command yet. */
  NeedsApproval = "needs-approval",
  /** Nothing ran: no command is remembered and none can be suggested. */
  NeedsCommand = "needs-command",
  /** Nothing ran: the command or app path cannot be accepted as written. */
  CommandRejected = "command-rejected",
  /** Nothing ran: this machine has no Xcode that is ready to build. */
  XcodeNotReady = "xcode-not-ready",
  Cancelled = "cancelled",
}

export enum IosBuildCommandSource {
  Supplied = "supplied",
  /** Proven by an earlier build of this app. */
  Remembered = "remembered",
  /** Worked out from the Xcode project. */
  Suggested = "suggested",
}

export enum IosBuildCommandProblem {
  Empty = "empty",
  /** Control or formatting characters could make the command read differently from what runs. */
  HiddenCharacters = "hidden-characters",
  /** It names this checkout, so another worktree would build the wrong code. */
  CheckoutPath = "checkout-path",
  AbsoluteAppPath = "absolute-app-path",
}

export enum IosAppProblem {
  Missing = "missing",
  Several = "several",
  DeviceBuild = "device-build",
  UnknownPlatform = "unknown-platform",
  /** Its identifier or its program is absent. */
  Incomplete = "incomplete",
  /** It was there before the build, so the command may not be what makes it. */
  NotRebuilt = "not-rebuilt",
}

export enum IosBuildCommandStatus {
  Proven = "proven",
  /** It last succeeded without producing an app, so its next build proves it from scratch. */
  Stale = "stale",
}

export interface IIosBuildRequest {
  /** Directory of the app to build; the command runs here. */
  appDirectory: string;
  /** Overrides the remembered or suggested command. */
  command?: string;
  /** Where the command leaves the app, relative to `appDirectory` or under `$MUGGLE_IOS_BUILD_DIR`. */
  appPath?: string;
  /** The fingerprint of the plan the user was shown and accepted. */
  approvedFingerprint?: string;
  cancellationSignal?: AbortSignal;
}

/** Exactly what would run. */
export interface IIosBuildPlan {
  command: string;
  workingDirectory: string;
  appPath?: string;
  source: IosBuildCommandSource;
  /** Changes with the command, the app path, the app or the repository. */
  fingerprint: string;
}

export interface IIosBuiltResult {
  outcome: IosBuildOutcome.Built;
  plan: IIosBuildPlan;
  /** Absolute path of the simulator app. */
  appPath: string;
  bundleIdentifier: string;
  logFile: string;
}

export interface IIosBuildFailedResult {
  outcome: IosBuildOutcome.BuildFailed;
  plan: IIosBuildPlan;
  /** Null when the command never started or was stopped. */
  exitCode: number | null;
  isTimedOut: boolean;
  logFile: string;
  logTail: string;
}

export interface IIosAppRejectedResult {
  outcome: IosBuildOutcome.AppRejected;
  plan: IIosBuildPlan;
  problem: IosAppProblem;
  appPaths: string[];
  logFile: string;
}

export type IosBuildResult =
  | IIosBuiltResult
  | IIosBuildFailedResult
  | IIosAppRejectedResult
  | { outcome: IosBuildOutcome.NeedsApproval; plan: IIosBuildPlan }
  | { outcome: IosBuildOutcome.NeedsCommand }
  | { outcome: IosBuildOutcome.CommandRejected; problem: IosBuildCommandProblem }
  | { outcome: IosBuildOutcome.XcodeNotReady; machine: IosMachineReport }
  | { outcome: IosBuildOutcome.Cancelled; plan: IIosBuildPlan };

/** The app being built, named so every worktree of its repository agrees. */
export interface IIosBuildTarget {
  appDirectory: string;
  checkoutRoot: string;
  /** The repository's shared git directory, or the app directory outside git. */
  repositoryKey: string;
  /** With forward slashes; empty at the checkout's root. */
  relativeAppDirectory: string;
}

/** The record kept for one app of one repository. */
export interface IIosBuildCommandRecord {
  command: string;
  appPath?: string;
  fingerprint: string;
  status: IosBuildCommandStatus;
}

export interface IIosAppInspection {
  bundleIdentifier?: string;
  problem?: IosAppProblem;
}

export interface IIosAppSearch {
  appPaths: string[];
  bundleIdentifier?: string;
  problem?: IosAppProblem;
}

export interface IIosBuildProcessRequest {
  command: string;
  workingDirectory: string;
  developerDirectory: string;
  buildDirectory: string;
  logFile: string;
  timeoutMs: number;
  cancellationSignal?: AbortSignal;
}

export interface IIosBuildProcessResult {
  exitCode: number | null;
  isTimedOut: boolean;
  isCancelled: boolean;
}

export interface IIosBuildDependencies {
  system: IIosToolchainSystem;
  runGit: GitCommandRunner;
  /** Never throws. */
  runBuildProcess: (request: IIosBuildProcessRequest) => Promise<IIosBuildProcessResult>;
}
