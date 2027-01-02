/** Builds the plan `muggle ios-setup` shows before it changes anything, and runs it. */

import {
  invalidateIosSetupMarker,
  IosMachineState,
  readIosMachineState,
  type IosMachineReport,
  type IXcodeInstall,
} from "../../../packages/mcps/src/shared/ios-toolchain/index.js";

import type { PrintLine } from "../local-setup/local-setup-types.js";

import {
  GIGABYTE,
  MEGABYTE,
  IOS_SETUP_COMMAND,
  IOS_SETUP_OUTCOME_LABELS,
  IOS_SETUP_STATE_LABELS,
  IOS_SETUP_STEP_TITLES,
} from "./ios-setup-constants.js";
import { IOS_SETUP_STEPS } from "./ios-setup-steps.js";
import {
  IosSetupStatus,
  IosSetupStepId,
  IosSetupStepOutcome,
  IosSetupStepState,
  type IIosPlannedStep,
  type IIosSetupContext,
  type IIosSetupDependencies,
  type IIosSetupPlan,
  type IIosSetupReport,
  type IIosStepReport,
  type IPreparedIosSetup,
} from "./ios-setup-types.js";

function formatSize(bytes: number): string {
  return bytes < GIGABYTE ? `${Math.ceil(bytes / MEGABYTE)} MB` : `${Math.ceil(bytes / GIGABYTE)} GB`;
}

function describeDisk(plan: Omit<IIosSetupPlan, "summaryLines">): string {
  const free = plan.freeDiskBytes === undefined ? "free disk unknown" : `${Math.floor(plan.freeDiskBytes / GIGABYTE)} GB is free`;
  return `Needs about ${formatSize(plan.requiredDiskBytes)} of free disk; ${free}.`;
}

function renderPlanLines(plan: Omit<IIosSetupPlan, "summaryLines">): string[] {
  const stepLines = plan.steps.map((step, stepIndex) => {
    const size = step.size
      ? ` (about ${formatSize(step.size.downloadBytes)} to download, ${formatSize(step.size.diskBytes)} of disk)`
      : "";
    return `  ${stepIndex + 1}. ${step.title} [${IOS_SETUP_STATE_LABELS[step.state]}]${size}: ${step.action}`;
  });
  return ["iOS testing on this Mac:", ...stepLines, ...(plan.requiredDiskBytes > 0 ? [describeDisk(plan)] : [])];
}

function findUsableXcode(machine: IosMachineReport): IXcodeInstall | undefined {
  switch (machine.state) {
    case IosMachineState.Ready:
      return machine.xcode;
    case IosMachineState.NeedsSetup:
      return machine.xcodeSearch.install;
    case IosMachineState.CannotRun:
      return undefined;
  }
}

async function inspectSteps(context: IIosSetupContext): Promise<IIosPlannedStep[]> {
  const steps: IIosPlannedStep[] = [];
  for (const { stepId, inspect } of IOS_SETUP_STEPS) {
    const step = { stepId: stepId, title: IOS_SETUP_STEP_TITLES[stepId], ...(await inspect(context)) };
    steps.push(step);
    if (step.state === IosSetupStepState.Blocked) {
      break;
    }
  }
  return steps;
}

/** Changes nothing. */
export async function prepareIosSetup(dependencies: IIosSetupDependencies): Promise<IPreparedIosSetup> {
  const machine = await readIosMachineState(dependencies.system, dependencies.pins);
  const context: IIosSetupContext = { dependencies: dependencies, machine: machine, xcode: findUsableXcode(machine) };
  const steps = await inspectSteps(context);

  const proof = steps.find((step) => step.stepId === IosSetupStepId.Proof);
  if (proof && steps.some((step) => step.state !== IosSetupStepState.InPlace)) {
    proof.state = IosSetupStepState.ToRun;
  }

  const planBody = {
    steps: steps,
    requiredDiskBytes: steps.reduce((total, step) => total + (step.size?.diskBytes ?? 0), 0),
    freeDiskBytes: await dependencies.readFreeDiskBytes(dependencies.system.dataDirectory),
  };
  if (planBody.freeDiskBytes !== undefined && planBody.freeDiskBytes < planBody.requiredDiskBytes) {
    steps[0] = { ...steps[0], state: IosSetupStepState.Blocked, action: `Not enough free disk. ${describeDisk(planBody)}` };
  }
  return { plan: { ...planBody, summaryLines: renderPlanLines(planBody) }, context: context };
}

export function findNextStep(plan: IIosSetupPlan): IIosPlannedStep | undefined {
  return plan.steps.find((step) => step.state !== IosSetupStepState.InPlace);
}

export function createStepPrinter(print: PrintLine): (report: IIosStepReport, stepIndex: number) => void {
  return (report, stepIndex) =>
    print(`  ${stepIndex + 1}. ${report.title} [${IOS_SETUP_OUTCOME_LABELS[report.outcome]}]: ${report.detail}`);
}

async function runStep(context: IIosSetupContext, step: IIosPlannedStep): Promise<IIosStepReport> {
  const base = { stepId: step.stepId, title: step.title };
  const run = IOS_SETUP_STEPS.find(({ stepId }) => stepId === step.stepId)?.run;
  if (step.state === IosSetupStepState.InPlace) {
    return { ...base, outcome: IosSetupStepOutcome.Skipped, detail: step.action };
  }
  if (step.state === IosSetupStepState.WaitingOnYou) {
    return { ...base, outcome: IosSetupStepOutcome.WaitingOnYou, detail: step.action };
  }
  if (step.state === IosSetupStepState.Blocked || !run) {
    return { ...base, outcome: IosSetupStepOutcome.Failed, detail: step.action };
  }
  try {
    invalidateIosSetupMarker(context.dependencies.system);
    return { ...base, outcome: IosSetupStepOutcome.Done, detail: await run(context) };
  } catch (error) {
    return { ...base, outcome: IosSetupStepOutcome.Failed, detail: error instanceof Error ? error.message : String(error) };
  }
}

function summarizeRun(stoppedStep: IIosStepReport | undefined): Pick<IIosSetupReport, "status" | "closingLine"> {
  const rerun = `run \`${IOS_SETUP_COMMAND}\` again; steps already in place are skipped.`;
  switch (stoppedStep?.outcome) {
    case undefined:
      return { status: IosSetupStatus.Complete, closingLine: "Done. iOS tests can run on this Mac." };
    case IosSetupStepOutcome.WaitingOnYou:
      return { status: IosSetupStatus.WaitingOnYou, closingLine: `Waiting on you: ${stoppedStep?.title}. When it is done, ${rerun}` };
    default:
      return { status: IosSetupStatus.Failed, closingLine: `Stopped at ${stoppedStep?.title}. Fix what it names, then ${rerun}` };
  }
}

/** Runs every step not in place, in order, stopping at the first that fails or needs the user. */
export async function runIosSetup(
  { plan, context }: IPreparedIosSetup,
  onStepReport: (report: IIosStepReport, stepIndex: number) => void = () => undefined,
): Promise<IIosSetupReport> {
  const reports: IIosStepReport[] = [];
  let stoppedStep: IIosStepReport | undefined;
  for (const [stepIndex, step] of plan.steps.entries()) {
    const report = stoppedStep
      ? { stepId: step.stepId, title: step.title, outcome: IosSetupStepOutcome.NotRun, detail: `Waits for ${stoppedStep.title}.` }
      : await runStep(context, step);
    if (report.outcome === IosSetupStepOutcome.Failed || report.outcome === IosSetupStepOutcome.WaitingOnYou) {
      stoppedStep = report;
    }
    reports.push(report);
    onStepReport(report, stepIndex);
  }
  return { ...summarizeRun(stoppedStep), plan: plan, steps: reports };
}
