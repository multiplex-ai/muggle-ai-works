/**
 * Character budget checks for taste sections.
 */

import { TASTE_ALLOWANCE_LABELS, TASTE_SECTION_CHARACTER_BUDGET } from "./constants.js";
import { listNamedTasteSections } from "./taste-named-sections.js";
import {
  TasteAllowance,
  TasteDiscipline,
  type ITastePreference,
  type ITasteProfileSectionUpdate,
  type ITasteSection,
  type ITasteSectionBudgetViolation,
  type TasteAllowanceCharacterCounts,
} from "./types.js";

function countPreferenceCharacters(preference: ITastePreference): number {
  const exampleCharacterCount =
    preference.examples === undefined ? 0 : preference.examples.follows.length + preference.examples.breaks.length;
  return (
    preference.statement.length +
    preference.appliesWhen.length +
    preference.evidence.reduce((characterCount, evidence) => characterCount + evidence.excerpt.length, 0) +
    exampleCharacterCount
  );
}

function resolvePreferenceAllowance(preference: ITastePreference): TasteAllowance {
  return preference.discipline === TasteDiscipline.Code ? TasteAllowance.Code : TasteAllowance.OtherDisciplines;
}

/**
 * Characters of a section's statements, contexts, evidence excerpts and examples, the text an agent renders into its
 * prompt, split by allowance. A preference without a discipline counts with the other disciplines.
 * @param tasteSection - The section to measure.
 * @returns The summed length per allowance.
 */
export function countSectionCharacters(tasteSection: ITasteSection): TasteAllowanceCharacterCounts {
  const characterCounts: TasteAllowanceCharacterCounts = {
    [TasteAllowance.Code]: 0,
    [TasteAllowance.OtherDisciplines]: 0,
  };
  for (const preference of tasteSection.preferences) {
    characterCounts[resolvePreferenceAllowance(preference)] += countPreferenceCharacters(preference);
  }
  return characterCounts;
}

// The lowest-ranked preference holding the most evidence entries gives one up first, so the best-supported lessons
// keep their excerpts longest.
function findEvidenceTrimIndex(preferences: readonly ITastePreference[], allowance: TasteAllowance): number {
  let trimIndex = -1;
  preferences.forEach((preference, preferenceIndex) => {
    const isTrimmable = resolvePreferenceAllowance(preference) === allowance && preference.evidence.length > 1;
    if (isTrimmable && (trimIndex < 0 || preference.evidence.length >= preferences[trimIndex].evidence.length)) {
      trimIndex = preferenceIndex;
    }
  });
  return trimIndex;
}

function dropOldestEvidence(preference: ITastePreference): ITastePreference {
  const newestFirstEvidence = [...preference.evidence].sort(
    (leftEvidence, rightEvidence) => Date.parse(rightEvidence.recordedAt) - Date.parse(leftEvidence.recordedAt),
  );
  return { ...preference, evidence: newestFirstEvidence.slice(0, -1) };
}

/**
 * Trim evidence before any lesson is cut: while an allowance is over budget, drop the oldest evidence entry of the
 * lowest-ranked preference holding the most, keeping at least one per preference. Signal counts are untouched.
 * @param tasteSection - A section ranked best first.
 * @returns The section with evidence trimmed only as far as each allowance needs; it may still be over budget.
 */
export function trimSectionEvidenceToAllowances(tasteSection: ITasteSection): ITasteSection {
  const trimmedPreferences = [...tasteSection.preferences];
  for (const allowance of Object.values(TasteAllowance)) {
    while (countSectionCharacters({ ...tasteSection, preferences: trimmedPreferences })[allowance] > TASTE_SECTION_CHARACTER_BUDGET) {
      const trimIndex = findEvidenceTrimIndex(trimmedPreferences, allowance);
      if (trimIndex < 0) {
        break;
      }
      trimmedPreferences[trimIndex] = dropOldestEvidence(trimmedPreferences[trimIndex]);
    }
  }
  return { ...tasteSection, preferences: trimmedPreferences };
}

/**
 * Section allowances whose text exceeds the budget.
 * @param sectionUpdate - Sections to check; a full profile qualifies once its null user section is dropped.
 * @returns One entry per section and allowance over budget; empty when all fit.
 */
export function findOverBudgetSections(sectionUpdate: ITasteProfileSectionUpdate): ITasteSectionBudgetViolation[] {
  return listNamedTasteSections(sectionUpdate).flatMap(([sectionName, tasteSection]) => {
    const characterCounts = countSectionCharacters(tasteSection);
    return Object.values(TasteAllowance)
      .filter((allowance) => characterCounts[allowance] > TASTE_SECTION_CHARACTER_BUDGET)
      .map((allowance) => ({
        sectionName: sectionName,
        allowance: allowance,
        characterCount: characterCounts[allowance],
      }));
  });
}

/**
 * Names each over-budget section and allowance for a refusal message.
 * @param budgetViolations - Violations from {@link findOverBudgetSections}.
 * @returns For example `user (Code), p1 (other disciplines)`.
 */
export function describeBudgetViolations(budgetViolations: ITasteSectionBudgetViolation[]): string {
  return budgetViolations
    .map((violation) => `${violation.sectionName} (${TASTE_ALLOWANCE_LABELS[violation.allowance]})`)
    .join(", ");
}
