/**
 * Folds a rebuilt section into the stored one, so a build that sees only part of what was learned never loses the rest,
 * merges the preferences a build converged under the surviving identity, and derives every preference's support from
 * the signals it references, so no count or time a build sends is stored.
 */

import { TASTE_EVIDENCE_MAX_PER_PREFERENCE, TASTE_USER_SECTION_NAME } from "./constants.js";
import { isChatBackedJoinedPreference, listEvidenceSignalRefs, uniteSignalRefs } from "./taste-context-join.js";
import { buildTastePreferenceStatementKey } from "./taste-preference-identity.js";
import { deriveMergedTasteSupport, deriveNewTasteSupport, deriveStoredTasteSupport } from "./taste-support-derivation.js";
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
  type ITasteSignalIndex,
  type ITasteSignalRef,
  type ITasteSupport,
  type ITasteWrittenPreference,
} from "./types.js";

function buildEvidenceKey(evidence: ITasteEvidence): string {
  return `${evidence.kind}|${evidence.recordedAt}`;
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

function listPreferenceSignalRefs(preference: Pick<ITasteWrittenPreference, "signalRefs" | "evidence">): ITasteSignalRef[] {
  return uniteSignalRefs(preference.signalRefs ?? [], listEvidenceSignalRefs(preference.evidence));
}

// The derived support replaces whatever count or time the build sent.
function withTasteSupport(
  preference: ITasteWrittenPreference | ITasteJoinedPreference,
  signalRefs: ITasteSignalRef[],
  tasteSupport: ITasteSupport,
): ITasteJoinedPreference {
  const {
    repeatCorrectionCount: _sentCorrectionCount,
    repeatCorrectionsByDay: _sentCorrectionsByDay,
    firstSeenAt: _sentFirstSeenAt,
    ...preferenceFields
  } = preference as ITasteJoinedPreference;
  return {
    ...preferenceFields,
    signalRefs: signalRefs,
    signalCount: tasteSupport.signalCount,
    lastSeenAt: tasteSupport.lastSeenAt,
    ...(tasteSupport.firstSeenAt === undefined ? {} : { firstSeenAt: tasteSupport.firstSeenAt }),
    ...(tasteSupport.repeatCorrectionCount === 0
      ? {}
      : { repeatCorrectionCount: tasteSupport.repeatCorrectionCount, repeatCorrectionsByDay: tasteSupport.repeatCorrectionsByDay }),
  };
}

/**
 * Fold a rebuilt preference into the stored one with the same identity. The rebuild's wording, scope, context,
 * examples, discipline and category stand when it gives them, and its subject when it gives one; it adds its evidence
 * (the newest three of both are kept), its signal references and its absorbed rules. Its support is derived from every
 * reference both hold (see {@link deriveStoredTasteSupport}); the counts and times the rebuild sent are not read. A
 * chat-backed preference stays chat-backed.
 * @param storedPreference - The preference as stored, with its context fields.
 * @param rebuiltPreference - The same preference as the build wrote it.
 * @param signalIndex - The journal, indexed.
 * @returns The folded preference, under the stored id.
 */
export function foldTastePreference(
  storedPreference: ITasteJoinedPreference,
  rebuiltPreference: ITasteWrittenPreference,
  signalIndex: ITasteSignalIndex,
): ITasteJoinedPreference {
  const storedSignalRefs = listPreferenceSignalRefs(storedPreference);
  const signalRefs = uniteSignalRefs(storedSignalRefs, listPreferenceSignalRefs(rebuiltPreference));
  const absorbedPreferences = uniteAbsorbedPreferences(storedPreference.absorbed, rebuiltPreference.absorbed);
  const isChatBacked = isChatBackedJoinedPreference(storedPreference) || isChatBackedJoinedPreference(rebuiltPreference);
  const contextText = rebuiltPreference.context ?? storedPreference.context;
  const examples = rebuiltPreference.examples ?? storedPreference.examples;
  return withTasteSupport(
    {
      ...rebuiltPreference,
      id: storedPreference.id ?? rebuiltPreference.id,
      ...(rebuiltPreference.subject === undefined && storedPreference.subject !== undefined
        ? { subject: storedPreference.subject }
        : {}),
      ...(contextText === undefined ? {} : { context: contextText }),
      ...(examples === undefined ? {} : { examples: examples }),
      evidence: mergeEvidence(rebuiltPreference.evidence, storedPreference.evidence),
      ...(absorbedPreferences.length === 0 ? {} : { absorbed: absorbedPreferences }),
      ...(isChatBacked ? { isChatBacked: true } : {}),
    },
    signalRefs,
    deriveStoredTasteSupport(storedPreference, storedSignalRefs, signalRefs, signalIndex),
  );
}

/**
 * Re-derive a stored preference's support from its own references, as every write does for each preference of a section
 * it names, re-sent or not, so corrections already due are counted.
 * @param storedPreference - The preference as stored, with its context fields.
 * @param signalIndex - The journal, indexed.
 * @returns The preference with its support re-derived.
 */
export function rederiveTastePreference(storedPreference: ITasteJoinedPreference, signalIndex: ITasteSignalIndex): ITasteJoinedPreference {
  const signalRefs = listPreferenceSignalRefs(storedPreference);
  return withTasteSupport(storedPreference, signalRefs, deriveStoredTasteSupport(storedPreference, signalRefs, signalRefs, signalIndex));
}

/**
 * A preference new to the profile, with its support derived from its references (see {@link deriveNewTasteSupport}).
 * @param rebuiltPreference - The preference as the build wrote it.
 * @param signalIndex - The journal, indexed.
 * @returns The preference with its support.
 */
export function createTastePreference(rebuiltPreference: ITasteWrittenPreference, signalIndex: ITasteSignalIndex): ITasteJoinedPreference {
  const signalRefs = listPreferenceSignalRefs(rebuiltPreference);
  return withTasteSupport(rebuiltPreference, signalRefs, deriveNewTasteSupport(rebuiltPreference, signalRefs, signalIndex));
}

function findStoredCounterpart(
  rebuiltPreference: ITasteWrittenPreference,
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
 * Merge a stored preference into the one that absorbs it: the survivor keeps its id, wording and scope; it holds the
 * union of both preferences' signal references and the newest evidence of both, and the absorbed id and rule join its
 * absorbed list with any the absorbed one held. Its support counts a signal both reference once (see
 * {@link deriveMergedTasteSupport}).
 * @param survivingPreference - The preference that keeps its identity.
 * @param absorbedPreference - The preference merged into it.
 * @param signalIndex - The journal, indexed.
 * @returns The merged preference.
 */
export function mergeAbsorbedTastePreference(
  survivingPreference: ITasteJoinedPreference,
  absorbedPreference: ITasteJoinedPreference,
  signalIndex: ITasteSignalIndex,
): ITasteJoinedPreference {
  const survivorSignalRefs = listPreferenceSignalRefs(survivingPreference);
  const absorbedSignalRefs = listPreferenceSignalRefs(absorbedPreference);
  const signalRefs = uniteSignalRefs(survivorSignalRefs, absorbedSignalRefs);
  const examples = survivingPreference.examples ?? absorbedPreference.examples;
  return withTasteSupport(
    {
      ...survivingPreference,
      ...(examples === undefined ? {} : { examples: examples }),
      evidence: mergeEvidence(survivingPreference.evidence, absorbedPreference.evidence),
      absorbed: uniteAbsorbedPreferences(
        survivingPreference.absorbed,
        [{ id: absorbedPreference.id as string, statement: absorbedPreference.statement }],
        absorbedPreference.absorbed,
      ),
    },
    signalRefs,
    deriveMergedTasteSupport(survivingPreference, survivorSignalRefs, absorbedPreference, absorbedSignalRefs, signalRefs, signalIndex),
  );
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
 * discipline and statement, is folded into it under the stored id. A stored preference the rebuild left out is kept,
 * its support re-derived from its own references, unless its id is retired: deleted by the user or overturned by newer
 * signals. A stored preference a merge names is folded into its survivor (see {@link mergeAbsorbedTastePreference}); a
 * merge across discipline, subject or chat backing is refused, as is a new preference with no evidence. The result is
 * ranked by signal count, then last seen.
 * @param sectionName - `user` or the project id, for the report.
 * @param storedSection - The section as stored, with its context fields; null when none is.
 * @param rebuiltSection - The section the build wrote.
 * @param preferenceRetirement - Ids the build retired and merged on purpose.
 * @param signalIndex - The journal, indexed, for every preference's support.
 * @returns The folded section, with the rebuild's `distilledAt`, every convergence made and every refusal.
 */
export function foldTasteSection(
  sectionName: string,
  storedSection: ITasteSection<ITasteJoinedPreference> | null,
  rebuiltSection: ITasteSection<ITasteWrittenPreference>,
  preferenceRetirement: ITastePreferenceRetirement,
  signalIndex: ITasteSignalIndex,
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
      return createTastePreference(rebuiltPreference, signalIndex);
    }
    claimedStoredIndexes.add(storedIndex);
    return foldTastePreference(storedPreferences[storedIndex], rebuiltPreference, signalIndex);
  });

  const retiredIds = new Set(preferenceRetirement.retiredPreferenceIds);
  const workingPreferences = [
    ...foldedPreferences,
    ...storedPreferences
      .filter(
        (storedPreference, storedIndex) =>
          !claimedStoredIndexes.has(storedIndex) && (storedPreference.id === undefined || !retiredIds.has(storedPreference.id)),
      )
      .map((keptPreference) => rederiveTastePreference(keptPreference, signalIndex)),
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
    const mergedPreference = mergeAbsorbedTastePreference(workingPreferences[survivorIndex], absorbedPreference, signalIndex);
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
 * @param signalIndex - The journal, indexed, for every preference's support.
 * @returns The folded sections, every convergence and every refusal.
 */
export function foldTasteProfileSections(
  storedProfile: ITasteProfile<ITasteJoinedPreference>,
  sectionUpdate: ITasteProfileSectionUpdate<ITasteWrittenPreference>,
  preferenceRetirement: ITastePreferenceRetirement,
  signalIndex: ITasteSignalIndex,
): ITasteProfileFoldResult {
  const userSectionFold =
    sectionUpdate.userSection === undefined
      ? undefined
      : foldTasteSection(TASTE_USER_SECTION_NAME, storedProfile.userSection, sectionUpdate.userSection, preferenceRetirement, signalIndex);
  const projectSectionFolds = Object.entries(sectionUpdate.projectSections ?? {}).map(
    ([projectId, projectSection]) =>
      [
        projectId,
        foldTasteSection(projectId, storedProfile.projectSections[projectId] ?? null, projectSection, preferenceRetirement, signalIndex),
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
