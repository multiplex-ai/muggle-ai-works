/**
 * Records what consumers did with taste and summarizes its effect per preference and for the whole profile.
 */

import { findNamedSectionContext, listNamedTasteSections } from "../taste-named-sections.js";
import { isRepeatCorrection, selectRepeatCorrectionsAfterDay, sumRepeatCorrections, toTasteCorrectionDay } from "../taste-repeat-corrections.js";
import { resolveTasteSignalRefs } from "../taste-signal-journal.js";
import type { ITastePreferenceRow, ITasteProfile, ITasteProfileContext, ITasteSignalRef } from "../types.js";
import {
  TASTE_EFFECT_DAY_MS,
  TASTE_EFFECT_WINDOW_DAYS,
  TASTE_FIRST_JUDGMENT_MIN_COUNT,
  TASTE_UNKNOWN_ARTIFACT_DISCIPLINE,
} from "./constants.js";
import {
  appendTasteApplications,
  appendTasteComparisonResults,
  listTasteApplications,
  listTasteComparisonResults,
} from "./taste-effect-store.js";
import {
  TasteApplicationOutcome,
  TasteConsumer,
  TasteKeptViolationReason,
  type ITasteApplication,
  type ITasteApplicationRecordResult,
  type ITasteApplicationReport,
  type ITasteArtifactCheckDisciplineRecord,
  type ITasteArtifactCheckSummary,
  type ITasteComparisonResult,
  type ITasteComparisonRunSummary,
  type ITasteEffectSummary,
  type ITastePreferenceEffect,
  type ITasteRepeatCorrectionSource,
} from "./types.js";

/** Corrective signals each preference received after it first appeared, keyed by preference id. */
type TasteRepeatCorrectionSources = Readonly<Record<string, readonly ITasteRepeatCorrectionSource[]>>;

interface IMissedViolation {
  heldApplication: ITasteApplication;
  correction: ITasteRepeatCorrectionSource;
}

interface IEffectWindowDays {
  recentFromDay: string;
  priorFromDay: string;
  priorToDay: string;
  todayDay: string;
}

function listProfilePreferences(tasteProfile: ITasteProfile): ITastePreferenceRow[] {
  return listNamedTasteSections(tasteProfile).flatMap(([, tasteSection]) => tasteSection.preferences);
}

function resolveEffectWindowDays(now: Date): IEffectWindowDays {
  const dayBefore = (dayCount: number): string =>
    toTasteCorrectionDay(new Date(now.getTime() - dayCount * TASTE_EFFECT_DAY_MS).toISOString());
  return {
    todayDay: dayBefore(0),
    recentFromDay: dayBefore(TASTE_EFFECT_WINDOW_DAYS - 1),
    priorToDay: dayBefore(TASTE_EFFECT_WINDOW_DAYS),
    priorFromDay: dayBefore(2 * TASTE_EFFECT_WINDOW_DAYS - 1),
  };
}

function resolveComparisonDifference(comparisonResult: ITasteComparisonResult): number {
  if (comparisonResult.situationCount === 0) {
    return 0;
  }
  return (
    (comparisonResult.withProfileFollowedCount - comparisonResult.withoutProfileFollowedCount) /
    comparisonResult.situationCount
  );
}

function findLatestComparisonByPreference(
  comparisonResults: readonly ITasteComparisonResult[],
): Map<string, ITasteComparisonResult> {
  const latestByPreference = new Map<string, ITasteComparisonResult>();
  for (const comparisonResult of comparisonResults) {
    const knownResult = latestByPreference.get(comparisonResult.preferenceId);
    if (knownResult === undefined || Date.parse(comparisonResult.comparedAt) >= Date.parse(knownResult.comparedAt)) {
      latestByPreference.set(comparisonResult.preferenceId, comparisonResult);
    }
  }
  return latestByPreference;
}

function summarizeLatestComparisonRun(
  comparisonResults: readonly ITasteComparisonResult[],
): ITasteComparisonRunSummary | undefined {
  if (comparisonResults.length === 0) {
    return undefined;
  }
  const latestComparedAt = comparisonResults.reduce(
    (latestTime, comparisonResult) =>
      Date.parse(comparisonResult.comparedAt) > Date.parse(latestTime) ? comparisonResult.comparedAt : latestTime,
    comparisonResults[0].comparedAt,
  );
  const latestRunResults = comparisonResults.filter((comparisonResult) => comparisonResult.comparedAt === latestComparedAt);
  const situationTotal = latestRunResults.reduce((total, comparisonResult) => total + comparisonResult.situationCount, 0);
  const followedDifferenceTotal = latestRunResults.reduce(
    (total, comparisonResult) =>
      total + comparisonResult.withProfileFollowedCount - comparisonResult.withoutProfileFollowedCount,
    0,
  );
  return {
    comparedAt: latestComparedAt,
    reportPath: latestRunResults[0].reportPath,
    overallDifference: situationTotal === 0 ? 0 : followedDifferenceTotal / situationTotal,
  };
}

function isArtifactCheckJudgment(application: ITasteApplication): boolean {
  return (
    application.consumer === TasteConsumer.ArtifactCheck &&
    (application.outcome === TasteApplicationOutcome.Held || application.outcome === TasteApplicationOutcome.Violated)
  );
}

// The earliest judgment of each artifact is its first; a re-check after a fix is not.
function listFirstJudgments(preferenceApplications: readonly ITasteApplication[]): ITasteApplication[] {
  const firstByArtifact = new Map<string, ITasteApplication>();
  for (const application of preferenceApplications.filter(isArtifactCheckJudgment)) {
    const artifactRef = application.ref ?? "";
    const knownJudgment = firstByArtifact.get(artifactRef);
    if (knownJudgment === undefined || Date.parse(application.recordedAt) < Date.parse(knownJudgment.recordedAt)) {
      firstByArtifact.set(artifactRef, application);
    }
  }
  return [...firstByArtifact.values()];
}

function isCorrectionOfArtifact(correction: ITasteRepeatCorrectionSource, artifactRef: string): boolean {
  return (
    correction.sourceRef !== undefined &&
    (correction.sourceRef === artifactRef || correction.sourceRef.startsWith(`${artifactRef}#`))
  );
}

// A correction counts once, against the latest held judgment of its artifact before it.
function findMissedViolations(
  preferenceApplications: readonly ITasteApplication[],
  corrections: readonly ITasteRepeatCorrectionSource[],
): IMissedViolation[] {
  const heldApplications = preferenceApplications.filter(
    (application) =>
      application.consumer === TasteConsumer.ArtifactCheck &&
      application.outcome === TasteApplicationOutcome.Held &&
      application.ref !== undefined,
  );
  return corrections.flatMap((correction): IMissedViolation[] => {
    const heldBefore = heldApplications
      .filter(
        (application) =>
          isCorrectionOfArtifact(correction, application.ref as string) &&
          Date.parse(application.recordedAt) < Date.parse(correction.recordedAt),
      )
      .sort((earlier, later) => Date.parse(later.recordedAt) - Date.parse(earlier.recordedAt));
    return heldBefore.length === 0 ? [] : [{ heldApplication: heldBefore[0], correction: correction }];
  });
}

function summarizePreferenceEffect(
  preferenceId: string,
  preference: ITastePreferenceRow,
  preferenceApplications: readonly ITasteApplication[],
  latestComparison: ITasteComparisonResult | undefined,
  windowDays: IEffectWindowDays,
  missedViolations: readonly IMissedViolation[],
): ITastePreferenceEffect {
  const recentRepeatCorrectionCount = sumRepeatCorrections(
    preference.repeatCorrectionsByDay,
    windowDays.recentFromDay,
    windowDays.todayDay,
  );
  const priorRepeatCorrectionCount = sumRepeatCorrections(
    preference.repeatCorrectionsByDay,
    windowDays.priorFromDay,
    windowDays.priorToDay,
  );
  // A row is marked only for corrections after it existed, never for the restatements that taught it.
  const correctionsSinceCreation = selectRepeatCorrectionsAfterDay(
    preference.repeatCorrectionsByDay,
    preference.createdAt === undefined ? undefined : toTasteCorrectionDay(preference.createdAt),
  );
  const recentCorrectionsSinceCreation = sumRepeatCorrections(correctionsSinceCreation, windowDays.recentFromDay, windowDays.todayDay);
  const priorCorrectionsSinceCreation = sumRepeatCorrections(correctionsSinceCreation, windowDays.priorFromDay, windowDays.priorToDay);
  const countOutcome = (outcome: TasteApplicationOutcome): number =>
    preferenceApplications.filter((application) => application.outcome === outcome).length;
  const recentFirstJudgments = listFirstJudgments(preferenceApplications).filter(
    (application) => toTasteCorrectionDay(application.recordedAt) >= windowDays.recentFromDay,
  );
  const firstJudgmentViolatedCount = recentFirstJudgments.filter(
    (application) => application.outcome === TasteApplicationOutcome.Violated,
  ).length;
  return {
    preferenceId: preferenceId,
    applicationCount: preferenceApplications.length,
    heldCount: countOutcome(TasteApplicationOutcome.Held),
    violatedCount: countOutcome(TasteApplicationOutcome.Violated),
    repeatCorrectionCount: preference.repeatCorrectionCount ?? sumRepeatCorrections(preference.repeatCorrectionsByDay),
    recentRepeatCorrectionCount: recentRepeatCorrectionCount,
    priorRepeatCorrectionCount: priorRepeatCorrectionCount,
    ...(latestComparison === undefined ? {} : { lastComparisonDifference: resolveComparisonDifference(latestComparison) }),
    isNotTakingHold: recentCorrectionsSinceCreation > 0 && recentCorrectionsSinceCreation >= priorCorrectionsSinceCreation,
    isDeadWeight:
      latestComparison !== undefined &&
      latestComparison.situationCount > 0 &&
      latestComparison.withoutProfileFollowedCount === latestComparison.situationCount,
    firstJudgmentCount: recentFirstJudgments.length,
    firstJudgmentViolatedCount: firstJudgmentViolatedCount,
    isViolatedAtFirstJudgment:
      recentFirstJudgments.length >= TASTE_FIRST_JUDGMENT_MIN_COUNT && firstJudgmentViolatedCount * 2 > recentFirstJudgments.length,
    missedViolationCount: missedViolations.length,
  };
}

function createArtifactCheckDisciplineRecord(): ITasteArtifactCheckDisciplineRecord {
  return { judgedCount: 0, violatedCount: 0, disputedCount: 0, missedViolationCount: 0 };
}

function summarizeArtifactCheck(
  recentApplications: readonly ITasteApplication[],
  missedViolations: readonly IMissedViolation[],
  windowDays: IEffectWindowDays,
): ITasteArtifactCheckSummary {
  const checkApplications = recentApplications.filter((application) => application.consumer === TasteConsumer.ArtifactCheck);
  const disciplineRecords: Record<string, ITasteArtifactCheckDisciplineRecord> = {};
  const recordOf = (application: ITasteApplication): ITasteArtifactCheckDisciplineRecord => {
    const disciplineId = application.artifactDisciplineId ?? TASTE_UNKNOWN_ARTIFACT_DISCIPLINE;
    disciplineRecords[disciplineId] ??= createArtifactCheckDisciplineRecord();
    return disciplineRecords[disciplineId];
  };
  for (const application of checkApplications) {
    const disciplineRecord = recordOf(application);
    disciplineRecord.judgedCount += 1;
    if (application.outcome === TasteApplicationOutcome.Violated) {
      disciplineRecord.violatedCount += 1;
    }
    if (application.keptReason === TasteKeptViolationReason.NotAViolation) {
      disciplineRecord.disputedCount += 1;
    }
  }
  for (const missedViolation of missedViolations) {
    if (toTasteCorrectionDay(missedViolation.correction.recordedAt) >= windowDays.recentFromDay) {
      recordOf(missedViolation.heldApplication).missedViolationCount += 1;
    }
  }
  const countOutcome = (outcome: TasteApplicationOutcome): number =>
    checkApplications.filter((application) => application.outcome === outcome).length;
  return {
    judgedCount: checkApplications.length,
    heldCount: countOutcome(TasteApplicationOutcome.Held),
    violatedCount: countOutcome(TasteApplicationOutcome.Violated),
    notObservableCount: countOutcome(TasteApplicationOutcome.NotObservable),
    keptCount: checkApplications.filter((application) => application.keptReason !== undefined).length,
    disciplineRecords: disciplineRecords,
  };
}

/**
 * Effect of a profile from its applications, comparison results and each preference's repeat corrections. The
 * summary's counts cover the last two weeks; each preference's counts cover everything recorded for it.
 * @param tasteProfile - The local profile, every preference identified.
 * @param applications - Every recorded application.
 * @param comparisonResults - Every recorded comparison result.
 * @param now - The time the windows end at.
 * @param repeatCorrectionSources - Each preference's corrective signals since it first appeared, for missed violations.
 * @returns The summary, with one effect per preference id.
 */
export function buildTasteEffectSummary(
  tasteProfile: ITasteProfile,
  applications: readonly ITasteApplication[],
  comparisonResults: readonly ITasteComparisonResult[],
  now: Date,
  repeatCorrectionSources: TasteRepeatCorrectionSources = {},
): ITasteEffectSummary {
  const windowDays = resolveEffectWindowDays(now);
  const latestComparisonByPreference = findLatestComparisonByPreference(comparisonResults);
  const preferences = listProfilePreferences(tasteProfile).filter((preference) => preference.id !== undefined);
  const preferenceEffects: Record<string, ITastePreferenceEffect> = {};
  const allMissedViolations: IMissedViolation[] = [];
  for (const preference of preferences) {
    const preferenceId = preference.id as string;
    const preferenceApplications = applications.filter((application) => application.preferenceId === preferenceId);
    const missedViolations = findMissedViolations(preferenceApplications, repeatCorrectionSources[preferenceId] ?? []);
    allMissedViolations.push(...missedViolations);
    preferenceEffects[preferenceId] = summarizePreferenceEffect(
      preferenceId,
      preference,
      preferenceApplications,
      latestComparisonByPreference.get(preferenceId),
      windowDays,
      missedViolations,
    );
  }

  const recentApplications = applications.filter(
    (application) => toTasteCorrectionDay(application.recordedAt) >= windowDays.recentFromDay,
  );
  const lastComparison = summarizeLatestComparisonRun(comparisonResults);
  return {
    windowDays: TASTE_EFFECT_WINDOW_DAYS,
    appliedPreferenceCount: new Set(recentApplications.map((application) => application.preferenceId)).size,
    heldCount: recentApplications.filter((application) => application.outcome === TasteApplicationOutcome.Held).length,
    violatedCount: recentApplications.filter((application) => application.outcome === TasteApplicationOutcome.Violated)
      .length,
    recentRepeatCorrectionCount: Object.values(preferenceEffects).reduce(
      (total, preferenceEffect) => total + preferenceEffect.recentRepeatCorrectionCount,
      0,
    ),
    priorRepeatCorrectionCount: Object.values(preferenceEffects).reduce(
      (total, preferenceEffect) => total + preferenceEffect.priorRepeatCorrectionCount,
      0,
    ),
    ...(lastComparison === undefined ? {} : { lastComparison: lastComparison }),
    artifactCheck: summarizeArtifactCheck(recentApplications, allMissedViolations, windowDays),
    preferenceEffects: preferenceEffects,
  };
}

// One journal read for every row: the references are resolved together, then split back by row.
function listRepeatCorrectionSources(
  tasteProfile: ITasteProfile,
  tasteContext: ITasteProfileContext,
  dataDirOverride: string | undefined,
): TasteRepeatCorrectionSources {
  const referencedRows = listNamedTasteSections(tasteProfile).flatMap(([sectionName, tasteSection]) =>
    tasteSection.preferences.flatMap((preference): { preference: ITastePreferenceRow; signalRefs: ITasteSignalRef[] }[] => {
      const contextEntry =
        preference.id === undefined ? undefined : findNamedSectionContext(tasteContext, sectionName)[preference.id];
      return contextEntry === undefined || preference.firstSeenAt === undefined
        ? []
        : [{ preference: preference, signalRefs: contextEntry.signalRefs }];
    }),
  );
  const resolvedSignals = resolveTasteSignalRefs(
    referencedRows.flatMap((referencedRow) => referencedRow.signalRefs),
    dataDirOverride,
  );
  const sources: Record<string, ITasteRepeatCorrectionSource[]> = {};
  let resolvedIndex = 0;
  for (const referencedRow of referencedRows) {
    const rowSignals = resolvedSignals.slice(resolvedIndex, resolvedIndex + referencedRow.signalRefs.length);
    resolvedIndex += referencedRow.signalRefs.length;
    sources[referencedRow.preference.id as string] = rowSignals.flatMap((resolvedSignal) =>
      resolvedSignal.signal !== null && isRepeatCorrection(resolvedSignal.signal, referencedRow.preference.firstSeenAt as string)
        ? [{ recordedAt: resolvedSignal.signal.recordedAt, sourceRef: resolvedSignal.signal.sourceRef }]
        : [],
    );
  }
  return sources;
}

/**
 * Effect of the local profile from the local effect store.
 * @param tasteProfile - The local profile, every preference identified.
 * @param now - The time the windows end at.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @param tasteContext - The profile's context entries, whose signal references find the artifact check's missed
 *   violations; none are counted without it.
 * @returns The summary.
 */
export function summarizeLocalTasteEffect(
  tasteProfile: ITasteProfile,
  now: Date = new Date(),
  dataDirOverride?: string,
  tasteContext?: ITasteProfileContext,
): ITasteEffectSummary {
  return buildTasteEffectSummary(
    tasteProfile,
    listTasteApplications(dataDirOverride),
    listTasteComparisonResults(dataDirOverride),
    now,
    tasteContext === undefined ? {} : listRepeatCorrectionSources(tasteProfile, tasteContext, dataDirOverride),
  );
}

/**
 * Record that a consumer applied some preferences to one piece of work, one application per preference the profile
 * holds.
 * @param applicationReport - The preference ids, the consumer, what came of it and the work's reference.
 * @param tasteProfile - The local profile, to recognise the ids.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns How many were recorded and which ids the profile does not hold.
 */
export function recordTasteApplicationReport(
  applicationReport: ITasteApplicationReport,
  tasteProfile: ITasteProfile,
  dataDirOverride?: string,
): ITasteApplicationRecordResult {
  const knownPreferenceIds = new Set(listProfilePreferences(tasteProfile).map((preference) => preference.id));
  const reportedPreferenceIds = [...new Set(applicationReport.preferenceIds)];
  const recordedAt = new Date().toISOString();
  const applications: ITasteApplication[] = reportedPreferenceIds
    .filter((preferenceId) => knownPreferenceIds.has(preferenceId))
    .map((preferenceId) => ({
      preferenceId: preferenceId,
      consumer: applicationReport.consumer,
      outcome: applicationReport.outcome,
      ...(applicationReport.ref === undefined ? {} : { ref: applicationReport.ref }),
      recordedAt: recordedAt,
    }));
  appendTasteApplications(applications, dataDirOverride);
  return {
    recordedCount: applications.length,
    unknownPreferenceIds: reportedPreferenceIds.filter((preferenceId) => !knownPreferenceIds.has(preferenceId)),
  };
}

/**
 * Record one comparison run's results.
 * @param comparisonResults - One result per compared preference, sharing `comparedAt` and `reportPath`.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 */
export function recordTasteComparisonResults(
  comparisonResults: readonly ITasteComparisonResult[],
  dataDirOverride?: string,
): void {
  appendTasteComparisonResults(comparisonResults, dataDirOverride);
}
