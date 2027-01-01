import * as path from "node:path";

import { LocalRunStatus } from "../types/enums.js";
import { IosLocalRunInconclusiveReasonEnum } from "../types/ios-local-run-types.js";
import { RunSubstrateEnum, type IIosRunResult, type IRunResult } from "../types/run-result-storage-types.js";
import { IOS_RUN_INCONCLUSIVE_NEXT_STEPS } from "./ios-run-wording-constants.js";

/** Whether a stored run drove an iOS app on this Mac; a record with no substrate is a web run. */
export function isIosRunResult(runResult: IRunResult): runResult is IIosRunResult {
  return runResult.substrate === RunSubstrateEnum.Ios;
}

/** The app and device a run drove, e.g. `Shop.app (com.example.shop) on iPhone 17`. */
export function formatIosAppLabel(iosRun: IIosRunResult): string {
  const { bundleId, deviceName } = iosRun.studioReturnedResult ?? {};
  return `${path.basename(iosRun.appPath)}${bundleId ? ` (${bundleId})` : ""}${deviceName ? ` on ${deviceName}` : ""}`;
}

/** Why an inconclusive run judged nothing and what to do next; undefined for a run with any other status. */
export function describeInconclusiveIosRun(iosRun: IIosRunResult): string | undefined {
  if (iosRun.status !== LocalRunStatus.INCONCLUSIVE) return undefined;
  const reason = iosRun.inconclusiveReason ?? IosLocalRunInconclusiveReasonEnum.HarnessFault;
  return `the app was not judged (${reason}). ${IOS_RUN_INCONCLUSIVE_NEXT_STEPS[reason]}`;
}
