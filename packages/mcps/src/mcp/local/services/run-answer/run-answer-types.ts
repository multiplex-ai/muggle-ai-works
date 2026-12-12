import type { ISealedSecretValue } from "../secret-safe/secret-safe-types.js";
import type {
  ISecretEntryMetadata,
  StudioUserHandoverListener,
  UserHandoverAnswerActionEnum,
} from "../studio-user-handover-types.js";

/**
 * The run's `<runId>_handover_answer` file, as Studio reads it.
 *
 * Output shape: `{ "handoverId": "7c9e…", "action": "message", "sealedText": { "nonce": "…", "ciphertext": "…", "authTag": "…" } }`
 */
export interface IUserHandoverAnswerFile {
  handoverId: string;
  action: UserHandoverAnswerActionEnum;
  /** A message or text answer sealed under the run's answer key with `handoverId` bound. */
  sealedText?: ISealedSecretValue;
  /** The safe entry a secret request's values were saved into. */
  secretEntry?: ISecretEntryMetadata;
}

/**
 * Studio's `<runId>_handover_secret_submission`: values entered in a secret panel, sealed with `handoverId` bound.
 *
 * Output shape: `{ "handoverId": "7c9e…", "kind": "account", "site": "x.com", "sealedFieldValues": { … } }`
 */
export interface ISecretSubmissionFile {
  handoverId: string;
  kind: string;
  site: string;
  /** JSON of field name to value. */
  sealedFieldValues: ISealedSecretValue;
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
 * What a run's launch adds for answers and input requests: action params for the script, environment for Studio,
 * and the launching process's listener that saves secrets entered in Studio.
 *
 * Output shape: `{ actionParams: { interactive: true, savedSecretEntries: [] }, studioEnv: { MUGGLE_RUN_ANSWER_KEY: "…" } }`
 */
export interface IRunInteraction {
  actionParams: Record<string, unknown>;
  studioEnv: Record<string, string>;
  secretSubmissionListener?: StudioUserHandoverListener;
}

/** What the respond tool reports: the outcome line or the refusal, and whether it refused. */
export interface IRunHandoverRespondResult {
  isRefused: boolean;
  message: string;
}
