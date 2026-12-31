/**
 * Constants for the taste profile.
 */

import {
  TasteAllowance,
  type ITasteLegacySizeFallbackStep,
  type ITastePreferenceRetirement,
  TasteDiscipline,
  TasteLegacySubject,
  TasteSectionUploadStatus,
  TasteSignalKind,
  TasteSubject,
  TasteTimeSource,
} from "./types.js";

/** Signal kinds a Muggle flow appends through the append tool; ChatChoice comes only from chat capture. */
export const TASTE_APPENDABLE_SIGNAL_KINDS = [
  TasteSignalKind.ReviewComment,
  TasteSignalKind.E2eFeedback,
  TasteSignalKind.ApprovedRequest,
] as const;

/** Prefix of every preference id. */
export const TASTE_PREFERENCE_ID_PREFIX = "tp_";

/** Lowercase hex characters after the prefix of a preference id. */
export const TASTE_PREFERENCE_ID_HEX_LENGTH = 12;

/** A well-formed preference id: the prefix, then 12 lowercase hex characters. */
export const TASTE_PREFERENCE_ID_PATTERN = /^tp_[0-9a-f]{12}$/;

/** Subjects whose preferences never leave the machine; their only consumers read the local profile. */
export const TASTE_LOCAL_ONLY_SUBJECTS: readonly TasteSubject[] = [TasteSubject.WayOfWorking];

/** The subject each former name reads as; a renamed value says the same thing, so reading it stamps nothing. */
export const TASTE_LEGACY_SUBJECT_ALIASES: Readonly<Record<TasteLegacySubject, TasteSubject>> = {
  [TasteLegacySubject.Writing]: TasteSubject.Text,
};

/** Evidence kinds that keep their preference on the machine unless `tasteChatUpload` is `always`: chat-derived taste needs its own consent. */
export const TASTE_LOCAL_ONLY_EVIDENCE_KINDS: readonly TasteSignalKind[] = [TasteSignalKind.ChatChoice];

/** Signal kinds that correct the agent whatever their polarity; a ChatChoice corrects only when it is a rejection. */
export const TASTE_CORRECTIVE_SIGNAL_KINDS: readonly TasteSignalKind[] = [
  TasteSignalKind.ReviewComment,
  TasteSignalKind.E2eFeedback,
];

/** Share of a section's preferences, or of their summed signal count, an upload may drop against the server copy before it is held. */
export const TASTE_UPLOAD_SHRINK_THRESHOLD = 0.25;

/** Directory under the Muggle home directory holding the journal and the profile. */
export const TASTE_DIR_NAME = "taste";

/** Append-only JSONL signal journal file name. */
export const TASTE_SIGNAL_JOURNAL_FILE_NAME = "signals.jsonl";

/** Directory under the taste directory holding chat capture's files. */
export const TASTE_CAPTURE_DIR_NAME = "capture";

/** Chat capture's opt-in time, positions and counters. */
export const TASTE_CAPTURE_STATE_FILE_NAME = "state.json";

/** Review comment collection's opt-in time and positions, beside chat capture's. */
export const TASTE_REVIEW_STATE_FILE_NAME = "review-state.json";

/**
 * Where each code host puts a comment's id in its web or API URL, so one comment is recognised under either.
 * Each pattern's first group is the id.
 */
export const TASTE_REVIEW_COMMENT_URL_PATTERNS: readonly { commentType: string; urlPattern: RegExp }[] = [
  { commentType: "line", urlPattern: /(?:#discussion_r|\/pulls\/comments\/)(\d+)/ },
  { commentType: "conversation", urlPattern: /(?:#issuecomment-|\/issues\/comments\/)(\d+)/ },
  { commentType: "review", urlPattern: /(?:#pullrequestreview-|\/pulls\/\d+\/reviews\/)(\d+)/ },
  { commentType: "note", urlPattern: /(?:#note_|\/notes\/)(\d+)/ },
];

/** Distilled profile file name: the rows. */
export const TASTE_PROFILE_FILE_NAME = "profile.json";

/** Context file name: each row's context entry, beside the profile. */
export const TASTE_CONTEXT_FILE_NAME = "context.json";

/** Start of the backup's file name kept when a profile in the old shape is split into rows and context. */
export const TASTE_PROFILE_SPLIT_BACKUP_FILE_PREFIX = "profile.before-split-";

/** Extension of the split backup's file name. */
export const TASTE_PROFILE_SPLIT_BACKUP_FILE_EXTENSION = ".json";

/** Record of the last build that could not fit an allowance, shown in the readable profile until a build fits. */
export const TASTE_BUILD_OVERFLOW_FILE_NAME = "build-overflow.json";

/** Every section's fold point, beside the profile; never uploaded. */
export const TASTE_FOLD_STATE_FILE_NAME = "fold-state.json";

/** Prefix of every signal id the journal stamps. */
export const TASTE_SIGNAL_ID_PREFIX = "ts_";

/** Random hex characters after the prefix of a signal id. */
export const TASTE_SIGNAL_ID_HEX_LENGTH = 12;

/** Human-readable rendering of the profile, written beside it and never read back. */
export const TASTE_PROFILE_VIEW_FILE_NAME = "profile.md";

/** Per-section record of what was last uploaded. */
export const TASTE_UPLOAD_STATE_FILE_NAME = "upload-state.json";

/** A write that retires and merges nothing. */
export const TASTE_NO_PREFERENCE_RETIREMENT: ITastePreferenceRetirement = { retiredPreferenceIds: [], mergedPreferences: [] };

/** Discipline of a stored preference or a signal that names none. */
export const TASTE_DEFAULT_DISCIPLINE = TasteDiscipline.WebUi;

/** Heading for each discipline in the readable profile, in rendering order. */
export const TASTE_DISCIPLINE_LABELS: Readonly<Record<TasteDiscipline, string>> = {
  [TasteDiscipline.WebUi]: "Web UI",
  [TasteDiscipline.MobileApp]: "Mobile app",
  [TasteDiscipline.VideoEditing]: "Video editing",
  [TasteDiscipline.ImageGeneration]: "Image generation",
  [TasteDiscipline.Code]: "Code",
  [TasteDiscipline.Email]: "Email",
  [TasteDiscipline.Writing]: "Writing",
  [TasteDiscipline.General]: "General",
};

/** Prefix of every custom discipline identifier. */
export const TASTE_CUSTOM_DISCIPLINE_ID_PREFIX = "td_";

/** Lowercase hex characters after the prefix of a custom discipline identifier. */
export const TASTE_CUSTOM_DISCIPLINE_ID_HEX_LENGTH = 12;

/** A well-formed custom discipline identifier: the prefix, then 12 lowercase hex characters. */
export const TASTE_CUSTOM_DISCIPLINE_ID_PATTERN = /^td_[0-9a-f]{12}$/;

/** Most characters a custom discipline's name may hold. */
export const TASTE_CUSTOM_DISCIPLINE_NAME_MAX_CHARACTERS = 32;

/** Most characters a custom discipline's covers line may hold. */
export const TASTE_CUSTOM_DISCIPLINE_COVERS_LINE_MAX_CHARACTERS = 200;

/** Custom disciplines file name, beside the profile. */
export const TASTE_CUSTOM_DISCIPLINES_FILE_NAME = "disciplines.json";

/** Disciplines added after the first release; a backend older than one of them refuses its preferences. */
export const TASTE_LATER_DISCIPLINES: readonly TasteDiscipline[] = [
  TasteDiscipline.Code,
  TasteDiscipline.Email,
  TasteDiscipline.Writing,
];

/** Wording for each section upload status in the readable profile. */
export const TASTE_SECTION_UPLOAD_STATUS_LABELS: Readonly<Record<TasteSectionUploadStatus, string>> = {
  [TasteSectionUploadStatus.NeverUploaded]: "never uploaded",
  [TasteSectionUploadStatus.MatchesUploadedCopy]: "matches uploaded copy",
  [TasteSectionUploadStatus.MatchesUploadedCopyExceptHeldBack]:
    "matches uploaded copy; taste in a discipline the server does not accept yet stayed on this machine",
  [TasteSectionUploadStatus.ChangedSinceUpload]: "changed since upload",
};

/** How the readable copy names the source of an estimated creation time. */
export const TASTE_TIME_SOURCE_LABELS: Readonly<Record<TasteTimeSource, string>> = {
  [TasteTimeSource.Signal]: "the oldest supporting signal",
  [TasteTimeSource.LastSeen]: "last seen",
  [TasteTimeSource.Distilled]: "the section's distilled time",
  [TasteTimeSource.FileModified]: "the file's modification time",
  [TasteTimeSource.ReadTime]: "the time it was read",
};

/**
 * Most characters of rules and scopes (`statement` + `appliesWhen`) each of a section's allowances may total; context
 * entries sit outside it. The backend enforces the same budget.
 */
export const TASTE_SECTION_CHARACTER_BUDGET = 8000;

/** Most words a row's rule may hold; a word is a token with a letter or digit, so `:`, `+` and `>` are free. */
export const TASTE_ROW_STATEMENT_MAX_WORDS = 12;

/** Most words a row's scope may hold. */
export const TASTE_ROW_SCOPE_MAX_WORDS = 8;

/** Adjectives a row may not use: each names no behavior a reviewer can point at. */
export const TASTE_ROW_VAGUE_TERMS: readonly string[] = ["clean", "nice", "proper", "simple", "appropriate", "airy"];

/** Wording for each allowance in budget refusals. */
export const TASTE_ALLOWANCE_LABELS: Readonly<Record<TasteAllowance, string>> = {
  [TasteAllowance.Code]: "Code",
  [TasteAllowance.OtherDisciplines]: "other disciplines",
};

/** Most evidence entries one preference may carry; the backend enforces the same limit. */
export const TASTE_EVIDENCE_MAX_PER_PREFERENCE = 3;

/** Most characters one evidence excerpt may hold; the backend enforces the same limit. */
export const TASTE_EVIDENCE_EXCERPT_MAX_CHARACTERS = 300;

/** Most characters one example may hold; the backend enforces the same limit. */
export const TASTE_EXAMPLE_MAX_CHARACTERS = 300;

/**
 * Evidence entries per preference, then whether examples are kept, for each resend to a backend that still counts them
 * against the allowance and refuses the upload for size.
 */
export const TASTE_LEGACY_SIZE_FALLBACK_STEPS: readonly ITasteLegacySizeFallbackStep[] = [
  { evidencePerPreference: 1, isExamplesKept: true },
  { evidencePerPreference: 1, isExamplesKept: false },
];

/** Section name used for the user-wide section in budget reports. */
export const TASTE_USER_SECTION_NAME = "user";

/** Text that replaces each redacted span. */
export const TASTE_REDACTION_MARKER = "[REDACTED]";

/**
 * English profanity, masked in uploaded text only. Whole words, so a word that merely contains one is left
 * alone; the one stem no ordinary word contains also matches inside longer words.
 */
export const TASTE_PROFANITY_PATTERN =
  /\b(?:\w*fuck\w*|(?:bull|horse|dip|ape)?shit(?:s|ty|tier|tiest|ting|ted|show|hole|holes|load)?|(?:ass|arse)(?:es|hole|holes|hat|hats)?|(?:jack|dumb|smart)ass(?:es)?|bitch(?:es|y|ing|ed)?|bastards?|(?:god)?damn(?:ed|it)?|crap(?:s|py|pier|piest)?|dickheads?|piss(?:ed|es|ing)?|cunts?|bollocks|wankers?|twats?|wtf|stfu|ffs|omfg)\b/gi;

/** Character that stands in for each hidden letter of a masked word, after its first. */
export const TASTE_PROFANITY_MASK_CHARACTER = "*";

/**
 * Spans removed from every uploaded text before upload. Each pattern is global so every occurrence is
 * replaced. Order matters: a private key block goes first so no later pattern cuts it into
 * pieces, and `key=value` pairs go next so a token they carry is redacted once, with its key.
 */
export const TASTE_REDACTION_PATTERNS: readonly RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\b(password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|client[_-]?secret|credential|session)s?\s*[=:]\s*\S+/gi,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g,
  /\bbearer\s+[A-Za-z0-9._~+/=-]{8,}/gi,
  /[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]+@\S*/gi,
  /\b(sk|pk|rk)_(live|test)_[A-Za-z0-9]{8,}/g,
  /\bsk-[A-Za-z0-9_-]{16,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bglpat-[A-Za-z0-9_-]{20,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{35}\b/g,
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
  /\b(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{32,}\b/g,
];

/**
 * Phone numbers, screened from captured chat only. Each needs a leading `+` or a separated
 * 3-3-4 grouping, so dates, versions and plain counts are left alone.
 */
export const TASTE_CAPTURE_PHONE_PATTERNS: readonly RegExp[] = [
  /(?<![\w+])\+\d(?:[\s().-]{0,2}\d){7,14}(?!\d)/g,
  /(?<![\w.-])(?:\(\d{3}\)\s?|\d{3}[\s.-])\d{3}[\s.-]\d{4}(?![\w-])/g,
];
