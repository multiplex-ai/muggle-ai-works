/**
 * Narrows a taste profile to some disciplines' preferences. Sections are kept even when left empty.
 */

import { TasteDiscipline, type ITastePreference, type ITasteProfile, type ITasteSection } from "./types.js";

function isCodePreference(preference: ITastePreference): boolean {
  return preference.discipline === TasteDiscipline.Code;
}

function filterSectionPreferences(
  tasteSection: ITasteSection,
  isKept: (preference: ITastePreference) => boolean,
): ITasteSection {
  return { ...tasteSection, preferences: tasteSection.preferences.filter(isKept) };
}

function filterProfilePreferences(
  tasteProfile: ITasteProfile,
  isKept: (preference: ITastePreference) => boolean,
): ITasteProfile {
  return {
    userSection: tasteProfile.userSection ? filterSectionPreferences(tasteProfile.userSection, isKept) : null,
    projectSections: Object.fromEntries(
      Object.entries(tasteProfile.projectSections).map(([projectId, projectSection]) => [
        projectId,
        filterSectionPreferences(projectSection, isKept),
      ]),
    ),
  };
}

/**
 * What a consumer of some disciplines reads: their preferences plus General ones, as the backend serves them.
 * @param tasteProfile - The profile to narrow; not modified.
 * @param disciplines - The consumer's disciplines.
 * @returns The narrowed copy.
 */
export function filterTasteProfileByDisciplines(
  tasteProfile: ITasteProfile,
  disciplines: readonly TasteDiscipline[],
): ITasteProfile {
  const servedDisciplines = new Set([...disciplines, TasteDiscipline.General]);
  return filterProfilePreferences(tasteProfile, (preference) => servedDisciplines.has(preference.discipline));
}

/**
 * Whether a section holds any Code preference.
 * @param tasteSection - The section to inspect.
 * @returns True when at least one preference is Code.
 */
export function hasCodePreferences(tasteSection: ITasteSection): boolean {
  return tasteSection.preferences.some(isCodePreference);
}

/**
 * A section without its Code preferences.
 * @param tasteSection - The section to narrow; not modified.
 * @returns The narrowed copy.
 */
export function removeSectionCodePreferences(tasteSection: ITasteSection): ITasteSection {
  return filterSectionPreferences(tasteSection, (preference) => !isCodePreference(preference));
}

/**
 * A profile without any Code preference.
 * @param tasteProfile - The profile to narrow; not modified.
 * @returns The narrowed copy.
 */
export function removeProfileCodePreferences(tasteProfile: ITasteProfile): ITasteProfile {
  return filterProfilePreferences(tasteProfile, (preference) => !isCodePreference(preference));
}
