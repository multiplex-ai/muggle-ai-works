import { SecretEntryKindEnum } from "../studio-user-handover-types.js";

/** Suffix of `<tempDir>/<runId>_handover_answer`, where the launcher writes an answer to a run's wait. A wire contract with Studio. */
export const USER_HANDOVER_ANSWER_FILE_SUFFIX = "_handover_answer";

/** Suffix of `<tempDir>/<runId>_secret_entries.json`, where the launcher seals the safe's accounts and cards for a run. A wire contract with Studio. */
export const SECRET_ENTRIES_FILE_SUFFIX = "_secret_entries.json";

/** Infix of a start-of-wait screenshot, `<tempDir>/<runId>_handover_<handoverId>.png`. A wire contract with Studio. */
export const USER_HANDOVER_SCREENSHOT_FILE_INFIX = "_handover_";

/** Environment variable carrying the run's answer key (base64) to Studio. A wire contract with Studio. */
export const RUN_ANSWER_KEY_ENV_NAME = "MUGGLE_RUN_ANSWER_KEY";

/** Prefix of the HMAC input that derives a run's answer key from the safe's data key. */
export const RUN_ANSWER_KEY_DERIVATION_PREFIX = "run-answer:";

/** Byte length of a run's answer key. */
export const RUN_ANSWER_KEY_BYTE_LENGTH = 32;

/** Longest message or text answer the person may send from the chat. */
export const USER_HANDOVER_ANSWER_TEXT_MAX_LENGTH = 1000;

/** How long the respond tool waits for Studio to confirm an answer (ms). */
export const USER_HANDOVER_ANSWER_CONFIRM_TIMEOUT_MS = 10_000;

/** What an answer's sender reports when Studio does not confirm the answer in time. */
export const USER_HANDOVER_ANSWER_UNCONFIRMED_MESSAGE =
  "Answer delivered; Studio has not confirmed it yet. Check the run with muggle-local-run-wait.";

/** How often the respond tool reads the run record while it waits for Studio's confirmation (ms). */
export const USER_HANDOVER_ANSWER_CONFIRM_POLL_MS = 250;

/** How long the run-wait tool waits for a run's end or next wait (ms). */
export const RUN_WAIT_MAX_MS = 1_800_000;

/** How often the run-wait tool reads the run record (ms). */
export const RUN_WAIT_POLL_MS = 1_000;

/** Field names of each secret entry kind, in entry order: the keys of an answer's `sealedFieldValues`. A wire contract with Studio. */
export const SECRET_ENTRY_FIELD_NAMES: Record<SecretEntryKindEnum, string[]> = {
  [SecretEntryKindEnum.Account]: ["identifier", "password", "authenticatorSecret"],
  [SecretEntryKindEnum.PaymentCard]: ["number", "expiry", "cardholderName", "billingPostalCode"],
};

/** How a person reads each secret entry kind, such as in an entry's description. */
export const SECRET_ENTRY_KIND_LABELS: Record<SecretEntryKindEnum, string> = {
  [SecretEntryKindEnum.Account]: "Account",
  [SecretEntryKindEnum.PaymentCard]: "Payment card",
};

/** Stands in for the hidden middle of a hint. */
export const SECRET_ENTRY_HINT_MASK = "•••";

/** Card brands by leading digits, for a card entry's hint; first match wins. */
export const CARD_BRAND_PREFIXES: Array<{ brand: string; pattern: RegExp }> = [
  { brand: "Visa", pattern: /^4/ },
  { brand: "Mastercard", pattern: /^(5[1-5]|2[2-7])/ },
  { brand: "Amex", pattern: /^3[47]/ },
  { brand: "Discover", pattern: /^6/ },
];

/** Hint brand of a card whose leading digits match no known brand. */
export const UNKNOWN_CARD_BRAND = "Card";

/** Property a recorded step carries when it types a field of a local safe entry. A wire contract with Studio. */
export const SAFE_ENTRY_STEP_MARKER = "safeEntryName";
