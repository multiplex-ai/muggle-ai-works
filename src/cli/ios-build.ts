/** `muggle ios-build` CLI handler: builds an iOS app for the simulator. */

import { statSync } from "node:fs";

import {
  buildIosApp,
  IosBuildOutcome,
  type IIosBuildPlan,
  type IosBuildResult,
} from "../../packages/mcps/src/shared/ios-build/index.js";
import { IosMachineState } from "../../packages/mcps/src/shared/ios-toolchain/index.js";
import { IOS_APP_PROBLEM_TEXT, IOS_BUILD_COMMAND_PROBLEM_TEXT, IOS_BUILD_EXIT_CODES } from "./ios-build-constants.js";
import type { IosBuildFlags } from "./ios-build-types.js";

function renderPlan(plan: IIosBuildPlan): string[] {
  return [
    `  Command: ${plan.command}`,
    `  Runs in: ${plan.workingDirectory}`,
    ...(plan.appPath ? [`  App: ${plan.appPath}`] : []),
  ];
}

export function renderIosBuildSummary(result: IosBuildResult): string {
  switch (result.outcome) {
    case IosBuildOutcome.Built:
      return [`Built ${result.bundleIdentifier}: ${result.appPath}`, ...renderPlan(result.plan)].join("\n");
    case IosBuildOutcome.BuildFailed:
      return [
        result.isTimedOut ? "The build ran out of time. No test ran." : `The build failed (exit code ${result.exitCode}). No test ran.`,
        ...renderPlan(result.plan),
        `  Log: ${result.logFile}`,
        "",
        result.logTail,
      ].join("\n");
    case IosBuildOutcome.AppRejected:
      return [
        `The command finished, but ${IOS_APP_PROBLEM_TEXT[result.problem]} No test ran.`,
        ...result.appPaths.map((appPath) => `  Found: ${appPath}`),
        ...renderPlan(result.plan),
        `  Log: ${result.logFile}`,
      ].join("\n");
    case IosBuildOutcome.NeedsApproval:
      return [
        "This command has not been run before. Check it first:",
        ...renderPlan(result.plan),
        `To run it, repeat this command with --approve ${result.plan.fingerprint}`,
      ].join("\n");
    case IosBuildOutcome.NeedsCommand:
      return "No build command is known for this app. Pass one with --command; have it write the app under $MUGGLE_IOS_BUILD_DIR.";
    case IosBuildOutcome.CommandRejected:
      return `The build command was not accepted: ${IOS_BUILD_COMMAND_PROBLEM_TEXT[result.problem]}`;
    case IosBuildOutcome.XcodeNotReady:
      return result.machine.state === IosMachineState.CannotRun
        ? "An iOS app can be built only on a Mac with Apple silicon, running macOS 15 or later."
        : "Xcode is not ready on this Mac. Finish iOS setup first.";
    case IosBuildOutcome.Cancelled:
      return "The build was cancelled.";
  }
}

export async function iosBuildCommand(flags: IosBuildFlags): Promise<void> {
  const appDirectory = flags.appDir ?? process.cwd();
  if (!statSync(appDirectory, { throwIfNoEntry: false })?.isDirectory()) {
    process.stderr.write(`No such folder: ${appDirectory}\n`);
    process.exitCode = IOS_BUILD_EXIT_CODES[IosBuildOutcome.CommandRejected];
    return;
  }
  const cancellation = new globalThis.AbortController();
  const cancel = (): void => cancellation.abort();
  process.once("SIGINT", cancel);
  process.once("SIGTERM", cancel);
  try {
    const result = await buildIosApp({
      appDirectory: appDirectory,
      command: flags.command,
      appPath: flags.appPath,
      approvedFingerprint: flags.approve,
      cancellationSignal: cancellation.signal,
    });
    process.stdout.write(`${flags.json ? JSON.stringify(result, null, 2) : renderIosBuildSummary(result)}\n`);
    process.exitCode = IOS_BUILD_EXIT_CODES[result.outcome];
  } finally {
    process.off("SIGINT", cancel);
    process.off("SIGTERM", cancel);
  }
}
