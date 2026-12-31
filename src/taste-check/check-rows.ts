/**
 * The rows an artifact is held to: its discipline's plus General's, from the user-wide section and the project's, with
 * way-of-working rows left out, since no artifact can show them.
 */

import { TasteDiscipline, TasteSubject, type ITasteCustomDiscipline, type ITasteStoredProfile, type TasteDisciplineId } from "../../packages/mcps/src/shared/taste-profile/types.js";
import { isTasteCustomDisciplineId } from "../../packages/mcps/src/shared/taste-profile/taste-custom-discipline.js";
import { TASTE_CHECK_KIND_ONLY_DISCIPLINES } from "./constants.js";
import type { ITasteCheckRow } from "./types.js";

/**
 * Every row of the stored taste that a check may judge, the project section's first.
 * @param storedTaste - The profile rows and context entries.
 * @param projectId - The working directory's Muggle Test project, when it has one.
 * @returns The rows, each once.
 */
export function listJudgeableTasteRows(storedTaste: ITasteStoredProfile, projectId: string | undefined): ITasteCheckRow[] {
  const projectSection = projectId ? storedTaste.tasteProfile.projectSections[projectId] : undefined;
  const sections = [
    { section: projectSection, sectionContext: projectId ? storedTaste.tasteContext.projectSections[projectId] : undefined },
    { section: storedTaste.tasteProfile.userSection ?? undefined, sectionContext: storedTaste.tasteContext.userSection ?? undefined },
  ];
  const seenIds = new Set<string>();
  return sections.flatMap(({ section, sectionContext }) =>
    (section?.preferences ?? []).flatMap((preference) => {
      if (!preference.id || seenIds.has(preference.id) || preference.subject === TasteSubject.WayOfWorking) return [];
      seenIds.add(preference.id);
      const contextEntry = sectionContext?.[preference.id];
      return [
        {
          preferenceId: preference.id,
          disciplineId: preference.discipline,
          ...(preference.subject === undefined ? {} : { subject: preference.subject }),
          statement: preference.statement,
          appliesWhen: preference.appliesWhen,
          ...(contextEntry?.context ? { context: contextEntry.context } : {}),
          ...(contextEntry?.examples ? { examples: contextEntry.examples } : {}),
        },
      ];
    }),
  );
}

/**
 * The rows that judge one discipline's artifacts: that discipline's and General's, and, unless kind alone gives the
 * discipline, every custom discipline's, since the judge may place an artifact under a covers line.
 * @param judgeableRows - Every judgeable row.
 * @param disciplineId - The discipline the artifacts' kind gives.
 * @param customDisciplines - The user's custom disciplines.
 * @returns The rows.
 */
export function selectBatchRows(
  judgeableRows: readonly ITasteCheckRow[],
  disciplineId: TasteDisciplineId,
  customDisciplines: readonly ITasteCustomDiscipline[],
): ITasteCheckRow[] {
  const isKindOnly = TASTE_CHECK_KIND_ONLY_DISCIPLINES.includes(disciplineId as TasteDiscipline);
  const customIds = new Set(customDisciplines.map((customDiscipline) => customDiscipline.id));
  return judgeableRows.filter(
    (row) =>
      row.disciplineId === disciplineId ||
      row.disciplineId === TasteDiscipline.General ||
      (!isKindOnly && isTasteCustomDisciplineId(row.disciplineId) && customIds.has(row.disciplineId)),
  );
}

/**
 * The custom disciplines that hold rows, which the judge may place an artifact under.
 * @param judgeableRows - Every judgeable row.
 * @param customDisciplines - The user's custom disciplines.
 * @returns The ones holding rows.
 */
export function listCustomDisciplinesHoldingRows(
  judgeableRows: readonly ITasteCheckRow[],
  customDisciplines: readonly ITasteCustomDiscipline[],
): ITasteCustomDiscipline[] {
  const heldIds = new Set(judgeableRows.map((row) => row.disciplineId));
  return customDisciplines.filter((customDiscipline) => heldIds.has(customDiscipline.id));
}
