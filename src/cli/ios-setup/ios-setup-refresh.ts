/** `muggle ios-setup --refresh`: brings a finished setup to this version's driver, without asking. */

import { IosSetupMarkerStatus, readIosSetupMarkerStatus } from "../../../packages/mcps/src/shared/ios-toolchain/index.js";

import { REFRESH_FAILED, REFRESH_NEEDS_USER, REFRESHABLE_STEP_IDS } from "./ios-setup-constants.js";
import { createStepPrinter, prepareIosSetup, runIosSetup } from "./ios-setup-plan.js";
import { IosSetupStatus, IosSetupStepState, type IIosSetupCommandIo } from "./ios-setup-types.js";

/** Returns the exit code. */
export async function refreshIosSetup({ dependencies, print }: IIosSetupCommandIo): Promise<number> {
  if (readIosSetupMarkerStatus(dependencies.system, dependencies.pins) === IosSetupMarkerStatus.Missing) {
    return 0;
  }
  const prepared = await prepareIosSetup(dependencies);
  const pendingSteps = prepared.plan.steps.filter((step) => step.state !== IosSetupStepState.InPlace);
  if (pendingSteps.length === 0) {
    return 0;
  }
  if (!pendingSteps.every((step) => REFRESHABLE_STEP_IDS.has(step.stepId))) {
    print(REFRESH_NEEDS_USER);
    return 0;
  }
  print("Updating iOS testing on this Mac:");
  const report = await runIosSetup(prepared, createStepPrinter(print));
  if (report.status === IosSetupStatus.Complete) {
    return 0;
  }
  print(REFRESH_FAILED);
  return 1;
}
