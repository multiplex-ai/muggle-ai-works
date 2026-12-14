import { SecretEntryFieldFormat } from "../secret-entry/secret-entry-types.js";
import { USER_HANDOVER_TIMEOUT_MAX_SECONDS } from "../studio-user-handover-constants.js";
import { InputRequestKindEnum, SecretEntryKindEnum } from "../studio-user-handover-types.js";
import type { IInputRequestEntryFieldSpec } from "./input-request-types.js";

/** Input requests whose values never pass through the chat: the person gives them in Works' secret entry. */
export const SECRET_INPUT_REQUEST_KINDS: ReadonlySet<InputRequestKindEnum> = new Set([
  InputRequestKindEnum.Account,
  InputRequestKindEnum.PaymentCard,
  InputRequestKindEnum.PaymentConfirmation,
]);

/** The safe entry kind an account or card request saves and offers to pick. */
export const SECRET_ENTRY_KIND_BY_INPUT_REQUEST_KIND: Partial<Record<InputRequestKindEnum, SecretEntryKindEnum>> = {
  [InputRequestKindEnum.Account]: SecretEntryKindEnum.Account,
  [InputRequestKindEnum.PaymentCard]: SecretEntryKindEnum.PaymentCard,
};

/** The one field of a payment confirmation: the card's security code, sealed for that run only and never saved. */
export const PAYMENT_SECURITY_CODE_FIELD_NAME = "securityCode";

/** How the secret entry page shows each field an input request asks for, by field name. */
export const INPUT_REQUEST_ENTRY_FIELD_SPECS: Record<string, IInputRequestEntryFieldSpec> = {
  identifier: {
    label: "Sign-in identifier",
    description: "The email address or username you sign in with.",
    isMasked: false,
    isOptional: false,
    format: SecretEntryFieldFormat.SignInIdentifier,
  },
  password: {
    label: "Password",
    description: "The account's password.",
    isMasked: true,
    isOptional: false,
    format: SecretEntryFieldFormat.Password,
  },
  authenticatorSecret: {
    label: "Authenticator secret",
    description: "Only when the site asks for an authenticator code: the setup key behind it.",
    isMasked: true,
    isOptional: true,
    format: SecretEntryFieldFormat.AuthenticatorSecret,
  },
  number: {
    label: "Card number",
    description: "The long number on the card.",
    isMasked: false,
    isOptional: false,
    format: SecretEntryFieldFormat.CardNumber,
  },
  expiry: {
    label: "Expiry",
    description: "Month and year as on the card, such as 08/29.",
    isMasked: false,
    isOptional: false,
    format: SecretEntryFieldFormat.CardExpiry,
  },
  cardholderName: {
    label: "Cardholder name",
    description: "The name on the card.",
    isMasked: false,
    isOptional: false,
    format: SecretEntryFieldFormat.CardholderName,
  },
  billingPostalCode: {
    label: "Billing postal code",
    description: "The postal code of the card's billing address.",
    isMasked: false,
    isOptional: false,
    format: SecretEntryFieldFormat.PostalCode,
  },
  [PAYMENT_SECURITY_CODE_FIELD_NAME]: {
    label: "Security code",
    description: "The 3 or 4 digits on the card. Used for this payment only, never saved.",
    isMasked: true,
    isOptional: false,
    format: SecretEntryFieldFormat.CardSecurityCode,
  },
};

/** Heading of the secret entry page for each secret input request. */
export const INPUT_REQUEST_ENTRY_HEADINGS: Partial<Record<InputRequestKindEnum, string>> = {
  [InputRequestKindEnum.Account]: "Account for the run",
  [InputRequestKindEnum.PaymentCard]: "Payment card for the run",
  [InputRequestKindEnum.PaymentConfirmation]: "Confirm the payment",
};

/** How the secret entry page labels a request's details above its fields. */
export const INPUT_REQUEST_ENTRY_DETAIL_LABELS = {
  site: "Site",
  content: "Details",
  destination: "Where",
  amount: "Amount",
  payee: "Payee",
  card: "Card",
};

/** What the secret entry page says happens to an account or card the person enters. */
export const INPUT_REQUEST_ENTRY_SAVED_NOTICE =
  "Values go to Muggle Works only and are saved encrypted in the local safe on this computer, as one entry. The agent that asked sees only the entry's name and hint.";

/** What the secret entry page says happens to a payment's security code. */
export const INPUT_REQUEST_ENTRY_PAYMENT_NOTICE =
  "The security code goes to Muggle Works only, for this payment only, and is never saved. The agent that asked never sees it.";

/** The secret entry page's submit button for an account or card. */
export const INPUT_REQUEST_ENTRY_SAVE_LABEL = "Save and continue";

/** The secret entry page's submit button for a payment confirmation. */
export const INPUT_REQUEST_ENTRY_PAY_LABEL = "Confirm and pay";

/** What the secret entry page says once the run has its answer. */
export const INPUT_REQUEST_ENTRY_COMPLETED_MESSAGE = "Sent to the run. You can close this tab.";

/** How long Works keeps a host form or a secret entry page open for a request; the wait's end closes it sooner (ms). */
export const INPUT_REQUEST_ANSWER_WINDOW_MS = USER_HANDOVER_TIMEOUT_MAX_SECONDS * 1000;

/** How often Works reads the run record to close a form or page whose wait has ended (ms). */
export const INPUT_REQUEST_WAIT_WATCH_POLL_MS = 1000;

/** Name of the one field of a text request's host form. */
export const HOST_FORM_TEXT_FIELD_NAME = "value";

/** Title of the one field of a text request's host form. */
export const HOST_FORM_TEXT_FIELD_TITLE = "Answer";

/** Closes a confirmation's host form message. */
export const HOST_FORM_CONFIRMATION_CHOICE_SENTENCE = "Accept to confirm. Decline to cancel; the run stops.";
