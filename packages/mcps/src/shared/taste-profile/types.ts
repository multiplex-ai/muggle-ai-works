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

/** What a chat choice or a preference is about; only Product and Text reach runs, and WayOfWorking never leaves the machine. Values match the prompt-service contract. */
export enum TasteSubject {
  /** The product being built. */
  Product = "Product",
  /** The words, tone and structure of what the product or the company says, in any discipline. */
  Text = "Text",
  /** How the user likes work to be done. */
  WayOfWorking = "WayOfWorking",
}

/** A subject's former name, which older profiles store and older backends accept in its place. */
export enum TasteLegacySubject {
  /** The subject now named Text, renamed when Writing became a discipline. */
  Writing = "Writing",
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
  /** Documents: docs, specs, design docs, READMEs, skill files, pull request descriptions, release notes, decks and slide notes; never read by runs. */
  Writing = "Writing",
  /** Taste whose supporting signals span two or more disciplines. */
  General = "General",
}

/**
 * A preference's or signal's discipline: a built-in value, or a custom discipline's identifier (`td_` plus 12 lowercase
 * hex characters) the user defined.
 */
export type TasteDisciplineId = TasteDiscipline | string;

/** A discipline the user defined for a kind of work no built-in covers; kept on the machine and sent with each upload. */
export interface ITasteCustomDiscipline {
  /** `td_` plus 12 lowercase hex characters, generated at creation and fixed for life. */
  id: string;
  /** What the user calls the work, such as "Slide decks"; unique among every discipline's name, ignoring case. */
  name: string;
  /** What the work is about; classification files a signal under the discipline when it is mainly about this. */
  coversLine: string;
  /** ISO-8601 time the discipline was created. */
  createdAt: string;
  /** ISO-8601 time its name or covers line last changed. */
  updatedAt: string;
}

/** The custom disciplines file, with its own times. */
export interface ITasteCustomDisciplineFile extends ITasteFileTimes {
  customDisciplines: ITasteCustomDiscipline[];
}

/** What a rename changes of a custom discipline; a field left out stays. */
export interface ITasteCustomDisciplineEdit {
  name?: string;
  coversLine?: string;
}

/** Why a custom discipline change was refused; nothing is stored when it is. */
export enum TasteCustomDisciplineRefusalReason {
  /** The name matches a built-in or another custom discipline's name, ignoring case. */
  DuplicateName = "duplicate-name",
  /** No custom discipline has the given identifier. */
  UnknownDiscipline = "unknown-discipline",
}

/**
 * The outcome of creating, renaming or deleting a custom discipline.
 *
 * Output shape: `{ customDiscipline: { id: "td_4f1c2a9b7e03", name: "Slide decks", coversLine: "…", createdAt, updatedAt } }`
 * or `{ refusalReason: "duplicate-name", message: "…" }`
 */
export interface ITasteCustomDisciplineChange {
  customDiscipline?: ITasteCustomDiscipline;
  refusalReason?: TasteCustomDisciplineRefusalReason;
  message?: string;
  /** Preferences a delete removed from the local profile. */
  removedPreferenceCount?: number;
}

/** Where an estimated creation time came from, for a record stored before records carried one. Local only. */
export enum TasteTimeSource {
  /** The oldest supporting signal's recorded time. */
  Signal = "signal",
  /** The row's last-seen time. */
  LastSeen = "last-seen",
  /** The section's distilled time. */
  Distilled = "distilled",
  /** The file's modification time. */
  FileModified = "file-modified",
  /** The time the file was read, when no other source exists. */
  ReadTime = "read-time",
}

/** One piece of evidence of taste, as written to the local journal. Never uploaded. */
export interface ITasteSignal {
  /** The journal's identity for the signal; absent on signals journaled before signals had one. */
  id?: string;
  kind: TasteSignalKind;
  /** Discipline of the work the signal came from; a signal without one counts as WebUi. */
  discipline?: TasteDisciplineId;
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
  /** ISO-8601 time the journal received the signal, from its own clock; absent on a signal journaled before arrival times existed, which arrived at `recordedAt`. */
  journaledAt?: string;
}

/** Fields a caller provides when appending a signal; the journal stamps `id` and `recordedAt` when they are left out, and `journaledAt` always. */
export type TasteSignalInput = Omit<ITasteSignal, "id" | "recordedAt" | "journaledAt"> & { id?: string; recordedAt?: string };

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
  /** ISO-8601 time the pair was written; stamped by the profile write, never taken from the writer. */
  writtenAt?: string;
}

/**
 * Repeat corrections a preference received, keyed by the UTC day (`YYYY-MM-DD`) of each corrective signal.
 *
 * Output shape: `{ "2026-12-10": 2, "2026-12-13": 1 }`
 */
export type TasteRepeatCorrectionsByDay = Record<string, number>;

/** One row of the profile: what every consumer reads. Its context, examples and evidence live in its context entry. */
export interface ITastePreferenceRow {
  /** Stable identity, `tp_` plus 12 lowercase hex characters; kept across builds, rewording and merges. Absent only on a legacy stored file. */
  id?: string;
  /** What the preference is about; absent on profiles built before subjects existed, which runs then withhold. */
  subject?: TasteSubject;
  /** The rule, in keyword form. */
  statement: string;
  /** Where the rule holds, in keyword form; runs apply it only there. */
  appliesWhen: string;
  category: TasteCategory;
  /** Discipline the preference belongs to; a stored preference without one reads as WebUi. */
  discipline: TasteDisciplineId;
  /** Number of signals supporting the preference, derived by the profile write from the signals it references; at least 1. */
  signalCount: number;
  /** ISO-8601 time the newest supporting signal was recorded, derived by the profile write. */
  lastSeenAt: string;
  /** ISO-8601 time the earliest supporting signal was recorded, derived by the profile write; absent only on a row no signal is recorded for. A corrective signal after it is a repeat correction. */
  firstSeenAt?: string;
  /** ISO-8601 time the row entered the profile, stamped by the profile write; present on every stored row. Local only. */
  createdAt?: string;
  /** ISO-8601 time the rule, scope, classification or chat backing last changed, or a merge absorbed a row into it; present on every stored row. */
  updatedAt?: string;
  /** Where `createdAt` was estimated from, for a row stored before rows carried one. Local only. */
  createdAtSource?: TasteTimeSource;
  /** Corrective signals about the preference given after `firstSeenAt`; the sum of `repeatCorrectionsByDay`. Derived by the profile write. Local only. */
  repeatCorrectionCount?: number;
  /** Repeat corrections per day, for the two-week trend. Derived by the profile write. Local only. */
  repeatCorrectionsByDay?: TasteRepeatCorrectionsByDay;
  /** Whether any chat signal backs the preference, which keeps it on the machine. Local only. */
  isChatBacked?: boolean;
}

/**
 * One supporting signal a context entry names: by the journal's id, or by kind and recorded time for a signal journaled
 * before signals had ids.
 *
 * Output shape: `{ kind: "ReviewComment", recordedAt: "2026-12-10T09:00:00.000Z", signalId: "ts_3f9a1c2b7d4e" }`
 */
export interface ITasteSignalRef {
  kind: TasteSignalKind;
  /** ISO-8601 time the signal was recorded. */
  recordedAt: string;
  signalId?: string;
}

/** A preference a convergence merged into another: its identity and the rule it stated. */
export interface ITasteAbsorbedPreference {
  id: string;
  statement: string;
  /** ISO-8601 time of the merge; stamped by the profile write, never taken from the writer. */
  absorbedAt?: string;
}

/** The part of a preference read on demand, by row id: where it came from, its examples, its evidence, its signals. */
export interface ITasteContextEntry {
  preferenceId: string;
  /** The situation the rule was drawn from, in prose. */
  context: string;
  /** One instance that follows the rule and one that breaks it; screened before upload. */
  examples?: ITastePreferenceExamples;
  /** The newest supporting signals' excerpts, newest first; at most three. */
  evidence: ITasteEvidence[];
  /** Every supporting signal the builds folded in. */
  signalRefs: ITasteSignalRef[];
  /** Preferences merged into this one. */
  absorbed?: ITasteAbsorbedPreference[];
  /** ISO-8601 creation time: its row's `createdAt`. */
  createdAt?: string;
  /** ISO-8601 time its context, examples, evidence, signal references or absorbed list last changed. */
  updatedAt?: string;
  /** Where `createdAt` was estimated from; the row's source. */
  createdAtSource?: TasteTimeSource;
}

/** A row with its context entry's fields beside it, as a build writes a preference and the fold merges it. */
export interface ITasteJoinedPreference extends ITastePreferenceRow {
  /** The situation the rule was drawn from, in prose; a stored preference keeps its own when omitted. */
  context?: string;
  examples?: ITastePreferenceExamples;
  /** The newest supporting signals, newest first; at most three. */
  evidence: ITasteEvidence[];
  signalRefs?: ITasteSignalRef[];
  absorbed?: ITasteAbsorbedPreference[];
}

/**
 * A preference as a build writes it: the row and its context fields, without the support the write derives. Only a
 * preference restored from a seed sends a count and times, and they only raise what its references give.
 */
export interface ITasteWrittenPreference
  extends Omit<ITasteJoinedPreference, "signalCount" | "lastSeenAt" | "repeatCorrectionCount" | "repeatCorrectionsByDay"> {
  signalCount?: number;
  lastSeenAt?: string;
}

/** A section as a build writes it: its preferences; the write stamps the section's times, its distilled time included. */
export interface ITasteWrittenSection {
  preferences: ITasteWrittenPreference[];
}

/**
 * What one build writes: the sections it replaces, sections left out kept, and the signals it read and set aside.
 *
 * Output shape: `{ userSection: { preferences: [{ statement, …, signalRefs }] }, projectSections: {}, setAsideSignals: [{ kind: "ReviewComment", recordedAt, signalId: "ts_…" }] }`
 */
export interface ITasteProfileWrite {
  userSection?: ITasteWrittenSection;
  projectSections?: Record<string, ITasteWrittenSection>;
  /** Signals the build read and found no reusable taste in; with the ones it folded, they move the fold point. */
  setAsideSignals?: ITasteSignalRef[];
}

/**
 * A preference's support, as the profile write derives it from the signals the preference references.
 *
 * Output shape: `{ signalCount: 2, firstSeenAt: "2026-12-01T09:00:00.000Z", lastSeenAt: "2026-12-10T15:00:00.000Z", repeatCorrectionCount: 1, repeatCorrectionsByDay: { "2026-12-10": 1 } }`
 */
export interface ITasteSupport {
  signalCount: number;
  /** Absent only when the preference has no reference and no stored or seed time. */
  firstSeenAt?: string;
  lastSeenAt: string;
  repeatCorrectionCount: number;
  repeatCorrectionsByDay: TasteRepeatCorrectionsByDay;
}

/** The support fields a stored row carries, as the write reads them back. */
export type TasteStoredSupport = Pick<
  ITastePreferenceRow,
  "signalCount" | "lastSeenAt" | "firstSeenAt" | "repeatCorrectionCount" | "repeatCorrectionsByDay"
>;

/** The journal indexed for resolving references, read once per write. */
export interface ITasteSignalIndex {
  /** Each signal by its reference key: its id, or its kind and recorded time when it has none. */
  signalsByRefKey: ReadonlyMap<string, ITasteSignal>;
  /** The signals sharing each kind and recorded time, in journal order. */
  signalsByKindTime: ReadonlyMap<string, readonly ITasteSignal[]>;
}

/**
 * Each section's fold point, keyed by `user` or a project id, a project without a section included: the arrival time
 * through which builds folded or set aside every new signal of that section. A section without one starts at the
 * beginning of the journal.
 *
 * Output shape: `{ user: "2026-12-29T18:04:11.120Z", p1: "2026-12-20T09:00:00.000Z" }`
 */
export type TasteFoldPoints = Record<string, string>;

/** The fold state file: every section's fold point, kept on the machine, with the file's times. */
export interface ITasteFoldState extends ITasteFileTimes {
  foldPoints: TasteFoldPoints;
}

/**
 * What a build's journal read and its write both start from: the stored profile with every reference named as the
 * journal names it, the journal indexed, and the signals no build has accounted for yet.
 */
export interface ITasteFoldBasis {
  /** The stored rows joined with their entries, every reference resolved against the journal. */
  storedProfile: ITasteProfile<ITasteJoinedPreference>;
  signalIndex: ITasteSignalIndex;
  /** The keys of every reference the stored profile holds. */
  storedSignalRefKeys: ReadonlySet<string>;
  /** Each section's fold point before the write. */
  foldPoints: TasteFoldPoints;
  /** The signals new before the write. */
  newSignals: ITasteSignal[];
}

/** One preference as uploaded and as the backend stores it: the row's shared fields with its examples and evidence inline. */
export interface ITasteUploadedPreference {
  id?: string;
  /** The former name only in a resend to a backend that refuses the current one. */
  subject?: TasteSubject | TasteLegacySubject;
  statement: string;
  appliesWhen: string;
  /** One to three screened excerpts. */
  evidence: ITasteEvidence[];
  examples?: ITastePreferenceExamples;
  category: TasteCategory;
  discipline: TasteDisciplineId;
  signalCount: number;
  lastSeenAt: string;
  /** ISO-8601 time the preference's earliest supporting signal was recorded. */
  firstSeenAt?: string;
  /** ISO-8601 time the preference's own content last changed. */
  updatedAt?: string;
}

/** A user-wide or per-project block of preferences: rows locally, joined or uploaded preferences where named. */
export interface ITasteSection<TPreference = ITastePreferenceRow> {
  preferences: TPreference[];
  /** ISO-8601 time the section was distilled: the time of the last build's write to it, stamped by that write. */
  distilledAt: string;
  /** ISO-8601 time the section first existed; present on every stored section. */
  createdAt?: string;
  /** ISO-8601 time a row or context entry in it was last added, changed or removed; present on every stored section. */
  updatedAt?: string;
  /** Where `createdAt` was estimated from, for a section stored before sections carried one. Local only. */
  createdAtSource?: TasteTimeSource;
  /** ISO-8601 time the backend received the section, from its own clock; set only on a copy the backend returns. */
  uploadedAt?: string;
}

/**
 * Creation and last-change times at the root of a stored taste file.
 *
 * Output shape: `{ createdAt: "2026-11-13T09:00:00.000Z", updatedAt: "2026-12-16T08:00:00.000Z" }`
 */
export interface ITasteFileTimes {
  /** ISO-8601 time the file was first written. */
  createdAt?: string;
  /** ISO-8601 time the file's content last changed. */
  updatedAt?: string;
  /** Where `createdAt` was estimated from, for a file written before files carried one. */
  createdAtSource?: TasteTimeSource;
}

/**
 * What a legacy backfill falls back on when a stored record has no time of its own.
 *
 * Output shape: `{ profileModifiedAt: "2026-12-01T08:00:00.000Z", contextModifiedAt: "2026-12-01T08:00:00.000Z", readAt: "2026-12-16T09:00:00.000Z" }`
 */
export interface ITasteTimeBackfillSources {
  /** profile.json's modification time; absent when it cannot be read. */
  profileModifiedAt?: string;
  /** context.json's modification time; absent when it cannot be read. */
  contextModifiedAt?: string;
  /** ISO-8601 time of the read, the last resort. */
  readAt: string;
}

/**
 * A creation time with where it came from.
 *
 * Output shape: `{ createdAt: "2026-11-20T10:00:00.000Z", createdAtSource: "signal" }`
 */
export interface ITasteCreationTime {
  createdAt: string;
  /** Absent when the time was recorded rather than estimated. */
  createdAtSource?: TasteTimeSource;
}

/** The whole profile: one user-wide section plus a section per Muggle Test project id, with the file's times. */
export interface ITasteProfile<TPreference = ITastePreferenceRow> extends ITasteFileTimes {
  userSection: ITasteSection<TPreference> | null;
  projectSections: Record<string, ITasteSection<TPreference>>;
}

/** Sections to replace in a profile; sections left out are kept. */
export interface ITasteProfileSectionUpdate<TPreference = ITastePreferenceRow> {
  userSection?: ITasteSection<TPreference>;
  projectSections?: Record<string, ITasteSection<TPreference>>;
}

/** One section's context entries, keyed by preference id. */
export type TasteSectionContext = Record<string, ITasteContextEntry>;

/** The context file: one section context per profile section, keyed the same way, with the file's times. */
export interface ITasteProfileContext extends ITasteFileTimes {
  userSection: TasteSectionContext | null;
  projectSections: Record<string, TasteSectionContext>;
}

/**
 * The stored profile with its context file.
 *
 * Output shape: `{ tasteProfile: { userSection, projectSections }, tasteContext: { userSection: { tp_…: entry }, projectSections: {} } }`
 */
export interface ITasteStoredProfile {
  tasteProfile: ITasteProfile;
  tasteContext: ITasteProfileContext;
}

/** A stored preference a build folds into another under the other's id. */
export interface ITastePreferenceMerge {
  /** The id that is absorbed and retired. */
  preferenceId: string;
  /** The surviving id, which keeps its identity. */
  intoPreferenceId: string;
}

/** What a build removes on purpose: ids it retires outright and ids it merges into others. */
export interface ITastePreferenceRetirement {
  /** Deleted by the user or overturned by newer signals. */
  retiredPreferenceIds: readonly string[];
  mergedPreferences: readonly ITastePreferenceMerge[];
}

/**
 * One convergence a fold made, for the build report.
 *
 * Output shape: `{ sectionName: "user", survivorId: "tp_…", absorbed: [{ id: "tp_…", statement: "…" }], statementBefore: "…", statementAfter: "…" }`
 */
export interface ITasteConvergence {
  sectionName: string;
  survivorId: string;
  absorbed: ITasteAbsorbedPreference[];
  statementBefore: string;
  statementAfter: string;
}

/** Why a requested merge or row was refused; nothing is written when any is. */
export enum TasteFoldRefusalReason {
  /** The merged id is not a stored preference of the section. */
  UnknownMergedPreference = "unknown-merged-preference",
  /** The surviving id is in neither the stored section nor the write. */
  UnknownSurvivingPreference = "unknown-surviving-preference",
  /** The write repeats an id it also merges away. */
  MergedPreferenceStillWritten = "merged-preference-still-written",
  /** The two differ in discipline or subject. */
  MergeAcrossClassification = "merge-across-classification",
  /** One is chat-backed and the other is not, so the merge would change what leaves the machine. */
  MergeAcrossChatBacking = "merge-across-chat-backing",
  /** A new preference arrived without evidence, so it would have no context entry. */
  MissingContext = "missing-context",
}

/**
 * One refusal from a fold.
 *
 * Output shape: `{ sectionName: "user", reason: "merge-across-chat-backing", preferenceRef: "tp_… into tp_…" }`
 */
export interface ITasteFoldRefusal {
  sectionName: string;
  reason: TasteFoldRefusalReason;
  /** The ids of a refused merge, or the statement of a refused row. */
  preferenceRef: string;
}

/** A section folded with what the build sent, and the convergences and refusals that came of it. */
export interface ITasteSectionFoldResult {
  foldedSection: ITasteSection<ITasteJoinedPreference>;
  convergences: ITasteConvergence[];
  refusals: ITasteFoldRefusal[];
}

/** Sections folded for a write, with every convergence and refusal across them. */
export interface ITasteProfileFoldResult {
  foldedSections: ITasteProfileSectionUpdate<ITasteJoinedPreference>;
  convergences: ITasteConvergence[];
  refusals: ITasteFoldRefusal[];
}

/**
 * A written row that misses the wording bar: over a word limit or using a vague term.
 *
 * Output shape: `{ sectionName: "user", statement: "Make sure buttons look clean", problems: ["vague term \"clean\""] }`
 */
export interface ITasteRowWordingFault {
  sectionName: string;
  statement: string;
  problems: string[];
}

/**
 * What a write would store, before it is stored: the folded sections, the fold points after it, and everything that
 * refuses them.
 *
 * Output shape: `{ foldResult: { foldedSections, convergences, refusals }, foldPoints: { user: "…" }, writtenAt: "…", unknownSignalIds: [], unknownDisciplineIds: [], missingSubjectPreferenceIds: [], wordingFaults: [], overBudgetSections: [] }`
 */
export interface ITasteProfileWritePlan {
  foldResult: ITasteProfileFoldResult;
  /** Every section's fold point once the write is stored. */
  foldPoints: TasteFoldPoints;
  /** The write's single clock reading: each time it stamps, the sections' distilled time included. */
  writtenAt: string;
  /** Signal ids the write's references or set-aside entries name that neither the journal nor the stored profile holds. */
  unknownSignalIds: string[];
  /** Custom discipline identifiers written rows name that no definition holds. */
  unknownDisciplineIds: string[];
  /** Preferences a named section would keep without a subject: each id, or a new preference's statement. */
  missingSubjectPreferenceIds: string[];
  wordingFaults: ITasteRowWordingFault[];
  overBudgetSections: ITasteSectionBudgetViolation[];
}

/** Why the profile set tool wrote nothing. */
export enum TasteProfileWriteError {
  /** A reference or set-aside entry names a signal id the journal does not hold. */
  UnknownSignal = "UNKNOWN_SIGNAL",
  /** A written row names a custom discipline no definition holds. */
  UnknownDiscipline = "UNKNOWN_DISCIPLINE",
  /** A merge or a new row was refused; see the refusals. */
  FoldRefused = "FOLD_REFUSED",
  /** A named section would keep a preference without a subject. */
  MissingSubject = "MISSING_SUBJECT",
  /** A written row misses the wording bar. */
  Wording = "WORDING",
  /** An allowance is still over the budget once folded. */
  OverBudget = "OVER_BUDGET",
}

/**
 * The set tool's answer when it writes nothing.
 *
 * Output shape: `{ error: "WORDING", message: "…", wordingFaults: [{ sectionName, statement, problems }] }`
 */
export interface ITasteProfileWriteRefusal {
  error: TasteProfileWriteError;
  message: string;
  refusals?: ITasteFoldRefusal[];
  unknownSignalIds?: string[];
  unknownDisciplineIds?: string[];
  missingSubjectPreferenceIds?: string[];
  wordingFaults?: ITasteRowWordingFault[];
  overBudgetSections?: ITasteSectionBudgetViolation[];
}

/**
 * The last build that could not fit an allowance after every merge: it wrote nothing.
 *
 * Output shape: `{ recordedAt: "2026-12-16T02:00:00.000Z", overBudgetSections: [{ sectionName: "user", allowance: "OtherDisciplines", characterCount: 8450 }] }`
 */
export interface ITasteBuildOverflow {
  recordedAt: string;
  overBudgetSections: ITasteSectionBudgetViolation[];
}

/** One signal reference with the journaled signal it names, or `signal: null` when it is no longer journaled. */
export interface ITasteResolvedSignal {
  signalRef: ITasteSignalRef;
  signal: ITasteSignal | null;
}

/**
 * One context entry resolved for a reader, with the journaled signals it names when asked for.
 *
 * Output shape: `{ entry: { preferenceId, context, examples, evidence, signalRefs, absorbed }, signals: [{ signalRef, signal }] }`
 */
export interface ITasteResolvedContext {
  entry: ITasteContextEntry;
  /** Each referenced signal; present when signals were asked for. */
  signals?: ITasteResolvedSignal[];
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

/** One allowance of a section whose rules and scopes exceed the character budget. */
export interface ITasteSectionBudgetViolation {
  /** `user` for the user-wide section, otherwise the project id. */
  sectionName: string;
  allowance: TasteAllowance;
  characterCount: number;
}

/** Result of screening one section before upload. */
export interface ITasteSectionScreenResult {
  screenedSection: ITasteSection<ITasteUploadedPreference>;
  redactionCount: number;
  /** Preferences left out: way-of-working ones, chat-derived ones unless chat upload is allowed, and any without evidence. */
  keptLocalPreferenceCount: number;
  /** Chat-derived preferences left out only because chat upload is not allowed; zero when it is. */
  keptLocalChatPreferenceCount: number;
}

/**
 * Custom discipline definitions screened before upload: names and covers lines redacted and masked as preferences are.
 *
 * Output shape: `{ screenedDisciplines: [{ id: "td_4f1c2a9b7e03", name: "Slide decks", coversLine: "…", createdAt, updatedAt }], redactionCount: 0 }`
 */
export interface ITasteCustomDisciplineScreenResult {
  screenedDisciplines: ITasteCustomDiscipline[];
  redactionCount: number;
}

/**
 * Result of screening a profile before upload.
 *
 * Output shape: `{ screenedProfile: { userSection, projectSections }, redactionCount: 2, keptLocalPreferenceCount: 3, keptLocalChatPreferenceCount: 1 }`
 */
export interface ITasteProfileScreenResult {
  screenedProfile: ITasteProfile<ITasteUploadedPreference>;
  redactionCount: number;
  /** Preferences left out: way-of-working ones, chat-derived ones unless chat upload is allowed, and any without evidence. */
  keptLocalPreferenceCount: number;
  /** Chat-derived preferences left out only because chat upload is not allowed; zero when it is. */
  keptLocalChatPreferenceCount: number;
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
  /** Statements of server preferences that no sent preference carries on by id or statement, nor absorbed. */
  droppedStatements: string[];
}

/** What was last uploaded for one section. */
export interface ITasteSectionUploadState {
  /** ISO-8601 time the backend received the section, or this machine's time when the backend returned none. */
  uploadedAt: string;
  /** Hash of the screened section's preferences as uploaded. */
  screenedSectionHash: string;
  /** Disciplines whose preferences were left out because the backend does not accept them. */
  heldBackDisciplines?: TasteDisciplineId[];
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
 * Output shape: `{ tasteProfile: { userSection, projectSections }, customDisciplines: [{ id: "td_4f1c2a9b7e03", name: "Slide decks", ... }], sectionUploadReports: { user: { status: "never-uploaded" } }, effectSummary: { windowDays: 14, ... }, viewPath: "/home/u/.muggle-ai/taste/profile.md" }`
 */
export interface ITasteProfileOverview {
  tasteProfile: ITasteProfile;
  tasteContext: ITasteProfileContext;
  /** The user's custom disciplines, in name order. */
  customDisciplines: ITasteCustomDiscipline[];
  sectionUploadReports: Record<string, ITasteSectionUploadReport>;
  /** Applications, repeat corrections and the last comparison, per preference and overall. */
  effectSummary: ITasteEffectSummary;
  /** The last build that could not fit an allowance; absent once a build fits. */
  buildOverflow?: ITasteBuildOverflow;
  viewPath: string;
}

/** One smaller resend for a backend that still counts evidence and examples against the allowance. */
export interface ITasteLegacySizeFallbackStep {
  /** Newest evidence entries kept per preference. */
  evidencePerPreference: number;
  isExamplesKept: boolean;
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
