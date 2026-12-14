import type { ISealedSecretValue } from "../secret-safe/secret-safe-types.js";
import type { ISecretEntryMetadata, UserHandoverAnswerActionEnum } from "../studio-user-handover-types.js";

/**
 * The run's `<runId>_handover_answer` file, as Studio reads it.
 *
 * Output shape: `{ "handoverId": "7c9e…", "action": "message", "sealedText": { "nonce": "…", "ciphertext": "…", "authTag": "…" } }`
 */
export interface IUserHandoverAnswerFile {
  handoverId: string;
  action: UserHandoverAnswerActionEnum;
  /** A message, text answer or payment security code sealed under the run's answer key with `handoverId` bound. */
  sealedText?: ISealedSecretValue;
  /** The safe entry an account or card request was answered with. */
  secretEntry?: ISecretEntryMetadata;
  /** That entry's values as JSON of field name to value, sealed like `sealedText`. */
  sealedFieldValues?: ISealedSecretValue;
}

/**
 * The launcher's `<runId>_secret_entries.json`: the safe's accounts and cards for one run, each field sealed under the
 * run's answer key with `<entryName>:<fieldName>` bound.
 *
 * Output shape: `{ "entries": [{ "metadata": { "name": "account_x_com", … }, "sealedFields": { "password": { … } } }] }`
 */
export interface ISavedSecretEntriesFile {
  entries: Array<{ metadata: ISecretEntryMetadata; sealedFields: Record<string, ISealedSecretValue> }>;
}

/**
 * An account or card with its values, held in memory only to answer a request.
 *
 * Output shape: `{ secretEntry: { name: "account_x_com", … }, fieldValues: { identifier: "…", password: "…" } }`
 */
export interface ISecretEntryWithValues {
  secretEntry: ISecretEntryMetadata;
  fieldValues: Record<string, string>;
}

/**
 * The action params a run's launch adds for answers and input requests; metadata only, never a value.
 *
 * Output shape: `{ secretInputRequests: true, savedSecretEntries: [{ name: "payment_card_x_com", … }] }`
 */
export interface IRunInteractionActionParams {
  /** The caller turned interactive mode on: Studio may raise any input request. */
  interactive?: boolean;
  /** Studio may raise account, payment card and payment confirmation requests, which Works answers in its secret entry page. */
  secretInputRequests?: boolean;
  /** The local safe's accounts and cards. */
  savedSecretEntries?: ISecretEntryMetadata[];
}

/**
 * What a run's launch adds for answers and input requests: action params for the script and environment for Studio.
 *
 * Output shape: `{ actionParams: { interactive: true, secretInputRequests: true, savedSecretEntries: [] }, studioEnv: { MUGGLE_RUN_ANSWER_KEY: "…" } }`
 */
export interface IRunInteraction {
  actionParams: IRunInteractionActionParams;
  studioEnv: Record<string, string>;
}

/** What the respond tool reports: the outcome line or the refusal, and whether it refused. */
export interface IRunHandoverRespondResult {
  isRefused: boolean;
  message: string;
}
