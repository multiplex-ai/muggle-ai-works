/**
 * `muggle local setup` — take this machine to Claude Code and Studio both running on a local model
 * chosen for it: plan, confirm once, then run every step not yet in place.
 */

import { createInterface } from "node:readline/promises";

import {
  CONFIRMATION_DECLINED,
  CONFIRMATION_NEEDS_TERMINAL,
  CONFIRMATION_QUESTION,
} from "./local-setup-constants.js";
import { createLocalSetupDependencies } from "./local-setup-dependencies.js";
import { formatStepReport, hasChangesToMake, prepareLocalSetup, runLocalSetup } from "./local-setup-plan.js";
import type { ILocalSetupCommandIo, ILocalSetupOptions, IPreparedLocalSetup } from "./local-setup-types.js";

export async function askConfirmationInTerminal(question: string): Promise<boolean> {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return /^y(es)?$/i.test((await terminal.question(question)).trim());
  } finally {
    terminal.close();
  }
}

function printJson(io: ILocalSetupCommandIo, document: unknown): void {
  io.print(JSON.stringify(document, null, 2));
}

async function prepareOrReport(options: ILocalSetupOptions, io: ILocalSetupCommandIo): Promise<IPreparedLocalSetup | undefined> {
  try {
    return await prepareLocalSetup(options, io.dependencies);
  } catch (error) {
    io.printError(error instanceof Error ? error.message : String(error));
    return undefined;
  }
}

/**
 * Run the command against the given machine and terminal.
 * @param options - The command's flags.
 * @param io - Dependencies, the confirmation, and output sinks.
 * @returns The exit code: 0 when the plan printed or every step is in place, 1 otherwise.
 */
export async function executeLocalSetupCommand(options: ILocalSetupOptions, io: ILocalSetupCommandIo): Promise<number> {
  const prepared = await prepareOrReport(options, io);
  if (!prepared) {
    return 1;
  }
  const plan = prepared.plan;
  const exitCodeWithoutModel = options.dryRun ? 0 : 1;

  if (options.json && (options.dryRun || !prepared.context)) {
    printJson(io, plan);
    return prepared.context ? 0 : exitCodeWithoutModel;
  }
  if (!options.json) {
    plan.summaryLines.forEach((planLine) => io.print(planLine));
  }
  if (!prepared.context) {
    return exitCodeWithoutModel;
  }
  if (options.dryRun) {
    return 0;
  }

  if (hasChangesToMake(plan) && !options.yes) {
    if (!io.isInteractive) {
      io.printError(CONFIRMATION_NEEDS_TERMINAL);
      return 1;
    }
    if (!(await io.confirm(CONFIRMATION_QUESTION))) {
      io.print(CONFIRMATION_DECLINED);
      return 0;
    }
  }

  const report = await runLocalSetup(
    prepared,
    options.json ? undefined : (stepReport, stepIndex) => io.print(formatStepReport(stepReport, stepIndex)),
  );
  if (options.json) {
    printJson(io, report);
  } else {
    io.print(report.closingLine);
  }
  return report.isComplete ? 0 : 1;
}

/**
 * Execute `muggle local setup`.
 * @param options - Command options.
 */
export async function localSetupCommand(options: ILocalSetupOptions): Promise<void> {
  process.exitCode = await executeLocalSetupCommand(options, {
    dependencies: createLocalSetupDependencies(),
    confirm: askConfirmationInTerminal,
    isInteractive: process.stdin.isTTY === true,
    print: (line) => console.log(line),
    printError: (line) => console.error(line),
  });
}
