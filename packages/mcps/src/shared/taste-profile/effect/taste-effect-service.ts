/**
 * Records what consumers did with taste and summarizes its effect per preference and for the whole profile.
 */

import { listNamedTasteSections } from "../taste-named-sections.js";
import { selectRepeatCorrectionsAfterDay, sumRepeatCorrections, toTasteCorrectionDay } from "../taste-repeat-corrections.js";
import type { ITastePreferenceRow, ITasteProfile } from "../types.js";
import { TASTE_EFFECT_DAY_MS, TASTE_EFFECT_WINDOW_DAYS } from "./constants.js";
import {
  appendTasteApplications,
  appendTasteComparisonResults,
  listTasteApplications,
  listTasteComparisonResults,
} from "./taste-effect-store.js";
import {
  TasteApplicationOutcome,
  type ITasteApplication,
  type ITasteApplicationRecordResult,
  type ITasteApplicationReport,
  type ITasteComparisonResult,
  type ITasteComparisonRunSummary,
  type ITasteEffectSummary,
  type ITastePreferenceEffect,
} from "./types.js";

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

function summarizePreferenceEffect(
  preferenceId: string,
  preference: ITastePreferenceRow,
  preferenceApplications: readonly ITasteApplication[],
  latestComparison: ITasteComparisonResult | undefined,
  windowDays: IEffectWindowDays,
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
  };
}

/**
 * Effect of a profile from its applications, comparison results and each preference's repeat corrections. The
 * summary's counts cover the last two weeks; each preference's counts cover everything recorded for it.
 * @param tasteProfile - The local profile, every preference identified.
 * @param applications - Every recorded application.
 * @param comparisonResults - Every recorded comparison result.
 * @param now - The time the windows end at.
 * @returns The summary, with one effect per preference id.
 */
export function buildTasteEffectSummary(
  tasteProfile: ITasteProfile,
  applications: readonly ITasteApplication[],
  comparisonResults: readonly ITasteComparisonResult[],
  now: Date,
): ITasteEffectSummary {
  const windowDays = resolveEffectWindowDays(now);
  const latestComparisonByPreference = findLatestComparisonByPreference(comparisonResults);
  const preferences = listProfilePreferences(tasteProfile).filter((preference) => preference.id !== undefined);
  const preferenceEffects: Record<string, ITastePreferenceEffect> = {};
  for (const preference of preferences) {
    const preferenceId = preference.id as string;
    preferenceEffects[preferenceId] = summarizePreferenceEffect(
      preferenceId,
      preference,
      applications.filter((application) => application.preferenceId === preferenceId),
      latestComparisonByPreference.get(preferenceId),
      windowDays,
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
    preferenceEffects: preferenceEffects,
  };
}

/**
 * Effect of the local profile from the local effect store.
 * @param tasteProfile - The local profile, every preference identified.
 * @param now - The time the windows end at.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns The summary.
 */
export function summarizeLocalTasteEffect(
  tasteProfile: ITasteProfile,
  now: Date = new Date(),
  dataDirOverride?: string,
): ITasteEffectSummary {
  return buildTasteEffectSummary(
    tasteProfile,
    listTasteApplications(dataDirOverride),
    listTasteComparisonResults(dataDirOverride),
    now,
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
