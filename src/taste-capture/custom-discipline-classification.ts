/**
 * Adds the user's custom disciplines to a classifier call: the ids it may answer with, the rule for choosing one, and
 * the definitions themselves as input data. With none, every part is the built-in one unchanged.
 */

import type { ITasteCustomDiscipline, TasteDisciplineId } from "../../packages/mcps/src/shared/taste-profile/types.js";
import { CAPTURE_DISCIPLINES, CUSTOM_DISCIPLINE_GUIDANCE } from "./constants.js";

interface IDisciplineItemSchema {
  properties: { discipline: { type: string; enum: readonly string[] } };
}

interface IDisciplineListSchema {
  properties: Record<string, { items: IDisciplineItemSchema }>;
}

/**
 * Disciplines a classified signal may name: the built-ins but General, then each custom discipline's id.
 * @param customDisciplines - The user's definitions.
 * @returns The allowed discipline values.
 */
export function listClassifiableDisciplines(customDisciplines: readonly ITasteCustomDiscipline[]): TasteDisciplineId[] {
  return [...CAPTURE_DISCIPLINES, ...customDisciplines.map((customDiscipline) => customDiscipline.id)];
}

/**
 * A classifier's instructions with the custom discipline rule appended when there are custom disciplines.
 * @param basePrompt - The classifier's built-in instructions.
 * @param customDisciplines - The user's definitions.
 * @returns The instructions to send.
 */
export function buildClassificationSystemPrompt(
  basePrompt: string,
  customDisciplines: readonly ITasteCustomDiscipline[],
): string {
  return customDisciplines.length === 0 ? basePrompt : `${basePrompt} ${CUSTOM_DISCIPLINE_GUIDANCE}`;
}

/**
 * A classifier's output schema whose discipline enum also allows each custom discipline's id.
 * @param baseSchema - The built-in schema: a list under `listKey` of items with a `discipline` enum.
 * @param listKey - The property holding the answer list, e.g. `choices`.
 * @param customDisciplines - The user's definitions.
 * @returns The base schema itself when there are none, otherwise a widened copy.
 */
export function buildClassificationOutputSchema<TSchema extends object>(
  baseSchema: TSchema,
  listKey: string,
  customDisciplines: readonly ITasteCustomDiscipline[],
): TSchema {
  if (customDisciplines.length === 0) {
    return baseSchema;
  }
  const listSchema = (baseSchema as unknown as IDisciplineListSchema).properties[listKey];
  const itemSchema = listSchema.items;
  return {
    ...baseSchema,
    properties: {
      ...(baseSchema as unknown as IDisciplineListSchema).properties,
      [listKey]: {
        ...listSchema,
        items: {
          ...itemSchema,
          properties: {
            ...itemSchema.properties,
            discipline: { ...itemSchema.properties.discipline, enum: listClassifiableDisciplines(customDisciplines) },
          },
        },
      },
    },
  } as TSchema;
}

/**
 * A classifier's input with the custom definitions beside it, when there are any.
 * @param baseInput - The batch the classifier reads.
 * @param customDisciplines - The user's definitions.
 * @returns The input to send.
 *
 * Output shape: `{ turns: [...], customDisciplines: [{ id: "td_4f1c2a9b7e03", name: "Slide decks", coversLine: "…" }] }`
 */
export function buildClassificationInput<TInput extends object>(
  baseInput: TInput,
  customDisciplines: readonly ITasteCustomDiscipline[],
): TInput | (TInput & { customDisciplines: Pick<ITasteCustomDiscipline, "id" | "name" | "coversLine">[] }) {
  if (customDisciplines.length === 0) {
    return baseInput;
  }
  return {
    ...baseInput,
    customDisciplines: customDisciplines.map((customDiscipline) => ({
      id: customDiscipline.id,
      name: customDiscipline.name,
      coversLine: customDiscipline.coversLine,
    })),
  };
}
