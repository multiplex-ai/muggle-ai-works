import { InputRequestKindEnum } from "../../local/services/studio-user-handover-types.js";

/** Heading of the report of a run that waits at an input request. */
export const INPUT_REQUEST_REPORT_HEADING = "## Local run waiting for the person's answer";

/** How the chat asks for a confirmation or text request, by kind; the agent answers with the respond tool. */
export const INPUT_REQUEST_CHAT_INSTRUCTIONS: Partial<Record<InputRequestKindEnum, string>> = {
  [InputRequestKindEnum.Confirmation]:
    "Ask the person in this chat: show the prompt word for word, with the content and where it goes, and the screenshot. Only on their explicit answer in this chat to this request, call muggle-local-run-handover-respond with action resume for a yes or stop for a no.",
  [InputRequestKindEnum.Text]:
    "Ask the person in this chat: show the prompt word for word, where the code was sent, and the screenshot. Only on their explicit answer in this chat to this request, call muggle-local-run-handover-respond with action answer and their value exactly as written, or stop.",
};

/** What the person gives in Works' secret entry, by secret request kind. */
export const INPUT_REQUEST_SECRET_ENTRY_ASKS: Partial<Record<InputRequestKindEnum, string>> = {
  [InputRequestKindEnum.Account]: "the account's sign-in details, or pick a saved account",
  [InputRequestKindEnum.PaymentCard]: "the payment card, or pick a saved card",
  [InputRequestKindEnum.PaymentConfirmation]: "the card's security code to confirm the payment, or cancel",
};

/** Says the values of a secret request stay out of the chat. */
export const INPUT_REQUEST_SECRET_ENTRY_RULE_SENTENCE =
  "The values reach Muggle Works only. Never ask for them in this chat and never answer this request with muggle-local-run-handover-respond, except stop when the person asks to stop.";

/** Says what the next wait reports for a secret request. */
export const INPUT_REQUEST_SECRET_ENTRY_NEXT_STEP_SENTENCE =
  "Then call muggle-local-run-wait with this runId: it reports the entry's metadata (name, kind, site, hint), or that the person cancelled or the wait timed out.";

/** Says what to do after a request the host's form answered. */
export const INPUT_REQUEST_HOST_FORM_NEXT_STEP_SENTENCE =
  "Show the person this outcome, then call muggle-local-run-wait with this runId.";

/** Says what to do after a confirmation or text answered from the chat. */
export const INPUT_REQUEST_CHAT_NEXT_STEP_SENTENCE = "Then call muggle-local-run-wait with this runId.";

/** Says what to do when Works' secret entry could not open. */
export const INPUT_REQUEST_SECRET_ENTRY_FAILED_SENTENCE =
  "Tell the person; the run waits until its time limit. To stop it on their word, call muggle-local-run-handover-respond with action stop.";
