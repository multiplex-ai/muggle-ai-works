/**
 * Holds back an upload that would silently drop much of what the server already holds.
 */

import { TASTE_UPLOAD_SHRINK_THRESHOLD } from "./constants.js";
import { listNamedTasteSections } from "./taste-named-sections.js";
import { buildTastePreferenceStatementKey } from "./taste-preference-identity.js";
import type { ITastePreference, ITasteProfile, ITasteSection, ITasteSectionShrink } from "./types.js";

function sumSignalCounts(preferences: readonly ITastePreference[]): number {
  return preferences.reduce((signalTotal, preference) => signalTotal + preference.signalCount, 0);
}

function isOverShrinkThreshold(serverTotal: number, sentTotal: number): boolean {
  return serverTotal > 0 && (serverTotal - sentTotal) / serverTotal > TASTE_UPLOAD_SHRINK_THRESHOLD;
}

function listDroppedStatements(serverSection: ITasteSection, sentSection: ITasteSection): string[] {
  const sentIds = new Set(sentSection.preferences.map((preference) => preference.id).filter((preferenceId) => preferenceId !== undefined));
  const sentStatementKeys = new Set(sentSection.preferences.map(buildTastePreferenceStatementKey));
  return serverSection.preferences
    .filter(
      (serverPreference) =>
        !(serverPreference.id !== undefined && sentIds.has(serverPreference.id)) &&
        !sentStatementKeys.has(buildTastePreferenceStatementKey(serverPreference)),
    )
    .map((serverPreference) => serverPreference.statement);
}

/**
 * Sections an upload would shrink by more than a quarter against the server copy: in server preferences the upload
 * no longer holds by id or statement, so lessons replaced by others count as dropped, or in their summed signal count.
 * Only sections being sent are compared; a section the server lacks never shrinks.
 * @param sentProfile - The screened profile about to be sent.
 * @param serverProfile - The server copy, as the backend returned it.
 * @returns One entry per shrunk section, naming what would be dropped; empty when the upload may proceed.
 */
export function findShrunkTasteSections(sentProfile: ITasteProfile, serverProfile: ITasteProfile): ITasteSectionShrink[] {
  const serverSectionsByName = new Map(listNamedTasteSections(serverProfile));
  return listNamedTasteSections(sentProfile).flatMap(([sectionName, sentSection]) => {
    const serverSection = serverSectionsByName.get(sectionName);
    if (serverSection === undefined) {
      return [];
    }
    const sectionShrink: ITasteSectionShrink = {
      sectionName: sectionName,
      serverPreferenceCount: serverSection.preferences.length,
      sentPreferenceCount: sentSection.preferences.length,
      serverSignalCount: sumSignalCounts(serverSection.preferences),
      sentSignalCount: sumSignalCounts(sentSection.preferences),
      droppedStatements: listDroppedStatements(serverSection, sentSection),
    };
    const keptServerPreferenceCount = sectionShrink.serverPreferenceCount - sectionShrink.droppedStatements.length;
    const isShrunk =
      isOverShrinkThreshold(sectionShrink.serverPreferenceCount, keptServerPreferenceCount) ||
      isOverShrinkThreshold(sectionShrink.serverSignalCount, sectionShrink.sentSignalCount);
    return isShrunk ? [sectionShrink] : [];
  });
}

/**
 * One line per shrunk section for the upload's message.
 * @param shrunkSections - What `findShrunkTasteSections` returned.
 * @returns e.g. `user: 61 → 9 preferences, 240 → 31 signals`, joined with `; `.
 */
export function describeShrunkTasteSections(shrunkSections: readonly ITasteSectionShrink[]): string {
  return shrunkSections
    .map(
      (sectionShrink) =>
        `${sectionShrink.sectionName}: ${sectionShrink.serverPreferenceCount} → ${sectionShrink.sentPreferenceCount} preferences, ` +
        `${sectionShrink.serverSignalCount} → ${sectionShrink.sentSignalCount} signals`,
    )
    .join("; ");
}
