/**
 * Narrows a taste profile to some disciplines' preferences. Sections are kept even when left empty.
 */

import {
  TasteDiscipline,
  type ITastePreferenceRow,
  type ITasteProfile,
  type ITasteSection,
  type TasteDisciplineId,
} from "./types.js";

function filterSectionPreferences<TPreference extends Pick<ITastePreferenceRow, "discipline">>(
  tasteSection: ITasteSection<TPreference>,
  isKept: (preference: TPreference) => boolean,
): ITasteSection<TPreference> {
  return { ...tasteSection, preferences: tasteSection.preferences.filter(isKept) };
}

function filterProfilePreferences<TPreference extends Pick<ITastePreferenceRow, "discipline">>(
  tasteProfile: ITasteProfile<TPreference>,
  isKept: (preference: TPreference) => boolean,
): ITasteProfile<TPreference> {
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
export function filterTasteProfileByDisciplines<TPreference extends Pick<ITastePreferenceRow, "discipline">>(
  tasteProfile: ITasteProfile<TPreference>,
  disciplines: readonly TasteDisciplineId[],
): ITasteProfile<TPreference> {
  const servedDisciplines = new Set<TasteDisciplineId>([...disciplines, TasteDiscipline.General]);
  return filterProfilePreferences(tasteProfile, (preference) => servedDisciplines.has(preference.discipline));
}

/**
 * Which of some disciplines a section holds preferences in.
 * @param tasteSection - The section to inspect.
 * @param disciplines - The disciplines to look for.
 * @returns Those of `disciplines` with at least one preference in the section, in the given order.
 */
export function listSectionDisciplinesPresent<TPreference extends Pick<ITastePreferenceRow, "discipline">>(
  tasteSection: ITasteSection<TPreference>,
  disciplines: readonly TasteDisciplineId[],
): TasteDisciplineId[] {
  return disciplines.filter((discipline) =>
    tasteSection.preferences.some((preference) => preference.discipline === discipline),
  );
}

/**
 * A section without its preferences in some disciplines.
 * @param tasteSection - The section to narrow; not modified.
 * @param disciplines - The disciplines to drop.
 * @returns The narrowed copy.
 */
export function removeSectionDisciplinePreferences<TPreference extends Pick<ITastePreferenceRow, "discipline">>(
  tasteSection: ITasteSection<TPreference>,
  disciplines: readonly TasteDisciplineId[],
): ITasteSection<TPreference> {
  return filterSectionPreferences(tasteSection, (preference) => !disciplines.includes(preference.discipline));
}

/**
 * A profile without any preference in some disciplines.
 * @param tasteProfile - The profile to narrow; not modified.
 * @param disciplines - The disciplines to drop.
 * @returns The narrowed copy.
 */
export function removeProfileDisciplinePreferences<TPreference extends Pick<ITastePreferenceRow, "discipline">>(
  tasteProfile: ITasteProfile<TPreference>,
  disciplines: readonly TasteDisciplineId[],
): ITasteProfile<TPreference> {
  return filterProfilePreferences(tasteProfile, (preference) => !disciplines.includes(preference.discipline));
}
