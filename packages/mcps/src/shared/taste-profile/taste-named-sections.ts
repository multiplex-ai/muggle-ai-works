/**
 * Pairs each taste section with the name used for it in budget reports and upload state.
 */

import { TASTE_USER_SECTION_NAME } from "./constants.js";
import type { ITasteProfile, ITasteProfileContext, ITasteProfileSectionUpdate, ITasteSection, TasteSectionContext } from "./types.js";

/**
 * The sections a profile or update holds, user-wide first, then each project in stored order.
 * @param tasteSections - A full profile or a section update.
 * @returns `[sectionName, section]` pairs; `user` names the user-wide section, a project id each project section.
 */
export function listNamedTasteSections<TPreference>(
  tasteSections: ITasteProfile<TPreference> | ITasteProfileSectionUpdate<TPreference>,
): Array<[string, ITasteSection<TPreference>]> {
  return [
    ...(tasteSections.userSection
      ? [[TASTE_USER_SECTION_NAME, tasteSections.userSection] as [string, ITasteSection<TPreference>]]
      : []),
    ...Object.entries(tasteSections.projectSections ?? {}),
  ];
}

/**
 * The context of the section a name points at.
 * @param tasteContext - The context file.
 * @param sectionName - `user` or a project id, as {@link listNamedTasteSections} names it.
 * @returns That section's entries; empty when it has none.
 */
export function findNamedSectionContext(tasteContext: ITasteProfileContext, sectionName: string): TasteSectionContext {
  return (
    (sectionName === TASTE_USER_SECTION_NAME ? tasteContext.userSection : tasteContext.projectSections[sectionName]) ?? {}
  );
}