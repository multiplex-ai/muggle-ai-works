import { UserHandoverAnswerSourceEnum, UserHandoverOutcomeEnum } from "../../local/services/studio-user-handover-types.js";

/** How a run's report names each way a handover to the person at the computer ended, when Studio named no side. */
export const USER_HANDOVER_OUTCOME_LABELS: Record<UserHandoverOutcomeEnum, string> = {
  [UserHandoverOutcomeEnum.Resumed]: "Resumed after the person acted in the Muggle Test window",
  [UserHandoverOutcomeEnum.TimedOut]: "Stopped: no one resumed within the handover time limit",
  [UserHandoverOutcomeEnum.StoppedByPerson]: "Stopped by the person in the Muggle Test window",
  [UserHandoverOutcomeEnum.CancelledByLauncher]: "Cancelled while waiting for the person",
  [UserHandoverOutcomeEnum.NoWindow]: "Needs a person at the computer, and the run had no visible window",
  [UserHandoverOutcomeEnum.NotInteractive]:
    "Needs the person, and the run is not interactive, so it failed without asking; only a muggle-browser-task run asks the person",
};

/** How the report names a handover the person resumed, by where they answered. */
export const USER_HANDOVER_RESUMED_LABELS: Record<UserHandoverAnswerSourceEnum, string> = {
  [UserHandoverAnswerSourceEnum.Window]: "Resumed in the Muggle Test window",
  [UserHandoverAnswerSourceEnum.Agent]: "Resumed from the coding agent's chat",
};

/** How the report names an input request the person answered; Muggle Works passes every answer on. */
export const INPUT_REQUEST_ANSWERED_LABEL = "Answered through Muggle Works";

/** How the report names an input request the person said no to or cancelled. */
export const INPUT_REQUEST_CANCELLED_LABEL = "Cancelled by the person";

/** How the report names a run the person stopped, by where they answered. */
export const USER_HANDOVER_STOPPED_LABELS: Record<UserHandoverAnswerSourceEnum, string> = {
  [UserHandoverAnswerSourceEnum.Window]: "Stopped by the person in the Muggle Test window",
  [UserHandoverAnswerSourceEnum.Agent]: "Stopped by the person from the coding agent's chat",
};

/** Words after a resume from the chat that carried a message; the message itself is never repeated. */
export const USER_HANDOVER_WITH_MESSAGE_SUFFIX = ", with a message";

/** How the report names a timed-out input request. */
export const INPUT_REQUEST_TIMED_OUT_LABEL = "Stopped: no answer within the time limit";

/** Opening words of the line a run shows while Studio waits for the person at the computer. */
export const USER_HANDOVER_WAITING_LABEL = "Waiting for you in the Muggle Test window";

/** Opening words of the line a run shows while an input request waits for an answer. */
export const INPUT_REQUEST_WAITING_LABEL = "Waiting for your answer";

/** Where a chat-answerable wait can be answered, closing its waiting line. */
export const USER_HANDOVER_ANSWER_PLACES_SENTENCE = "Answer here or in the Muggle Test window.";

/** Closes an input request's waiting line: Muggle Works asks the person, never the Muggle Test window. */
export const INPUT_REQUEST_ANSWER_PLACE_SENTENCE = "Muggle Works asks the person for the answer; muggle-local-run-wait shows how.";
