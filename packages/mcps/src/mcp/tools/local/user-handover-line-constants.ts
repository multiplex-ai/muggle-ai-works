import { UserHandoverOutcomeEnum } from "../../local/services/studio-user-handover-types.js";

/** How a run's report names each way a handover to the person at the computer ended. */
export const USER_HANDOVER_OUTCOME_LABELS: Record<UserHandoverOutcomeEnum, string> = {
  [UserHandoverOutcomeEnum.Resumed]: "Resumed after the person acted in the Muggle Test window",
  [UserHandoverOutcomeEnum.TimedOut]: "Stopped: no one resumed within the handover time limit",
  [UserHandoverOutcomeEnum.StoppedByPerson]: "Stopped by the person in the Muggle Test window",
  [UserHandoverOutcomeEnum.CancelledByLauncher]: "Cancelled while waiting for the person",
  [UserHandoverOutcomeEnum.NoWindow]: "Needs a person at the computer, and the run had no visible window",
};

/** Opening words of the line a run shows while Studio waits for the person at the computer. */
export const USER_HANDOVER_WAITING_LABEL = "Waiting for you in the Muggle Test window";
