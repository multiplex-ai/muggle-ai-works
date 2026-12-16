/**
 * Gives every preference a stable id and the time it first appeared, so effect data can hang off it across builds.
 */

import { createHash } from "crypto";

import { TASTE_PREFERENCE_ID_HEX_LENGTH, TASTE_PREFERENCE_ID_PATTERN, TASTE_PREFERENCE_ID_PREFIX } from "./constants.js";
import type { ITastePreferenceRow, ITasteSection } from "./types.js";

/**
 * Key two preferences share when they state the same taste in the same discipline, whatever their ids.
 * @param preference - The preference to key.
 * @returns The discipline and the statement, lowercased with whitespace collapsed.
 */
export function buildTastePreferenceStatementKey(preference: Pick<ITastePreferenceRow, "discipline" | "statement">): string {
  return `${preference.discipline}|${preference.statement.replace(/\s+/g, " ").trim().toLowerCase()}`;
}

/**
 * A new id for a preference, derived from its content so a re-read before the id is stored yields the same one.
 * @param preference - The preference needing an id.
 * @param usedPreferenceIds - Ids already taken in its section.
 * @returns `tp_` plus 12 lowercase hex characters, distinct from every used id.
 */
export function createTastePreferenceId(
  preference: Pick<ITastePreferenceRow, "discipline" | "statement" | "appliesWhen">,
  usedPreferenceIds: ReadonlySet<string>,
): string {
  for (let collisionIndex = 0; ; collisionIndex += 1) {
    const idSeed = `${buildTastePreferenceStatementKey(preference)}|${preference.appliesWhen}|${collisionIndex}`;
    const candidateId =
      TASTE_PREFERENCE_ID_PREFIX + createHash("sha256").update(idSeed).digest("hex").slice(0, TASTE_PREFERENCE_ID_HEX_LENGTH);
    if (!usedPreferenceIds.has(candidateId)) {
      return candidateId;
    }
  }
}

function hasResolvedIdentity(preference: ITastePreferenceRow): boolean {
  return (
    preference.id !== undefined && TASTE_PREFERENCE_ID_PATTERN.test(preference.id) && preference.firstSeenAt !== undefined
  );
}

/**
 * Whether every preference of a section already has a well-formed id and a first-seen time.
 * @param tasteSection - The section to inspect.
 * @returns True when nothing needs assigning.
 */
export function isSectionIdentityResolved<TPreference extends ITastePreferenceRow>(
  tasteSection: ITasteSection<TPreference>,
): boolean {
  const sectionIds = new Set(tasteSection.preferences.map((preference) => preference.id));
  return sectionIds.size === tasteSection.preferences.length && tasteSection.preferences.every(hasResolvedIdentity);
}

// A preference that predates first-seen times existed by its last supporting signal; a build's own time would hide
// every correction recorded since.
function resolveFallbackFirstSeenAt(lastSeenAt: string, distilledAt: string): string {
  return Date.parse(lastSeenAt) <= Date.parse(distilledAt) ? lastSeenAt : distilledAt;
}

/**
 * Give each preference lacking one a well-formed id, distinct within the section, and a first-seen time. Ids already
 * present are kept; a duplicate or malformed one is replaced. The input is not modified.
 * @param tasteSection - The section to resolve.
 * @returns The section with every preference identified; a missing `firstSeenAt` becomes the preference's
 *   `lastSeenAt` or the section's `distilledAt`, whichever is earlier.
 */
export function resolveSectionPreferenceIdentity<TPreference extends ITastePreferenceRow>(
  tasteSection: ITasteSection<TPreference>,
): ITasteSection<TPreference> {
  const usedPreferenceIds = new Set<string>();
  const identifiedPreferences = tasteSection.preferences.map((preference) => {
    const isKeptId =
      preference.id !== undefined && TASTE_PREFERENCE_ID_PATTERN.test(preference.id) && !usedPreferenceIds.has(preference.id);
    const preferenceId = isKeptId ? (preference.id as string) : createTastePreferenceId(preference, usedPreferenceIds);
    usedPreferenceIds.add(preferenceId);
    return {
      ...preference,
      id: preferenceId,
      firstSeenAt: preference.firstSeenAt ?? resolveFallbackFirstSeenAt(preference.lastSeenAt, tasteSection.distilledAt),
    };
  });
  return { ...tasteSection, preferences: identifiedPreferences };
}
