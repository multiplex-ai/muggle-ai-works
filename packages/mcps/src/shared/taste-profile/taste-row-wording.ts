/**
 * Holds every row a build writes to the wording bar: within the word limits and free of vague terms.
 */

import { TASTE_ROW_SCOPE_MAX_WORDS, TASTE_ROW_STATEMENT_MAX_WORDS, TASTE_ROW_VAGUE_TERMS } from "./constants.js";
import type { ITastePreferenceRow, ITasteRowWordingFault, ITasteSection } from "./types.js";

/**
 * Words in a rule or scope: tokens holding a letter or digit, so `:`, `+`, `>` and `;` cost nothing.
 * @param rowText - A rule or a scope.
 * @returns The word count.
 */
export function countTasteRowWords(rowText: string): number {
  return rowText.split(/\s+/).filter((token) => /[\p{L}\p{N}]/u.test(token)).length;
}

function findVagueTerms(rowText: string): string[] {
  const rowWords = new Set(rowText.toLowerCase().match(/[\p{L}]+/gu) ?? []);
  return TASTE_ROW_VAGUE_TERMS.filter((vagueTerm) => rowWords.has(vagueTerm));
}

/**
 * What keeps one row off the wording bar.
 * @param row - The row's rule and scope.
 * @returns One line per problem; empty when the row meets the bar.
 */
export function findTasteRowWordingProblems(row: Pick<ITastePreferenceRow, "statement" | "appliesWhen">): string[] {
  const statementWordCount = countTasteRowWords(row.statement);
  const scopeWordCount = countTasteRowWords(row.appliesWhen);
  return [
    ...(statementWordCount > TASTE_ROW_STATEMENT_MAX_WORDS
      ? [`rule has ${statementWordCount} words, at most ${TASTE_ROW_STATEMENT_MAX_WORDS}`]
      : []),
    ...(scopeWordCount > TASTE_ROW_SCOPE_MAX_WORDS ? [`scope has ${scopeWordCount} words, at most ${TASTE_ROW_SCOPE_MAX_WORDS}`] : []),
    ...findVagueTerms(`${row.statement} ${row.appliesWhen}`).map((vagueTerm) => `vague term "${vagueTerm}"`),
  ];
}

/**
 * Every row of a written section that misses the wording bar.
 * @param sectionName - `user` or the project id.
 * @param writtenSection - The rows as the build wrote them, before they are folded into the stored ones.
 * @returns One fault per row that misses it.
 */
export function findSectionWordingFaults(
  sectionName: string,
  writtenSection: ITasteSection<Pick<ITastePreferenceRow, "statement" | "appliesWhen">>,
): ITasteRowWordingFault[] {
  return writtenSection.preferences.flatMap((row) => {
    const problems = findTasteRowWordingProblems(row);
    return problems.length === 0 ? [] : [{ sectionName: sectionName, statement: row.statement, problems: problems }];
  });
}
