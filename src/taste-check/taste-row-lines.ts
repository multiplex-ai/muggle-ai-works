/**
 * A preference as a session reads it: its rule, scope and id, with its examples under it when it has them.
 */

import type { ITasteContextEntry, ITastePreferenceRow } from "../../packages/mcps/src/shared/taste-profile/types.js";

/**
 * One row's lines.
 * @param preference - The row.
 * @param contextEntry - Its context entry, which holds its examples.
 * @returns `- statement (appliesWhen) [id]`, then `Follows:` and `Breaks:` lines when it has examples.
 */
export function renderTasteRowLines(preference: ITastePreferenceRow, contextEntry: ITasteContextEntry | undefined): string {
  const scopePart = preference.appliesWhen ? ` (${preference.appliesWhen})` : "";
  const idPart = preference.id ? ` [${preference.id}]` : "";
  const rowLine = `- ${preference.statement}${scopePart}${idPart}`;
  const examples = contextEntry?.examples;
  if (!examples?.follows || !examples.breaks) return rowLine;
  return [rowLine, `  Follows: ${examples.follows}`, `  Breaks: ${examples.breaks}`].join("\n");
}
