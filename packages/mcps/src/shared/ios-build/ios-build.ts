/** Builds the user's iOS app for the simulator with a command the user has seen. */

import * as fs from "node:fs";
import * as path from "node:path";

import { runGitCommand } from "../git-command-runner.js";
import {
  createIosToolchainSystem,
  IosMachineState,
  readIosMachineState,
  type IIosToolchainSystem,
  type IosMachineReport,
  type IXcodeInstall,
} from "../ios-toolchain/index.js";
import { findBuiltApp, readAppChangeTime } from "./ios-app-inspector.js";
import { readIosBuildCommand, writeIosBuildCommand } from "./ios-build-command-store.js";
import {
  HIDDEN_CHARACTERS_PATTERN,
  IOS_BUILD_DIRECTORY_PREFIX,
  IOS_BUILD_LOG_TAIL_BYTES,
  IOS_BUILD_LOG_TAIL_LINES,
  IOS_BUILD_REQUIREMENTS,
  IOS_BUILD_TIMEOUT_MS,
} from "./ios-build-constants.js";
import { runIosBuildProcess } from "./ios-build-process.js";
import { suggestIosBuildCommand } from "./ios-build-suggestion.js";
import { computeIosBuildFingerprint, getIosBuildDirectory, resolveIosBuildTarget } from "./ios-build-target.js";
import {
  IosAppProblem,
  IosBuildCommandProblem,
  IosBuildCommandSource,
  IosBuildCommandStatus,
  IosBuildOutcome,
  type IIosBuildCommandRecord,
  type IIosBuildDependencies,
  type IIosBuildPlan,
  type IIosBuildRequest,
  type IIosBuildTarget,
  type IosBuildResult,
} from "./ios-build-types.js";

function createDefaultDependencies(): IIosBuildDependencies {
  return { system: createIosToolchainSystem(), runGit: runGitCommand, runBuildProcess: runIosBuildProcess };
}

function findXcodeForBuild(machine: IosMachineReport): IXcodeInstall | undefined {
  switch (machine.state) {
    case IosMachineState.Ready:
      return machine.xcode;
    case IosMachineState.NeedsSetup:
      return machine.missing.some((requirement) => IOS_BUILD_REQUIREMENTS.includes(requirement))
        ? undefined
        : machine.xcodeSearch.install;
    case IosMachineState.CannotRun:
      return undefined;
  }
}

function resolvePlan(
  request: IIosBuildRequest,
  target: IIosBuildTarget,
  system: IIosToolchainSystem,
  record: IIosBuildCommandRecord | undefined,
): IIosBuildPlan | undefined {
  const command = request.command ?? record?.command ?? suggestIosBuildCommand(system, target.appDirectory);
  if (command === undefined) {
    return undefined;
  }
  const appPath = request.appPath ?? (request.command === undefined ? record?.appPath : undefined);
  const fingerprint = computeIosBuildFingerprint(target, command, appPath);
  const unprovenSource =
    request.command === undefined && record === undefined ? IosBuildCommandSource.Suggested : IosBuildCommandSource.Supplied;
  return {
    command: command,
    workingDirectory: target.appDirectory,
    appPath: appPath,
    source: record?.fingerprint === fingerprint ? IosBuildCommandSource.Remembered : unprovenSource,
    fingerprint: fingerprint,
  };
}

function findCommandProblem(plan: IIosBuildPlan, target: IIosBuildTarget): IosBuildCommandProblem | undefined {
  if (plan.command.trim() === "") {
    return IosBuildCommandProblem.Empty;
  }
  if (HIDDEN_CHARACTERS_PATTERN.test(plan.command + (plan.appPath ?? ""))) {
    return IosBuildCommandProblem.HiddenCharacters;
  }
  if (plan.command.includes(target.checkoutRoot)) {
    return IosBuildCommandProblem.CheckoutPath;
  }
  return plan.appPath !== undefined && path.isAbsolute(plan.appPath) ? IosBuildCommandProblem.AbsoluteAppPath : undefined;
}

function resolveAppPath(plan: IIosBuildPlan, buildDirectory: string): string | undefined {
  return plan.appPath?.startsWith(IOS_BUILD_DIRECTORY_PREFIX)
    ? path.join(buildDirectory, plan.appPath.slice(IOS_BUILD_DIRECTORY_PREFIX.length))
    : plan.appPath && path.join(plan.workingDirectory, plan.appPath);
}

function readLogTail(logFile: string): string {
  const log = fs.existsSync(logFile) ? fs.readFileSync(logFile) : Buffer.alloc(0);
  return log.subarray(-IOS_BUILD_LOG_TAIL_BYTES).toString("utf-8").trimEnd().split("\n").slice(-IOS_BUILD_LOG_TAIL_LINES).join("\n");
}

async function runPlan(
  request: IIosBuildRequest,
  plan: IIosBuildPlan,
  target: IIosBuildTarget,
  xcode: IXcodeInstall,
  record: IIosBuildCommandRecord | undefined,
  dependencies: IIosBuildDependencies,
): Promise<IosBuildResult> {
  const { system } = dependencies;
  const isRemembered = plan.source === IosBuildCommandSource.Remembered;
  const isProven = isRemembered && record?.status === IosBuildCommandStatus.Proven;
  const buildDirectory = getIosBuildDirectory(system.dataDirectory, target);
  const logFile = `${buildDirectory}.log`;
  const namedAppPath = resolveAppPath(plan, buildDirectory);
  if (!isProven) {
    // An app left by another command would pass for this one's.
    fs.rmSync(buildDirectory, { recursive: true, force: true });
  }
  fs.mkdirSync(buildDirectory, { recursive: true });
  const changeTimeBefore = namedAppPath && readAppChangeTime(namedAppPath);

  const processResult = await dependencies.runBuildProcess({
    command: plan.command,
    workingDirectory: plan.workingDirectory,
    developerDirectory: xcode.developerDirectory,
    buildDirectory: buildDirectory,
    logFile: logFile,
    timeoutMs: IOS_BUILD_TIMEOUT_MS,
    cancellationSignal: request.cancellationSignal,
  });
  if (processResult.isCancelled) {
    return { outcome: IosBuildOutcome.Cancelled, plan: plan };
  }
  if (processResult.exitCode !== 0) {
    return {
      outcome: IosBuildOutcome.BuildFailed,
      plan: plan,
      exitCode: processResult.exitCode,
      isTimedOut: processResult.isTimedOut,
      logFile: logFile,
      logTail: readLogTail(logFile),
    };
  }

  const { appPaths, bundleIdentifier, problem } = await findBuiltApp(system, buildDirectory, namedAppPath);
  const isLeftover =
    !isProven && namedAppPath !== undefined && changeTimeBefore !== undefined && readAppChangeTime(namedAppPath) === changeTimeBefore;
  const appProblem = problem ?? (isLeftover ? IosAppProblem.NotRebuilt : undefined);
  if (appProblem !== undefined || bundleIdentifier === undefined) {
    if (isRemembered) {
      writeIosBuildCommand(system, target, plan, IosBuildCommandStatus.Stale);
    }
    return {
      outcome: IosBuildOutcome.AppRejected,
      plan: plan,
      problem: appProblem ?? IosAppProblem.Incomplete,
      appPaths: appPaths,
      logFile: logFile,
    };
  }
  if (!isProven) {
    writeIosBuildCommand(system, target, plan, IosBuildCommandStatus.Proven);
  }
  return {
    outcome: IosBuildOutcome.Built,
    plan: plan,
    appPath: appPaths[0],
    bundleIdentifier: bundleIdentifier,
    logFile: logFile,
  };
}

/** Runs only a command remembered for this app or approved by its fingerprint. */
export async function buildIosApp(
  request: IIosBuildRequest,
  dependencies: IIosBuildDependencies = createDefaultDependencies(),
): Promise<IosBuildResult> {
  const { system } = dependencies;
  const machine = await readIosMachineState(system);
  const xcode = findXcodeForBuild(machine);
  if (xcode === undefined) {
    return { outcome: IosBuildOutcome.XcodeNotReady, machine: machine };
  }

  const target = await resolveIosBuildTarget(request.appDirectory, dependencies.runGit);
  const record = readIosBuildCommand(system, target);
  const plan = resolvePlan(request, target, system, record);
  if (plan === undefined) {
    return { outcome: IosBuildOutcome.NeedsCommand };
  }
  const commandProblem = findCommandProblem(plan, target);
  if (commandProblem !== undefined) {
    return { outcome: IosBuildOutcome.CommandRejected, problem: commandProblem };
  }
  if (plan.source !== IosBuildCommandSource.Remembered && request.approvedFingerprint !== plan.fingerprint) {
    return { outcome: IosBuildOutcome.NeedsApproval, plan: plan };
  }
  return runPlan(request, plan, target, xcode, record, dependencies);
}
