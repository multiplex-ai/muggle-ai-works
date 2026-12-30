/**
 * Joins each profile row with its context entry, and splits a joined preference back into the two.
 */

import { TASTE_LOCAL_ONLY_EVIDENCE_KINDS } from "./constants.js";
import type {
  ITasteContextEntry,
  ITasteEvidence,
  ITasteJoinedPreference,
  ITastePreferenceRow,
  ITasteProfile,
  ITasteProfileContext,
  ITasteSection,
  ITasteSignalRef,
  TasteSectionContext,
} from "./types.js";

/**
 * Key of a signal's kind and recorded time, the same however the time is spelled.
 * @param signalRef - A reference, or a journaled signal.
 * @returns `<kind>|<epoch milliseconds>`.
 */
export function buildSignalKindTimeKey(signalRef: Pick<ITasteSignalRef, "kind" | "recordedAt">): string {
  return `${signalRef.kind}|${Date.parse(signalRef.recordedAt)}`;
}

/**
 * Identity of the signal a reference names: the journal's id, or its kind and recorded time when it carries none.
 * @param signalRef - The reference.
 * @returns The signal id, or the kind-and-time key.
 */
export function buildSignalRefKey(signalRef: ITasteSignalRef): string {
  return signalRef.signalId ?? buildSignalKindTimeKey(signalRef);
}

/**
 * The signal each evidence entry was excerpted from, named by kind and recorded time.
 * @param evidence - The evidence entries.
 * @returns One reference per entry.
 */
export function listEvidenceSignalRefs(evidence: readonly ITasteEvidence[]): ITasteSignalRef[] {
  return evidence.map((evidenceEntry) => ({ kind: evidenceEntry.kind, recordedAt: evidenceEntry.recordedAt }));
}

/**
 * Union of signal references, one per signal: references carrying the journal's id are one per id, and a reference
 * without an id names the same signal as one with an id when kind and recorded time match.
 * @param signalRefLists - The references to unite, in any order.
 * @returns The union, oldest first.
 */
export function uniteSignalRefs(...signalRefLists: Readonly<ITasteSignalRef[]>[]): ITasteSignalRef[] {
  const identifiedRefsById = new Map<string, ITasteSignalRef>();
  const anonymousRefsByKindTime = new Map<string, ITasteSignalRef>();
  for (const signalRef of signalRefLists.flat()) {
    if (signalRef.signalId !== undefined) {
      if (!identifiedRefsById.has(signalRef.signalId)) {
        identifiedRefsById.set(signalRef.signalId, signalRef);
      }
    } else if (!anonymousRefsByKindTime.has(buildSignalKindTimeKey(signalRef))) {
      anonymousRefsByKindTime.set(buildSignalKindTimeKey(signalRef), signalRef);
    }
  }
  const identifiedKindTimes = new Set([...identifiedRefsById.values()].map(buildSignalKindTimeKey));
  return [
    ...identifiedRefsById.values(),
    ...[...anonymousRefsByKindTime.values()].filter((signalRef) => !identifiedKindTimes.has(buildSignalKindTimeKey(signalRef))),
  ].sort((leftSignalRef, rightSignalRef) => Date.parse(leftSignalRef.recordedAt) - Date.parse(rightSignalRef.recordedAt));
}

/**
 * Whether a chat signal backs a preference, read from its flag, its evidence or its signal references.
 * @param joinedPreference - The preference with its context fields.
 * @returns True when any supporting signal came from chat.
 */
export function isChatBackedJoinedPreference(
  joinedPreference: Pick<ITasteJoinedPreference, "isChatBacked" | "evidence" | "signalRefs">,
): boolean {
  return (
    joinedPreference.isChatBacked === true ||
    joinedPreference.evidence.some((evidenceEntry) => TASTE_LOCAL_ONLY_EVIDENCE_KINDS.includes(evidenceEntry.kind)) ||
    (joinedPreference.signalRefs ?? []).some((signalRef) => TASTE_LOCAL_ONLY_EVIDENCE_KINDS.includes(signalRef.kind))
  );
}

/**
 * A row with its context entry's fields beside it.
 * @param row - The profile row.
 * @param contextEntry - Its entry; absent, the row's scope stands in for the context and it has no evidence.
 * @returns The joined preference.
 */
export function joinTastePreference(row: ITastePreferenceRow, contextEntry: ITasteContextEntry | undefined): ITasteJoinedPreference {
  return {
    ...row,
    context: contextEntry?.context ?? row.appliesWhen,
    ...(contextEntry?.examples === undefined ? {} : { examples: contextEntry.examples }),
    evidence: contextEntry?.evidence ?? [],
    signalRefs: contextEntry?.signalRefs ?? [],
    ...(contextEntry?.absorbed === undefined || contextEntry.absorbed.length === 0 ? {} : { absorbed: contextEntry.absorbed }),
  };
}

/**
 * Split a joined preference into its row and its context entry. The row records whether chat backs it, and the entry
 * references every signal its evidence was excerpted from.
 * @param joinedPreference - A preference that already has its id.
 * @returns The row and the entry.
 */
export function splitTastePreference(joinedPreference: ITasteJoinedPreference): {
  row: ITastePreferenceRow;
  contextEntry: ITasteContextEntry;
} {
  const {
    context: context,
    examples: examples,
    evidence: evidence,
    signalRefs: signalRefs,
    absorbed: absorbed,
    isChatBacked: _joinedChatBackedFlag,
    ...rowFields
  } = joinedPreference;
  return {
    row: { ...rowFields, ...(isChatBackedJoinedPreference(joinedPreference) ? { isChatBacked: true } : {}) },
    contextEntry: {
      preferenceId: joinedPreference.id as string,
      context: context ?? joinedPreference.appliesWhen,
      ...(examples === undefined ? {} : { examples: examples }),
      evidence: evidence,
      signalRefs: uniteSignalRefs(signalRefs ?? [], listEvidenceSignalRefs(evidence)),
      ...(absorbed === undefined || absorbed.length === 0 ? {} : { absorbed: absorbed }),
    },
  };
}

/**
 * Join every row of a section with its entry.
 * @param tasteSection - The section's rows.
 * @param sectionContext - The section's entries by id.
 * @returns The joined section.
 */
export function joinTasteSection(
  tasteSection: ITasteSection,
  sectionContext: TasteSectionContext,
): ITasteSection<ITasteJoinedPreference> {
  return {
    ...tasteSection,
    preferences: tasteSection.preferences.map((row) =>
      joinTastePreference(row, row.id === undefined ? undefined : sectionContext[row.id]),
    ),
  };
}

/**
 * Split a joined section into its rows and its entries.
 * @param joinedSection - A section whose every preference has its id.
 * @returns The rows and the entries by id.
 */
export function splitTasteSection(joinedSection: ITasteSection<ITasteJoinedPreference>): {
  tasteSection: ITasteSection;
  sectionContext: TasteSectionContext;
} {
  const sectionContext: TasteSectionContext = {};
  const rows = joinedSection.preferences.map((joinedPreference) => {
    const { row, contextEntry } = splitTastePreference(joinedPreference);
    sectionContext[contextEntry.preferenceId] = contextEntry;
    return row;
  });
  return { tasteSection: { ...joinedSection, preferences: rows }, sectionContext: sectionContext };
}

/**
 * Join every section of a profile with its context.
 * @param tasteProfile - The rows.
 * @param tasteContext - The context file.
 * @returns The joined profile.
 */
export function joinTasteProfile(
  tasteProfile: ITasteProfile,
  tasteContext: ITasteProfileContext,
): ITasteProfile<ITasteJoinedPreference> {
  return {
    ...tasteProfile,
    userSection: tasteProfile.userSection ? joinTasteSection(tasteProfile.userSection, tasteContext.userSection ?? {}) : null,
    projectSections: Object.fromEntries(
      Object.entries(tasteProfile.projectSections).map(([projectId, projectSection]) => [
        projectId,
        joinTasteSection(projectSection, tasteContext.projectSections[projectId] ?? {}),
      ]),
    ),
  };
}
