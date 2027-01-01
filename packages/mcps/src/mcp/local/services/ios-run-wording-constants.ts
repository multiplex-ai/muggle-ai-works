import { IosLocalRunInconclusiveReasonEnum } from "../types/ios-local-run-types.js";

const SWITCH_MODEL_SOURCE = "switch the model source with `/muggle:muggle-model-source`";

/** What the user does next after an iOS run that judged nothing, one sentence per reason. */
export const IOS_RUN_INCONCLUSIVE_NEXT_STEPS: Record<IosLocalRunInconclusiveReasonEnum, string> = {
  [IosLocalRunInconclusiveReasonEnum.InsufficientBalance]: `Top up the wallet that pays for this run or ${SWITCH_MODEL_SOURCE}, then run again.`,
  [IosLocalRunInconclusiveReasonEnum.WalletUnreachable]:
    "Check this Mac's internet connection so it can reach your Muggle AI wallet, then run again.",
  [IosLocalRunInconclusiveReasonEnum.WalletRequestFailed]:
    "Wait a few minutes for the Muggle AI wallet service to recover, then run again.",
  [IosLocalRunInconclusiveReasonEnum.ModelUnreachable]: `Check that your model source is running and reachable or ${SWITCH_MODEL_SOURCE}, then run again.`,
  [IosLocalRunInconclusiveReasonEnum.ModelPlanLimit]: `Wait for your model plan's usage limit to reset or ${SWITCH_MODEL_SOURCE}, then run again.`,
  [IosLocalRunInconclusiveReasonEnum.ModelRefused]: `Reword the test task, which the model declined, or ${SWITCH_MODEL_SOURCE}, then run again.`,
  [IosLocalRunInconclusiveReasonEnum.RunTimedOut]:
    "Raise the run's time limit or split the task into shorter tests, then run again.",
  [IosLocalRunInconclusiveReasonEnum.SecretMissing]:
    "Give a value for every secret this test names, then run again.",
  [IosLocalRunInconclusiveReasonEnum.AppNotLaunchable]:
    "Rebuild the app for the iOS simulator and check that it opens there, then run again.",
  [IosLocalRunInconclusiveReasonEnum.HarnessFault]:
    "Run the test again, and if it stops the same way report it with `/muggle:muggle-bug-report`.",
};

/** Said on every local iOS run, which has no cloud record to link to. */
export const IOS_RUN_LOCAL_ONLY_SENTENCE = "This result stays on this Mac; it has no dashboard page.";
