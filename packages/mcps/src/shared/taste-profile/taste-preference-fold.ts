/**
 * Folds a rebuilt section into the stored one, so a build that sees only part of what was learned never loses the rest.
 */

import { TASTE_EVIDENCE_MAX_PER_PREFERENCE } from "./constants.js";
import { buildTastePreferenceStatementKey } from "./taste-preference-identity.js";
import {
  isRepeatCorrection,
  mergeRepeatCorrectionsByDay,
  sumRepeatCorrections,
  toTasteCorrectionDay,
} from "./taste-repeat-corrections.js";
import type { ITasteEvidence, ITastePreference, ITasteSection, TasteRepeatCorrectionsByDay } from "./types.js";

function buildEvidenceKey(evidence: ITasteEvidence): string {
  return `${evidence.kind}|${evidence.recordedAt}`;
}

function laterIsoTime(leftTime: string, rightTime: string): string {
  return Date.parse(leftTime) >= Date.parse(rightTime) ? leftTime : rightTime;
}

function earlierIsoTime(leftTime: string | undefined, rightTime: string | undefined): string | undefined {
  if (leftTime === undefined || rightTime === undefined) {
    return leftTime ?? rightTime;
  }
  return Date.parse(leftTime) <= Date.parse(rightTime) ? leftTime : rightTime;
}

// The rebuilt entry wins for a signal both cite, since the build may have re-excerpted it.
function mergeEvidence(rebuiltEvidence: readonly ITasteEvidence[], storedEvidence: readonly ITasteEvidence[]): ITasteEvidence[] {
  const evidenceByKey = new Map<string, ITasteEvidence>();
  for (const evidence of [...rebuiltEvidence, ...storedEvidence]) {
    if (!evidenceByKey.has(buildEvidenceKey(evidence))) {
      evidenceByKey.set(buildEvidenceKey(evidence), evidence);
    }
  }
  return [...evidenceByKey.values()]
    .sort((leftEvidence, rightEvidence) => Date.parse(rightEvidence.recordedAt) - Date.parse(leftEvidence.recordedAt))
    .slice(0, TASTE_EVIDENCE_MAX_PER_PREFERENCE);
}

// Corrective evidence newer than the preference is counted even when the build left it out of its own count.
function countNewEvidenceRepeatCorrections(
  rebuiltEvidence: readonly ITasteEvidence[],
  storedEvidence: readonly ITasteEvidence[],
  firstSeenAt: string | undefined,
): TasteRepeatCorrectionsByDay {
  if (firstSeenAt === undefined) {
    return {};
  }
  const storedEvidenceKeys = new Set(storedEvidence.map(buildEvidenceKey));
  const correctionsByDay: TasteRepeatCorrectionsByDay = {};
  for (const evidence of rebuiltEvidence) {
    if (!storedEvidenceKeys.has(buildEvidenceKey(evidence)) && isRepeatCorrection(evidence, firstSeenAt)) {
      const correctionDay = toTasteCorrectionDay(evidence.recordedAt);
      correctionsByDay[correctionDay] = (correctionsByDay[correctionDay] ?? 0) + 1;
    }
  }
  return correctionsByDay;
}

// New corrections add to the stored day's count; a build that counted them itself already holds the larger total.
function addNewRepeatCorrections(
  storedCorrections: TasteRepeatCorrectionsByDay | undefined,
  newCorrections: TasteRepeatCorrectionsByDay,
): TasteRepeatCorrectionsByDay {
  const summedCorrections: TasteRepeatCorrectionsByDay = { ...(storedCorrections ?? {}) };
  for (const [correctionDay, correctionCount] of Object.entries(newCorrections)) {
    summedCorrections[correctionDay] = (summedCorrections[correctionDay] ?? 0) + correctionCount;
  }
  return summedCorrections;
}

/**
 * Fold a rebuilt preference into the stored one with the same identity. The rebuild's wording, context, examples,
 * discipline and category stand, and its subject when it gives one; support never shrinks: the larger signal count,
 * the newest evidence of both, the later last-seen and the earlier first-seen time, and per day the stored count plus
 * the corrections among the new evidence, or the rebuild's own count when larger.
 * @param storedPreference - The preference as stored.
 * @param rebuiltPreference - The same preference as the build wrote it.
 * @returns The folded preference, under the stored id.
 */
export function foldTastePreference(storedPreference: ITastePreference, rebuiltPreference: ITastePreference): ITastePreference {
  const firstSeenAt = earlierIsoTime(storedPreference.firstSeenAt, rebuiltPreference.firstSeenAt);
  const repeatCorrectionsByDay = mergeRepeatCorrectionsByDay(
    addNewRepeatCorrections(
      storedPreference.repeatCorrectionsByDay,
      countNewEvidenceRepeatCorrections(rebuiltPreference.evidence, storedPreference.evidence, firstSeenAt),
    ),
    rebuiltPreference.repeatCorrectionsByDay,
  );
  const repeatCorrectionCount = Math.max(
    sumRepeatCorrections(repeatCorrectionsByDay),
    storedPreference.repeatCorrectionCount ?? 0,
    rebuiltPreference.repeatCorrectionCount ?? 0,
  );
  return {
    ...rebuiltPreference,
    id: storedPreference.id ?? rebuiltPreference.id,
    ...(rebuiltPreference.subject === undefined && storedPreference.subject !== undefined
      ? { subject: storedPreference.subject }
      : {}),
    evidence: mergeEvidence(rebuiltPreference.evidence, storedPreference.evidence),
    signalCount: Math.max(storedPreference.signalCount, rebuiltPreference.signalCount),
    lastSeenAt: laterIsoTime(storedPreference.lastSeenAt, rebuiltPreference.lastSeenAt),
    ...(firstSeenAt === undefined ? {} : { firstSeenAt: firstSeenAt }),
    ...(repeatCorrectionCount === 0
      ? {}
      : { repeatCorrectionCount: repeatCorrectionCount, repeatCorrectionsByDay: repeatCorrectionsByDay }),
  };
}

function findStoredCounterpart(
  rebuiltPreference: ITastePreference,
  storedPreferences: readonly ITastePreference[],
  claimedStoredIndexes: ReadonlySet<number>,
): number {
  const isUnclaimed = (storedIndex: number): boolean => !claimedStoredIndexes.has(storedIndex);
  if (rebuiltPreference.id !== undefined) {
    const idMatchIndex = storedPreferences.findIndex((storedPreference) => storedPreference.id === rebuiltPreference.id);
    if (idMatchIndex >= 0 && isUnclaimed(idMatchIndex)) {
      return idMatchIndex;
    }
  }
  const statementKey = buildTastePreferenceStatementKey(rebuiltPreference);
  return storedPreferences.findIndex(
    (storedPreference, storedIndex) =>
      isUnclaimed(storedIndex) && buildTastePreferenceStatementKey(storedPreference) === statementKey,
  );
}

function compareByRank(leftPreference: ITastePreference, rightPreference: ITastePreference): number {
  return (
    rightPreference.signalCount - leftPreference.signalCount ||
    Date.parse(rightPreference.lastSeenAt) - Date.parse(leftPreference.lastSeenAt)
  );
}

/**
 * Fold a rebuilt section into the stored one. A rebuilt preference that matches a stored one by id, or else by
 * discipline and statement, is folded into it under the stored id. A stored preference the rebuild left out is kept
 * as stored unless its id is retired: deleted by the user, overturned by newer signals, merged into another
 * preference, or trimmed to fit an allowance. The result is ranked by signal count, then last seen.
 * @param storedSection - The section as stored; null when none is.
 * @param rebuiltSection - The section the build wrote.
 * @param retiredPreferenceIds - Ids of stored preferences the build removed on purpose.
 * @returns The folded section, with the rebuild's `distilledAt`.
 */
export function foldTasteSection(
  storedSection: ITasteSection | null,
  rebuiltSection: ITasteSection,
  retiredPreferenceIds: readonly string[] = [],
): ITasteSection {
  const storedPreferences = storedSection?.preferences ?? [];
  const claimedStoredIndexes = new Set<number>();
  const foldedPreferences = rebuiltSection.preferences.map((rebuiltPreference) => {
    const storedIndex = findStoredCounterpart(rebuiltPreference, storedPreferences, claimedStoredIndexes);
    if (storedIndex < 0) {
      return rebuiltPreference;
    }
    claimedStoredIndexes.add(storedIndex);
    return foldTastePreference(storedPreferences[storedIndex], rebuiltPreference);
  });

  const retiredIds = new Set(retiredPreferenceIds);
  const keptStoredPreferences = storedPreferences.filter(
    (storedPreference, storedIndex) =>
      !claimedStoredIndexes.has(storedIndex) && (storedPreference.id === undefined || !retiredIds.has(storedPreference.id)),
  );

  return {
    ...rebuiltSection,
    preferences: [...foldedPreferences, ...keptStoredPreferences].sort(compareByRank),
  };
}
