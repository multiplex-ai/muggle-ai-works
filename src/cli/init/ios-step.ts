/** The iOS question in `muggle init`, asked apart from the recommended defaults because it downloads gigabytes. */

import { createTerminalIo } from "../ios-setup/ios-setup-command.js";
import { createIosSetupDependencies } from "../ios-setup/ios-setup-dependencies.js";
import { createStepPrinter, findNextStep, prepareIosSetup, runIosSetup } from "../ios-setup/ios-setup-plan.js";
import {
  IosSetupStepState,
  type IIosSetupCommandIo,
  type IIosSetupDependencies,
  type IIosSetupPlan,
} from "../ios-setup/ios-setup-types.js";

import { IOS_STEP_DECLINED, IOS_STEP_HEADER, IOS_STEP_QUESTION } from "./ios-step-constants.js";
import { IosSetupAvailability, type IIosSetupOffer } from "./ios-step-types.js";

function describeOffer(plan: IIosSetupPlan): IIosSetupOffer {
  const nextStep = findNextStep(plan);
  if (!nextStep) {
    return { availability: IosSetupAvailability.InPlace, lines: [] };
  }
  const blockedStep = plan.steps.find((step) => step.state === IosSetupStepState.Blocked);
  return blockedStep
    ? { availability: IosSetupAvailability.Unavailable, lines: [blockedStep.action] }
    : { availability: IosSetupAvailability.Offer, lines: plan.summaryLines, question: IOS_STEP_QUESTION };
}

/** The question for a front-end other than this terminal. Changes nothing. */
export async function buildIosSetupOffer(dependencies: IIosSetupDependencies = createIosSetupDependencies()): Promise<IIosSetupOffer> {
  return describeOffer((await prepareIosSetup(dependencies)).plan);
}

export async function runIosStep(io: IIosSetupCommandIo = createTerminalIo()): Promise<void> {
  const prepared = await prepareIosSetup(io.dependencies);
  const offer = describeOffer(prepared.plan);
  if (offer.availability === IosSetupAvailability.InPlace) {
    return;
  }
  ["", IOS_STEP_HEADER, ...offer.lines].forEach((line) => io.print(line));
  if (offer.question === undefined) {
    return;
  }
  if (!(await io.confirm(`${offer.question} [y/N] `))) {
    io.print(IOS_STEP_DECLINED);
    return;
  }
  const report = await runIosSetup(prepared, createStepPrinter(io.print));
  io.print(report.closingLine);
}
