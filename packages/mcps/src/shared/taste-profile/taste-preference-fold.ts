/**
 * Folds a rebuilt section into the stored one, so a build that sees only part of what was learned never loses the rest,
 * and merges the preferences a build converged under the surviving identity.
 */

import { TASTE_EVIDENCE_MAX_PER_PREFERENCE, TASTE_NO_PREFERENCE_RETIREMENT, TASTE_USER_SECTION_NAME } from "./constants.js";
import { isChatBackedJoinedPreference, uniteSignalRefs } from "./taste-context-join.js";
import { buildTastePreferenceStatementKey } from "./taste-preference-identity.js";
import {
  isRepeatCorrection,
  mergeRepeatCorrectionsByDay,
  sumRepeatCorrections,
  toTasteCorrectionDay,
} from "./taste-repeat-corrections.js";
import {
  TasteFoldRefusalReason,
  type ITasteAbsorbedPreference,
  type ITasteConvergence,
  type ITasteEvidence,
  type ITasteFoldRefusal,
  type ITasteJoinedPreference,
  type ITastePreferenceMerge,
  type ITastePreferenceRetirement,
  type ITasteProfile,
  type ITasteProfileFoldResult,
  type ITasteProfileSectionUpdate,
  type ITasteSection,
  type ITasteSectionFoldResult,
  type TasteRepeatCorrectionsByDay,
} from "./types.js";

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

function uniteAbsorbedPreferences(
  ...absorbedLists: Readonly<ITasteAbsorbedPreference[] | undefined>[]
): ITasteAbsorbedPreference[] {
  const absorbedById = new Map<string, ITasteAbsorbedPreference>();
  for (const absorbedPreference of absorbedLists.flatMap((absorbedList) => absorbedList ?? [])) {
    if (!absorbedById.has(absorbedPreference.id)) {
      absorbedById.set(absorbedPreference.id, absorbedPreference);
    }
  }
  return [...absorbedById.values()];
}

/**
 * Fold a rebuilt preference into the stored one with the same identity. The rebuild's wording, scope, context,
 * examples, discipline and category stand when it gives them, and its subject when it gives one; support never
 * shrinks: the larger signal count, the newest evidence of both, every signal reference and absorbed rule of both,
 * the later last-seen and the earlier first-seen time, and per day the stored count plus the corrections among the
 * new evidence, or the rebuild's own count when larger. A chat-backed preference stays chat-backed.
 * @param storedPreference - The preference as stored, with its context fields.
 * @param rebuiltPreference - The same preference as the build wrote it.
 * @returns The folded preference, under the stored id.
 */
export function foldTastePreference(
  storedPreference: ITasteJoinedPreference,
  rebuiltPreference: ITasteJoinedPreference,
): ITasteJoinedPreference {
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
  const absorbedPreferences = uniteAbsorbedPreferences(storedPreference.absorbed, rebuiltPreference.absorbed);
  const isChatBacked = isChatBackedJoinedPreference(storedPreference) || isChatBackedJoinedPreference(rebuiltPreference);
  const contextText = rebuiltPreference.context ?? storedPreference.context;
  const examples = rebuiltPreference.examples ?? storedPreference.examples;
  return {
    ...rebuiltPreference,
    id: storedPreference.id ?? rebuiltPreference.id,
    ...(rebuiltPreference.subject === undefined && storedPreference.subject !== undefined
      ? { subject: storedPreference.subject }
      : {}),
    ...(contextText === undefined ? {} : { context: contextText }),
    ...(examples === undefined ? {} : { examples: examples }),
    evidence: mergeEvidence(rebuiltPreference.evidence, storedPreference.evidence),
    signalRefs: uniteSignalRefs(storedPreference.signalRefs ?? [], rebuiltPreference.signalRefs ?? []),
    ...(absorbedPreferences.length === 0 ? {} : { absorbed: absorbedPreferences }),
    ...(isChatBacked ? { isChatBacked: true } : {}),
    signalCount: Math.max(storedPreference.signalCount, rebuiltPreference.signalCount),
    lastSeenAt: laterIsoTime(storedPreference.lastSeenAt, rebuiltPreference.lastSeenAt),
    ...(firstSeenAt === undefined ? {} : { firstSeenAt: firstSeenAt }),
    ...(repeatCorrectionCount === 0
      ? {}
      : { repeatCorrectionCount: repeatCorrectionCount, repeatCorrectionsByDay: repeatCorrectionsByDay }),
  };
}

function findStoredCounterpart(
  rebuiltPreference: ITasteJoinedPreference,
  storedPreferences: readonly ITasteJoinedPreference[],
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

function compareByRank(leftPreference: ITasteJoinedPreference, rightPreference: ITasteJoinedPreference): number {
  return (
    rightPreference.signalCount - leftPreference.signalCount ||
    Date.parse(rightPreference.lastSeenAt) - Date.parse(leftPreference.lastSeenAt)
  );
}

/**
 * Merge a stored preference into the one that absorbs it: the survivor keeps its id, wording and scope; the signal
 * counts and repeat corrections per day are summed; the earlier first-seen and later last-seen times, the union of
 * signal references and the newest evidence of both are kept; and the absorbed id and rule join the survivor's
 * absorbed list with any the absorbed one held.
 * @param survivingPreference - The preference that keeps its identity.
 * @param absorbedPreference - The preference merged into it.
 * @returns The merged preference.
 */
export function mergeAbsorbedTastePreference(
  survivingPreference: ITasteJoinedPreference,
  absorbedPreference: ITasteJoinedPreference,
): ITasteJoinedPreference {
  const firstSeenAt = earlierIsoTime(survivingPreference.firstSeenAt, absorbedPreference.firstSeenAt);
  const repeatCorrectionsByDay = addNewRepeatCorrections(
    survivingPreference.repeatCorrectionsByDay,
    absorbedPreference.repeatCorrectionsByDay ?? {},
  );
  const repeatCorrectionCount = (survivingPreference.repeatCorrectionCount ?? 0) + (absorbedPreference.repeatCorrectionCount ?? 0);
  const examples = survivingPreference.examples ?? absorbedPreference.examples;
  return {
    ...survivingPreference,
    ...(examples === undefined ? {} : { examples: examples }),
    evidence: mergeEvidence(survivingPreference.evidence, absorbedPreference.evidence),
    signalRefs: uniteSignalRefs(survivingPreference.signalRefs ?? [], absorbedPreference.signalRefs ?? []),
    absorbed: uniteAbsorbedPreferences(
      survivingPreference.absorbed,
      [{ id: absorbedPreference.id as string, statement: absorbedPreference.statement }],
      absorbedPreference.absorbed,
    ),
    signalCount: survivingPreference.signalCount + absorbedPreference.signalCount,
    lastSeenAt: laterIsoTime(survivingPreference.lastSeenAt, absorbedPreference.lastSeenAt),
    ...(firstSeenAt === undefined ? {} : { firstSeenAt: firstSeenAt }),
    ...(repeatCorrectionCount === 0
      ? {}
      : { repeatCorrectionCount: repeatCorrectionCount, repeatCorrectionsByDay: repeatCorrectionsByDay }),
  };
}

function findMergeRefusalReason(
  survivingPreference: ITasteJoinedPreference,
  absorbedPreference: ITasteJoinedPreference,
): TasteFoldRefusalReason | undefined {
  if (
    survivingPreference.discipline !== absorbedPreference.discipline ||
    survivingPreference.subject !== absorbedPreference.subject
  ) {
    return TasteFoldRefusalReason.MergeAcrossClassification;
  }
  if (isChatBackedJoinedPreference(survivingPreference) !== isChatBackedJoinedPreference(absorbedPreference)) {
    return TasteFoldRefusalReason.MergeAcrossChatBacking;
  }
  return undefined;
}

function describeMerge(preferenceMerge: ITastePreferenceMerge): string {
  return `${preferenceMerge.preferenceId} into ${preferenceMerge.intoPreferenceId}`;
}

function recordConvergence(
  convergencesBySurvivor: Map<string, ITasteConvergence>,
  sectionName: string,
  survivorStatementBefore: string,
  mergedPreference: ITasteJoinedPreference,
  absorbedPreference: ITasteJoinedPreference,
): void {
  const survivorId = mergedPreference.id as string;
  const convergence = convergencesBySurvivor.get(survivorId) ?? {
    sectionName: sectionName,
    survivorId: survivorId,
    absorbed: [],
    statementBefore: survivorStatementBefore,
    statementAfter: mergedPreference.statement,
  };
  convergence.absorbed.push({ id: absorbedPreference.id as string, statement: absorbedPreference.statement });
  convergencesBySurvivor.set(survivorId, convergence);
}

/**
 * Fold a rebuilt section into the stored one. A rebuilt preference that matches a stored one by id, or else by
 * discipline and statement, is folded into it under the stored id. A stored preference the rebuild left out is kept
 * as stored unless its id is retired: deleted by the user or overturned by newer signals. A stored preference a merge
 * names is folded into its survivor (see {@link mergeAbsorbedTastePreference}); a merge across discipline, subject or
 * chat backing is refused, as is a new preference with no evidence. The result is ranked by signal count, then last seen.
 * @param sectionName - `user` or the project id, for the report.
 * @param storedSection - The section as stored, with its context fields; null when none is.
 * @param rebuiltSection - The section the build wrote.
 * @param preferenceRetirement - Ids the build retired and merged on purpose.
 * @returns The folded section, with the rebuild's `distilledAt`, every convergence made and every refusal.
 */
export function foldTasteSection(
  sectionName: string,
  storedSection: ITasteSection<ITasteJoinedPreference> | null,
  rebuiltSection: ITasteSection<ITasteJoinedPreference>,
  preferenceRetirement: ITastePreferenceRetirement = TASTE_NO_PREFERENCE_RETIREMENT,
): ITasteSectionFoldResult {
  const storedPreferences = storedSection?.preferences ?? [];
  const refusals: ITasteFoldRefusal[] = [];
  const rebuiltIds = new Set(rebuiltSection.preferences.flatMap((preference) => (preference.id === undefined ? [] : [preference.id])));
  const storedIds = new Set(storedPreferences.flatMap((preference) => (preference.id === undefined ? [] : [preference.id])));
  const sectionMerges = preferenceRetirement.mergedPreferences.filter((preferenceMerge) => storedIds.has(preferenceMerge.preferenceId));
  for (const preferenceMerge of sectionMerges.filter((sectionMerge) => rebuiltIds.has(sectionMerge.preferenceId))) {
    refusals.push({
      sectionName: sectionName,
      reason: TasteFoldRefusalReason.MergedPreferenceStillWritten,
      preferenceRef: describeMerge(preferenceMerge),
    });
  }

  const claimedStoredIndexes = new Set<number>();
  const foldedPreferences = rebuiltSection.preferences.map((rebuiltPreference) => {
    const storedIndex = findStoredCounterpart(rebuiltPreference, storedPreferences, claimedStoredIndexes);
    if (storedIndex < 0) {
      if (rebuiltPreference.evidence.length === 0) {
        refusals.push({
          sectionName: sectionName,
          reason: TasteFoldRefusalReason.MissingContext,
          preferenceRef: rebuiltPreference.statement,
        });
      }
      return rebuiltPreference;
    }
    claimedStoredIndexes.add(storedIndex);
    return foldTastePreference(storedPreferences[storedIndex], rebuiltPreference);
  });

  const retiredIds = new Set(preferenceRetirement.retiredPreferenceIds);
  const workingPreferences = [
    ...foldedPreferences,
    ...storedPreferences.filter(
      (storedPreference, storedIndex) =>
        !claimedStoredIndexes.has(storedIndex) && (storedPreference.id === undefined || !retiredIds.has(storedPreference.id)),
    ),
  ];

  const convergencesBySurvivor = new Map<string, ITasteConvergence>();
  const storedStatementsById = new Map(storedPreferences.map((preference) => [preference.id, preference.statement]));
  for (const preferenceMerge of sectionMerges) {
    const absorbedIndex = workingPreferences.findIndex((preference) => preference.id === preferenceMerge.preferenceId);
    const survivorIndex = workingPreferences.findIndex((preference) => preference.id === preferenceMerge.intoPreferenceId);
    if (absorbedIndex < 0 || rebuiltIds.has(preferenceMerge.preferenceId)) {
      continue;
    }
    if (survivorIndex < 0 || survivorIndex === absorbedIndex) {
      refusals.push({
        sectionName: sectionName,
        reason: TasteFoldRefusalReason.UnknownSurvivingPreference,
        preferenceRef: describeMerge(preferenceMerge),
      });
      continue;
    }
    const refusalReason = findMergeRefusalReason(workingPreferences[survivorIndex], workingPreferences[absorbedIndex]);
    if (refusalReason !== undefined) {
      refusals.push({ sectionName: sectionName, reason: refusalReason, preferenceRef: describeMerge(preferenceMerge) });
      continue;
    }
    const absorbedPreference = workingPreferences[absorbedIndex];
    const mergedPreference = mergeAbsorbedTastePreference(workingPreferences[survivorIndex], absorbedPreference);
    recordConvergence(
      convergencesBySurvivor,
      sectionName,
      storedStatementsById.get(preferenceMerge.intoPreferenceId) ?? workingPreferences[survivorIndex].statement,
      mergedPreference,
      absorbedPreference,
    );
    workingPreferences[survivorIndex] = mergedPreference;
    workingPreferences.splice(absorbedIndex, 1);
  }

  return {
    foldedSection: { ...rebuiltSection, preferences: workingPreferences.sort(compareByRank) },
    convergences: [...convergencesBySurvivor.values()],
    refusals: refusals,
  };
}

/**
 * Fold each section a build wrote into the stored one, as a write would, and refuse a merge whose id no stored section
 * holds.
 * @param storedProfile - The stored profile with its context fields.
 * @param sectionUpdate - The sections the build wrote.
 * @param preferenceRetirement - Ids the build retired and merged on purpose.
 * @returns The folded sections, every convergence and every refusal.
 */
export function foldTasteProfileSections(
  storedProfile: ITasteProfile<ITasteJoinedPreference>,
  sectionUpdate: ITasteProfileSectionUpdate<ITasteJoinedPreference>,
  preferenceRetirement: ITastePreferenceRetirement,
): ITasteProfileFoldResult {
  const userSectionFold =
    sectionUpdate.userSection === undefined
      ? undefined
      : foldTasteSection(TASTE_USER_SECTION_NAME, storedProfile.userSection, sectionUpdate.userSection, preferenceRetirement);
  const projectSectionFolds = Object.entries(sectionUpdate.projectSections ?? {}).map(
    ([projectId, projectSection]) =>
      [
        projectId,
        foldTasteSection(projectId, storedProfile.projectSections[projectId] ?? null, projectSection, preferenceRetirement),
      ] as const,
  );
  const sectionFolds = [...(userSectionFold === undefined ? [] : [userSectionFold]), ...projectSectionFolds.map(([, sectionFold]) => sectionFold)];
  const storedPreferenceIds = new Set(
    [storedProfile.userSection, ...Object.values(storedProfile.projectSections)].flatMap((storedSection) =>
      (storedSection?.preferences ?? []).flatMap((preference) => (preference.id === undefined ? [] : [preference.id])),
    ),
  );
  const unknownMergeRefusals = preferenceRetirement.mergedPreferences
    .filter((preferenceMerge) => !storedPreferenceIds.has(preferenceMerge.preferenceId))
    .map(
      (preferenceMerge): ITasteFoldRefusal => ({
        sectionName: "",
        reason: TasteFoldRefusalReason.UnknownMergedPreference,
        preferenceRef: describeMerge(preferenceMerge),
      }),
    );
  return {
    foldedSections: {
      ...(userSectionFold === undefined ? {} : { userSection: userSectionFold.foldedSection }),
      ...(sectionUpdate.projectSections === undefined
        ? {}
        : {
            projectSections: Object.fromEntries(
              projectSectionFolds.map(([projectId, sectionFold]) => [projectId, sectionFold.foldedSection]),
            ),
          }),
    },
    convergences: sectionFolds.flatMap((sectionFold) => sectionFold.convergences),
    refusals: [...sectionFolds.flatMap((sectionFold) => sectionFold.refusals), ...unknownMergeRefusals],
  };
}
