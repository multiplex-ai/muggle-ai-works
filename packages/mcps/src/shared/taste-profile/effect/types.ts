/**
 * Shapes for taste effect: which preferences consumers applied, what came of it, and comparison results. Local only.
 */

import type { TasteDisciplineId } from "../types.js";

/** Who read taste and applied it to a piece of work. Values match the shared contract. */
export enum TasteConsumer {
  /** A Muggle Test run choosing its steps. */
  Studio = "Studio",
  /** A coding agent designing, writing or reviewing code. */
  CodingAgent = "CodingAgent",
  /** An agent drafting or revising an email. */
  EmailDrafting = "EmailDrafting",
  /** The video deliverable check judging a render. */
  VideoCheck = "VideoCheck",
  /** The email deliverable check judging a rendered message. */
  EmailCheck = "EmailCheck",
  /** The artifact check judging what an agent made or changed at the end of its turn; never recorded by the agent. */
  ArtifactCheck = "ArtifactCheck",
}

/** Why the agent kept a violation the artifact check found instead of fixing it. */
export enum TasteKeptViolationReason {
  /** The user's instruction in this session asked for it. */
  SessionInstruction = "SessionInstruction",
  /** The repository's written standards ask for it. */
  RepositoryStandard = "RepositoryStandard",
  /** The work does not break the rule: the finding is disputed. */
  NotAViolation = "NotAViolation",
}

/** What came of applying one preference. Values match the shared contract. */
export enum TasteApplicationOutcome {
  /** A consumer that only steers used it; exposure, not proof of following. */
  Applied = "Applied",
  /** A judging consumer found the work held to it. */
  Held = "Held",
  /** A judging consumer found the work broke it. */
  Violated = "Violated",
  /** The work could not show it, such as motion in a still frame. */
  NotObservable = "NotObservable",
}

/** One consumer applying one preference to one piece of work. */
export interface ITasteApplication {
  preferenceId: string;
  consumer: TasteConsumer;
  outcome: TasteApplicationOutcome;
  /** The work it was applied to, e.g. a PR URL, a branch or a file. */
  ref?: string;
  /** ISO-8601 time the application was recorded. */
  recordedAt: string;
  /** ISO-8601 time a merge moved the application to the surviving preference; absent until one does. */
  updatedAt?: string;
  /** Discipline of the artifact the artifact check judged; General rows join every one. */
  artifactDisciplineId?: TasteDisciplineId;
  /** Why the agent kept a violation it did not fix; set only on a Violated application from the artifact check. */
  keptReason?: TasteKeptViolationReason;
  /** The agent's own words for the kept violation. Local only. */
  keptNote?: string;
}

/** A Violated application from the artifact check that the agent kept, found by its row, artifact and judgment time. */
export interface ITasteKeptViolationAnnotation {
  preferenceId: string;
  ref: string;
  /** ISO-8601 time of the judgment the application recorded. */
  recordedAt: string;
  keptReason: TasteKeptViolationReason;
  keptNote: string;
}

/** What a consumer reports after applying taste to one piece of work. */
export interface ITasteApplicationReport {
  preferenceIds: string[];
  consumer: TasteConsumer;
  outcome: TasteApplicationOutcome;
  ref?: string;
}

/**
 * What recording one application report did.
 *
 * Output shape: `{ recordedCount: 2, unknownPreferenceIds: ["tp_000000000000"] }`
 */
export interface ITasteApplicationRecordResult {
  recordedCount: number;
  /** Ids the local profile does not hold; nothing is recorded for them. */
  unknownPreferenceIds: string[];
}

/** One preference's result in one comparison run: how often each arm followed it across its situations. */
export interface ITasteComparisonResult {
  preferenceId: string;
  discipline: TasteDisciplineId;
  /** Situations the judge found the preference applicable to. */
  situationCount: number;
  /** Situations where the output made with the profile followed it. */
  withProfileFollowedCount: number;
  /** Situations where the output made without the profile followed it. */
  withoutProfileFollowedCount: number;
  /** Absolute path of the comparison's dated report. */
  reportPath: string;
  /** ISO-8601 time the comparison ran; shared by every result of one run. */
  comparedAt: string;
}

/**
 * The newest comparison run across all preferences.
 *
 * Output shape: `{ comparedAt: "2026-12-14T10:00:00.000Z", reportPath: "/home/u/.muggle-ai/taste/effect/reports/2026-12-14.md", overallDifference: 0.35 }`
 */
export interface ITasteComparisonRunSummary {
  comparedAt: string;
  reportPath: string;
  /** Share of situations the profile moved toward the user's taste, from -1 to 1: with-profile follow rate minus without. */
  overallDifference: number;
}

/**
 * Effect of one preference.
 *
 * Output shape: `{ preferenceId: "tp_0123456789ab", applicationCount: 4, heldCount: 2, violatedCount: 1, repeatCorrectionCount: 3, recentRepeatCorrectionCount: 2, priorRepeatCorrectionCount: 1, lastComparisonDifference: 0.5, isNotTakingHold: true, isDeadWeight: false }`
 */
export interface ITastePreferenceEffect {
  preferenceId: string;
  /** Every application recorded for it, whatever the outcome. */
  applicationCount: number;
  heldCount: number;
  violatedCount: number;
  /** Repeat corrections since its first supporting signal. */
  repeatCorrectionCount: number;
  /** Repeat corrections in the last two weeks. */
  recentRepeatCorrectionCount: number;
  /** Repeat corrections in the two weeks before those. */
  priorRepeatCorrectionCount: number;
  /** Its last comparison's with-profile follow rate minus the without-profile one; absent when never compared. */
  lastComparisonDifference?: number;
  /** Repeat corrections since the day it entered the profile held steady or rose over the last two weeks: its wording, context or consumer needs attention. */
  isNotTakingHold: boolean;
  /** Its last comparison found the agent follows it without the profile: a candidate to drop. */
  isDeadWeight: boolean;
  /** Artifacts the artifact check judged it on for the first time, in the last two weeks. */
  firstJudgmentCount: number;
  /** Of those, the ones it was violated at: it was read and still did not steer the work. */
  firstJudgmentViolatedCount: number;
  /** Violated at more than half of at least three first judgments in the last two weeks: not taking hold. */
  isViolatedAtFirstJudgment: boolean;
  /** Repeat corrections on an artifact the artifact check had judged it held on, counted against the check. */
  missedViolationCount: number;
}

/**
 * The artifact check's record for one discipline over the window: what it judged, and how often the agent disputed a
 * finding or the user corrected what it passed.
 *
 * Output shape: `{ judgedCount: 12, violatedCount: 3, disputedCount: 1, missedViolationCount: 0 }`
 */
export interface ITasteArtifactCheckDisciplineRecord {
  judgedCount: number;
  violatedCount: number;
  /** Violations the agent kept as not a violation. */
  disputedCount: number;
  missedViolationCount: number;
}

/**
 * What the artifact check judged in the window, overall and per artifact discipline.
 *
 * Output shape: `{ judgedCount: 20, heldCount: 15, violatedCount: 4, notObservableCount: 1, keptCount: 1, disciplineRecords: { Writing: {...} } }`
 */
export interface ITasteArtifactCheckSummary {
  judgedCount: number;
  heldCount: number;
  violatedCount: number;
  notObservableCount: number;
  /** Violations the agent kept with a reason. */
  keptCount: number;
  disciplineRecords: Record<string, ITasteArtifactCheckDisciplineRecord>;
}

/**
 * One corrective signal that a preference's context entry references, given after the preference first appeared.
 *
 * Output shape: `{ recordedAt: "2026-12-20T10:00:00.000Z", sourceRef: "https://github.com/o/r/pull/7#discussion_r1" }`
 */
export interface ITasteRepeatCorrectionSource {
  recordedAt: string;
  sourceRef?: string;
}

/**
 * Effect of the whole profile, for the top of the view, with each preference's effect keyed by id.
 *
 * Output shape: `{ windowDays: 14, appliedPreferenceCount: 5, heldCount: 3, violatedCount: 1, recentRepeatCorrectionCount: 2, priorRepeatCorrectionCount: 4, lastComparison: {...}, preferenceEffects: { "tp_0123456789ab": {...} } }`
 */
export interface ITasteEffectSummary {
  windowDays: number;
  /** Distinct preferences applied in the window. */
  appliedPreferenceCount: number;
  /** Applications in the window that held. */
  heldCount: number;
  /** Applications in the window that were violated. */
  violatedCount: number;
  recentRepeatCorrectionCount: number;
  priorRepeatCorrectionCount: number;
  lastComparison?: ITasteComparisonRunSummary;
  /** The artifact check's outcomes in the window. */
  artifactCheck: ITasteArtifactCheckSummary;
  preferenceEffects: Record<string, ITastePreferenceEffect>;
}
