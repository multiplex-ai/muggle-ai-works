/**
 * Shapes for the taste profile: the local signal journal and the distilled profile.
 */

import type { ITasteEffectSummary } from "./effect/types.js";

/** Area of product taste a preference speaks to. Values match the prompt-service contract. */
export enum TasteCategory {
  /** How things are named: identifiers, labels, terminology. */
  Naming = "Naming",
  /** Layout, color, spacing, typography. */
  VisualDesign = "VisualDesign",
  /** How controls and flows behave. */
  Interaction = "Interaction",
  /** Wording and tone of user-facing text. */
  Copy = "Copy",
  /** How the team likes work to proceed: PRs, reviews, process. */
  Workflow = "Workflow",
  /** What the team counts as a defect. */
  QualityBar = "QualityBar",
}

/** Muggle flow a taste signal was captured from. */
export enum TasteSignalKind {
  /** A pull request review comment that a muggle-do cycle addressed. */
  ReviewComment = "ReviewComment",
  /** E2E feedback the user submitted on a generated test script. */
  E2eFeedback = "E2eFeedback",
  /** The goal and acceptance criteria of a request the user approved. */
  ApprovedRequest = "ApprovedRequest",
  /** A choice or rejection captured from the user's coding-agent chat; stays on the machine. */
  ChatChoice = "ChatChoice",
}

/** Whether the user chose something or turned it down. */
export enum TastePolarity {
  /** The user chose, asked for or approved it. */
  Preferred = "Preferred",
  /** The user turned it down or corrected it. */
  Rejected = "Rejected",
}

/** What a chat choice or a preference is about; only Product and Writing reach runs, and WayOfWorking never leaves the machine. Values match the prompt-service contract. */
export enum TasteSubject {
  /** The product being built. */
  Product = "Product",
  /** Wording, documents and copy. */
  Writing = "Writing",
  /** How the user likes work to be done. */
  WayOfWorking = "WayOfWorking",
}

/** Kind of work a taste belongs to; a consumer applies only its own discipline's taste plus General. Values match the prompt-service contract. */
export enum TasteDiscipline {
  /** Web application user interfaces. */
  WebUi = "WebUi",
  /** Native or mobile application user interfaces. */
  MobileApp = "MobileApp",
  /** Cutting, pacing and finishing video. */
  VideoEditing = "VideoEditing",
  /** Generated images and visual assets. */
  ImageGeneration = "ImageGeneration",
  /** How code is written, structured and reviewed; read by coding agents, never by runs. */
  Code = "Code",
  /** Emails the user or their product sends; read by agents that draft emails, never by runs. */
  Email = "Email",
  /** Taste whose supporting signals span two or more disciplines. */
  General = "General",
}

/** One piece of evidence of taste, as written to the local journal. Never uploaded. */
export interface ITasteSignal {
  kind: TasteSignalKind;
  /** Discipline of the work the signal came from; a signal without one counts as WebUi. */
  discipline?: TasteDiscipline;
  /** The user's own words, or the approved goal and criteria. */
  text: string;
  /** Muggle Test project the signal belongs to; absent for a user-wide signal. */
  projectId?: string;
  /** How the flow classified the signal, e.g. a review comment's classification. */
  classification?: string;
  /** Where the signal came from, e.g. a PR or run reference. */
  sourceRef?: string;
  /** Whether the user chose or turned down what was decided; set on chat choices. */
  polarity?: TastePolarity;
  /** What a chat choice is about. */
  subject?: TasteSubject;
  /** Short description of what was decided or answered; stays on the machine. */
  decided?: string;
  /** Set on a review comment Muggle Watch collected, as opposed to one a muggle-do cycle recorded. */
  isCollected?: boolean;
  /** What the user turned down, in the words it was shown to them. */
  rejectedSample?: string;
  /** ISO-8601 time the signal was recorded. */
  recordedAt: string;
}

/** Fields a caller provides when appending a signal; the journal stamps `recordedAt` when it is left out. */
export type TasteSignalInput = Omit<ITasteSignal, "recordedAt"> & { recordedAt?: string };

/**
 * A text after redaction.
 *
 * Output shape: `{ redactedText: "mail [REDACTED]", redactionCount: 1 }`
 */
export interface ITasteTextRedaction {
  redactedText: string;
  redactionCount: number;
}

/** Narrowing applied when listing journal signals. */
export interface ITasteSignalListFilter {
  projectId?: string;
  kind?: TasteSignalKind;
  /** Keep only the newest N signals, by recorded time. */
  limit?: number;
  /** Leave out this many of the newest first, to read older signals in turn. */
  offset?: number;
}

/** One signal a preference rests on, uploaded with it so the conclusion can be checked. */
export interface ITasteEvidence {
  kind: TasteSignalKind;
  /** Short excerpt of the signal in the user's own words; screened before upload. */
  excerpt: string;
  /** Where the signal came from, e.g. a PR or run reference. */
  sourceRef?: string;
  /** ISO-8601 time the signal was recorded. */
  recordedAt: string;
}

/** Two short concrete instances of a preference in its consumer's medium; no names, addresses, URLs or credentials. */
export interface ITastePreferenceExamples {
  /** An instance that follows the preference. */
  follows: string;
  /** An instance that breaks the preference. */
  breaks: string;
}

/**
 * Repeat corrections a preference received, keyed by the UTC day (`YYYY-MM-DD`) of each corrective signal.
 *
 * Output shape: `{ "2026-12-10": 2, "2026-12-13": 1 }`
 */
export type TasteRepeatCorrectionsByDay = Record<string, number>;

/** One distilled entry of the profile: the conclusion, where it holds, and what it rests on. */
export interface ITastePreference {
  /** Stable identity, `tp_` plus 12 lowercase hex characters; kept across builds, rewording and merges. Absent only on a legacy stored file. */
  id?: string;
  /** What the preference is about; absent on profiles built before subjects existed, which runs then withhold. */
  subject?: TasteSubject;
  /** The taste, phrased as guidance. */
  statement: string;
  /** The situation the conclusion was drawn from and where it holds; runs apply it only there. */
  appliesWhen: string;
  /** The newest supporting signals, newest first; one to three entries. */
  evidence: ITasteEvidence[];
  /** One instance that follows the preference and one that breaks it; screened before upload. Absent on profiles built before examples existed. */
  examples?: ITastePreferenceExamples;
  category: TasteCategory;
  /** Discipline the preference belongs to; a stored preference without one reads as WebUi. */
  discipline: TasteDiscipline;
  /** Number of signals supporting the preference; at least 1. */
  signalCount: number;
  /** ISO-8601 time the newest supporting signal was seen. */
  lastSeenAt: string;
  /** ISO-8601 time the preference first appeared in the profile; a corrective signal after it is a repeat correction. Local only. */
  firstSeenAt?: string;
  /** Corrective signals about the preference given after `firstSeenAt`; the sum of `repeatCorrectionsByDay`. Local only. */
  repeatCorrectionCount?: number;
  /** Repeat corrections per day, for the two-week trend. Local only. */
  repeatCorrectionsByDay?: TasteRepeatCorrectionsByDay;
}

/** A user-wide or per-project block of preferences. */
export interface ITasteSection {
  preferences: ITastePreference[];
  /** ISO-8601 time the section was distilled. */
  distilledAt: string;
}

/** The whole profile: one user-wide section plus a section per Muggle Test project id. */
export interface ITasteProfile {
  userSection: ITasteSection | null;
  projectSections: Record<string, ITasteSection>;
}

/** Sections to replace in a profile; sections left out are kept. */
export interface ITasteProfileSectionUpdate {
  userSection?: ITasteSection;
  projectSections?: Record<string, ITasteSection>;
}

/** Size allowance a preference counts against; each section has one of each, equally large. */
export enum TasteAllowance {
  /** Code preferences only. */
  Code = "Code",
  /** Every other discipline together. */
  OtherDisciplines = "OtherDisciplines",
}

/**
 * Characters a section spends from each allowance.
 *
 * Output shape: `{ Code: 1200, OtherDisciplines: 5400 }`
 */
export type TasteAllowanceCharacterCounts = Record<TasteAllowance, number>;

/** One allowance of a section whose statements, contexts, evidence excerpts and examples exceed the character budget. */
export interface ITasteSectionBudgetViolation {
  /** `user` for the user-wide section, otherwise the project id. */
  sectionName: string;
  allowance: TasteAllowance;
  characterCount: number;
}

/** Result of screening one section before upload. */
export interface ITasteSectionScreenResult {
  screenedSection: ITasteSection;
  redactionCount: number;
  /** Preferences left out because they stay on the machine: way-of-working and chat-derived ones. */
  keptLocalPreferenceCount: number;
}

/**
 * Result of screening a profile before upload.
 *
 * Output shape: `{ screenedProfile: { userSection, projectSections }, redactionCount: 2, keptLocalPreferenceCount: 3 }`
 */
export interface ITasteProfileScreenResult {
  screenedProfile: ITasteProfile;
  redactionCount: number;
  /** Preferences left out because they stay on the machine: way-of-working and chat-derived ones. */
  keptLocalPreferenceCount: number;
}

/**
 * How much one section would lose against the server copy if it were uploaded.
 *
 * Output shape: `{ sectionName: "user", serverPreferenceCount: 61, sentPreferenceCount: 9, serverSignalCount: 240, sentSignalCount: 31, droppedStatements: ["Keep types in their own file"] }`
 */
export interface ITasteSectionShrink {
  /** `user` for the user-wide section, otherwise the project id. */
  sectionName: string;
  serverPreferenceCount: number;
  sentPreferenceCount: number;
  /** Summed `signalCount` of the server copy's preferences. */
  serverSignalCount: number;
  /** Summed `signalCount` of the preferences that would be sent. */
  sentSignalCount: number;
  /** Statements of server preferences that no sent preference carries on by id or statement. */
  droppedStatements: string[];
}

/** What was last uploaded for one section. */
export interface ITasteSectionUploadState {
  /** ISO-8601 time the section was uploaded. */
  uploadedAt: string;
  /** Hash of the screened section's preferences as uploaded. */
  screenedSectionHash: string;
  /** Disciplines whose preferences were left out because the backend does not accept them. */
  heldBackDisciplines?: TasteDiscipline[];
}

/** Upload state per section, keyed by `user` for the user-wide section or by project id. */
export type TasteUploadState = Record<string, ITasteSectionUploadState>;

/** How a local section compares with the copy last uploaded for it. */
export enum TasteSectionUploadStatus {
  /** The section has never been uploaded. */
  NeverUploaded = "never-uploaded",
  /** The screened local section matches what was uploaded. */
  MatchesUploadedCopy = "matches-uploaded-copy",
  /** All but the held-back disciplines' preferences match what was uploaded; those stayed on the machine. */
  MatchesUploadedCopyExceptHeldBack = "matches-uploaded-copy-except-held-back",
  /** The screened local section differs from what was uploaded. */
  ChangedSinceUpload = "changed-since-upload",
}

/**
 * Upload status of one local section.
 *
 * Output shape: `{ status: "changed-since-upload", uploadedAt: "2026-11-17T10:00:00.000Z" }`
 */
export interface ITasteSectionUploadReport {
  status: TasteSectionUploadStatus;
  /** Absent when the section has never been uploaded. */
  uploadedAt?: string;
}

/**
 * The local profile with each section's upload status and where its readable copy lives.
 *
 * Output shape: `{ tasteProfile: { userSection, projectSections }, sectionUploadReports: { user: { status: "never-uploaded" } }, effectSummary: { windowDays: 14, ... }, viewPath: "/home/u/.muggle-ai/taste/profile.md" }`
 */
export interface ITasteProfileOverview {
  tasteProfile: ITasteProfile;
  sectionUploadReports: Record<string, ITasteSectionUploadReport>;
  /** Applications, repeat corrections and the last comparison, per preference and overall. */
  effectSummary: ITasteEffectSummary;
  viewPath: string;
}

/** What the upload gate decided for one upload attempt. */
export enum TasteProfileUploadDecision {
  /** Upload now. */
  Upload = "upload",
  /** The preference is `ask` and the user has not approved this upload. */
  NeedsConsent = "needs-consent",
  /** The preference is `never`. */
  Refuse = "refuse",
}
