/** `muggle ios-setup`: take this Mac to running iOS tests locally. Plan, confirm once, then run what is missing. */

import { askConfirmationInTerminal } from "../local-setup/local-setup-command.js";

import { CONFIRMATION_DECLINED, CONFIRMATION_NEEDS_TERMINAL, CONFIRMATION_QUESTION } from "./ios-setup-constants.js";
import { createIosSetupDependencies } from "./ios-setup-dependencies.js";
import { findNextStep, createStepPrinter, prepareIosSetup, runIosSetup } from "./ios-setup-plan.js";
import { refreshIosSetup } from "./ios-setup-refresh.js";
import { IosSetupStatus, IosSetupStepState, type IIosSetupCommandIo, type IIosSetupOptions } from "./ios-setup-types.js";

/** Returns the exit code; stopping for the user is not a failure. */
export async function executeIosSetupCommand(options: IIosSetupOptions, io: IIosSetupCommandIo): Promise<number> {
  const prepared = await prepareIosSetup(io.dependencies);
  if (options.dryRun && options.json) {
    io.print(JSON.stringify(prepared.plan, null, 2));
    return 0;
  }
  if (!options.json) {
    prepared.plan.summaryLines.forEach((line) => io.print(line));
  }
  if (options.dryRun) {
    return 0;
  }

  const willChangeMachine = findNextStep(prepared.plan)?.state === IosSetupStepState.ToRun;
  if (willChangeMachine && !options.yes) {
    if (!io.isInteractive) {
      io.printError(CONFIRMATION_NEEDS_TERMINAL);
      return 1;
    }
    if (!(await io.confirm(CONFIRMATION_QUESTION))) {
      io.print(CONFIRMATION_DECLINED);
      return 0;
    }
  }

  // With nothing to run, the plan above already says everything the step reports would.
  const printsSteps = willChangeMachine && !options.json;
  const report = await runIosSetup(prepared, printsSteps ? createStepPrinter(io.print) : undefined);
  io.print(options.json ? JSON.stringify(report, null, 2) : report.closingLine);
  return report.status === IosSetupStatus.Failed ? 1 : 0;
}

export function createTerminalIo(): IIosSetupCommandIo {
  return {
    dependencies: createIosSetupDependencies(),
    confirm: askConfirmationInTerminal,
    isInteractive: process.stdin.isTTY === true,
    print: (line) => console.log(line),
    printError: (line) => console.error(line),
  };
}

export async function iosSetupCommand(options: IIosSetupOptions): Promise<void> {
  const io = createTerminalIo();
  process.exitCode = options.refresh ? await refreshIosSetup(io) : await executeIosSetupCommand(options, io);
}
