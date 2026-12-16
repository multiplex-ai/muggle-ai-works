/**
 * Character budget checks for taste sections.
 */

import { TASTE_ALLOWANCE_LABELS, TASTE_SECTION_CHARACTER_BUDGET } from "./constants.js";
import { listNamedTasteSections } from "./taste-named-sections.js";
import {
  TasteAllowance,
  TasteDiscipline,
  type ITastePreferenceRow,
  type ITasteProfileSectionUpdate,
  type ITasteSection,
  type ITasteSectionBudgetViolation,
  type TasteAllowanceCharacterCounts,
} from "./types.js";

function resolvePreferenceAllowance(preference: Pick<ITastePreferenceRow, "statement" | "appliesWhen" | "discipline">): TasteAllowance {
  return preference.discipline === TasteDiscipline.Code ? TasteAllowance.Code : TasteAllowance.OtherDisciplines;
}

/**
 * Characters of a section's rules and scopes, split by allowance; context, examples and evidence sit outside the
 * allowances. A preference without a discipline counts with the other disciplines.
 * @param tasteSection - The section to measure.
 * @returns The summed length per allowance.
 */
export function countSectionCharacters<TPreference extends Pick<ITastePreferenceRow, "statement" | "appliesWhen" | "discipline">>(
  tasteSection: ITasteSection<TPreference>,
): TasteAllowanceCharacterCounts {
  const characterCounts: TasteAllowanceCharacterCounts = {
    [TasteAllowance.Code]: 0,
    [TasteAllowance.OtherDisciplines]: 0,
  };
  for (const preference of tasteSection.preferences) {
    characterCounts[resolvePreferenceAllowance(preference)] += preference.statement.length + preference.appliesWhen.length;
  }
  return characterCounts;
}

/**
 * Section allowances whose text exceeds the budget.
 * @param sectionUpdate - Sections to check; a full profile qualifies once its null user section is dropped.
 * @returns One entry per section and allowance over budget; empty when all fit.
 */
export function findOverBudgetSections<TPreference extends Pick<ITastePreferenceRow, "statement" | "appliesWhen" | "discipline">>(
  sectionUpdate: ITasteProfileSectionUpdate<TPreference>,
): ITasteSectionBudgetViolation[] {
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
 * @returns For example `user (Code, 120 over), p1 (other disciplines, 45 over)`.
 */
export function describeBudgetViolations(budgetViolations: readonly ITasteSectionBudgetViolation[]): string {
  return budgetViolations
    .map(
      (violation) =>
        `${violation.sectionName} (${TASTE_ALLOWANCE_LABELS[violation.allowance]}, ${violation.characterCount - TASTE_SECTION_CHARACTER_BUDGET} over)`,
    )
    .join(", ");
}
