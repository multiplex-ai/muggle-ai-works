/**
 * Rules for custom disciplines: identifiers, names, labels and the order disciplines are shown in.
 */

import { randomBytes } from "crypto";

import {
  TASTE_CUSTOM_DISCIPLINE_ID_HEX_LENGTH,
  TASTE_CUSTOM_DISCIPLINE_ID_PATTERN,
  TASTE_CUSTOM_DISCIPLINE_ID_PREFIX,
  TASTE_DISCIPLINE_LABELS,
} from "./constants.js";
import { TasteDiscipline, type ITasteCustomDiscipline, type TasteDisciplineId } from "./types.js";

function drawRandomHex(): string {
  return randomBytes(TASTE_CUSTOM_DISCIPLINE_ID_HEX_LENGTH / 2).toString("hex");
}

function toNameKey(disciplineName: string): string {
  return disciplineName.replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * Whether a discipline is a custom one's identifier rather than a built-in value.
 * @param disciplineId - The discipline to inspect.
 * @returns True for `td_` plus 12 lowercase hex characters.
 */
export function isTasteCustomDisciplineId(disciplineId: TasteDisciplineId): boolean {
  return TASTE_CUSTOM_DISCIPLINE_ID_PATTERN.test(disciplineId);
}

/**
 * Whether a discipline is a built-in value or a defined custom discipline.
 * @param disciplineId - The discipline to inspect.
 * @param customDisciplines - The user's definitions.
 * @returns True when a consumer can read it.
 */
export function isKnownTasteDiscipline(
  disciplineId: TasteDisciplineId,
  customDisciplines: readonly ITasteCustomDiscipline[],
): boolean {
  return (
    (Object.values(TasteDiscipline) as string[]).includes(disciplineId) ||
    customDisciplines.some((customDiscipline) => customDiscipline.id === disciplineId)
  );
}

/**
 * A new custom discipline identifier, drawn again while it collides with a stored one.
 * @param usedDisciplineIds - Identifiers already stored.
 * @param drawHex - Source of 12 lowercase hex characters; random by default (tests pass their own).
 * @returns `td_` plus 12 lowercase hex characters, distinct from every used identifier.
 */
export function createTasteCustomDisciplineId(
  usedDisciplineIds: ReadonlySet<string>,
  drawHex: () => string = drawRandomHex,
): string {
  for (;;) {
    const candidateId = `${TASTE_CUSTOM_DISCIPLINE_ID_PREFIX}${drawHex()}`;
    if (!usedDisciplineIds.has(candidateId)) {
      return candidateId;
    }
  }
}

/**
 * The name of an existing discipline a proposed name matches, ignoring case and repeated spaces.
 * @param proposedName - The name asked for.
 * @param customDisciplines - The user's definitions.
 * @param renamedDisciplineId - The discipline being renamed, whose own name does not count.
 * @returns The matching discipline's name, or undefined when the name is free.
 */
export function findMatchingTasteDisciplineName(
  proposedName: string,
  customDisciplines: readonly ITasteCustomDiscipline[],
  renamedDisciplineId?: string,
): string | undefined {
  const proposedKey = toNameKey(proposedName);
  const builtInNames = Object.entries(TASTE_DISCIPLINE_LABELS).flatMap(([disciplineValue, disciplineLabel]) => [
    disciplineValue,
    disciplineLabel,
  ]);
  const customNames = customDisciplines
    .filter((customDiscipline) => customDiscipline.id !== renamedDisciplineId)
    .map((customDiscipline) => customDiscipline.name);
  return [...builtInNames, ...customNames].find((existingName) => toNameKey(existingName) === proposedKey);
}

/**
 * Custom disciplines in name order, ignoring case.
 * @param customDisciplines - The definitions; not modified.
 * @returns A sorted copy.
 */
export function sortTasteCustomDisciplines(customDisciplines: readonly ITasteCustomDiscipline[]): ITasteCustomDiscipline[] {
  return [...customDisciplines].sort((leftDiscipline, rightDiscipline) =>
    toNameKey(leftDiscipline.name).localeCompare(toNameKey(rightDiscipline.name)),
  );
}

/**
 * The label a discipline is shown under.
 * @param disciplineId - A built-in value or a custom identifier.
 * @param customDisciplines - The user's definitions.
 * @returns The built-in label, the custom discipline's name, or the identifier itself when no definition holds it.
 */
export function resolveTasteDisciplineLabel(
  disciplineId: TasteDisciplineId,
  customDisciplines: readonly ITasteCustomDiscipline[],
): string {
  const builtInLabel = (TASTE_DISCIPLINE_LABELS as Readonly<Record<string, string>>)[disciplineId];
  if (builtInLabel !== undefined) {
    return builtInLabel;
  }
  return customDisciplines.find((customDiscipline) => customDiscipline.id === disciplineId)?.name ?? disciplineId;
}

/**
 * Disciplines in the order the readable copy shows them: the built-ins but General, then custom disciplines by name,
 * then any custom identifier no definition holds, then General.
 * @param customDisciplines - The user's definitions.
 * @param presentDisciplineIds - Disciplines the shown preferences carry, so an undefined identifier still gets a place.
 * @returns Each discipline with its label.
 */
export function listTasteDisciplineHeadings(
  customDisciplines: readonly ITasteCustomDiscipline[],
  presentDisciplineIds: Iterable<TasteDisciplineId>,
): [TasteDisciplineId, string][] {
  const builtInHeadings = Object.entries(TASTE_DISCIPLINE_LABELS).filter(
    ([disciplineValue]) => disciplineValue !== TasteDiscipline.General,
  );
  const customHeadings = sortTasteCustomDisciplines(customDisciplines).map(
    (customDiscipline): [TasteDisciplineId, string] => [customDiscipline.id, customDiscipline.name],
  );
  const shownIds = new Set<string>([...Object.keys(TASTE_DISCIPLINE_LABELS), ...customHeadings.map(([customId]) => customId)]);
  const undefinedHeadings = [...new Set(presentDisciplineIds)]
    .filter((disciplineId) => !shownIds.has(disciplineId))
    .sort()
    .map((disciplineId): [TasteDisciplineId, string] => [disciplineId, disciplineId]);
  return [
    ...builtInHeadings,
    ...customHeadings,
    ...undefinedHeadings,
    [TasteDiscipline.General, TASTE_DISCIPLINE_LABELS[TasteDiscipline.General]],
  ];
}
