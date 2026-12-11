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
    const allowance =
      preference.discipline === TasteDiscipline.Code ? TasteAllowance.Code : TasteAllowance.OtherDisciplines;
    characterCounts[allowance] += countPreferenceCharacters(preference);
  }
  return characterCounts;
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
