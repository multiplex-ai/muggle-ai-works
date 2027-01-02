import { IosRunVerdictEnum } from "../../e2e/contracts/ios-pool-types.js";

/** Human label for each verdict of a local iOS run. */
export const IOS_RUN_VERDICT_LABELS: Record<IosRunVerdictEnum, string> = {
  [IosRunVerdictEnum.Passed]: "Passed",
  [IosRunVerdictEnum.Failed]: "Failed",
  [IosRunVerdictEnum.GoalUnachievable]: "Goal Not Achievable",
};

/** Stands where a web run names its run type. */
export const IOS_RUN_TYPE_LABEL = "iOS";
