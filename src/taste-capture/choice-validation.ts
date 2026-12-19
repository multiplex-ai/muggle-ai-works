/**
 * Holds the model's answer to the turns it was given: nothing it invented is kept as the user's words.
 */

import {
  TastePolarity,
  TasteSubject,
  type ITasteCustomDiscipline,
  type TasteDisciplineId,
} from "../../packages/mcps/src/shared/taste-profile/types.js";
import { DECIDED_MAX_CHARACTERS, QUOTE_MAX_CHARACTERS } from "./constants.js";
import { listClassifiableDisciplines } from "./custom-discipline-classification.js";
import { screenChatText } from "./screening.js";
import type { ChatTurn, ExtractedChoice } from "./types.js";

function isMember<Member extends string>(members: readonly Member[], candidate: unknown): candidate is Member {
  return members.includes(candidate as Member);
}

function nonBlankString(candidate: unknown): string | undefined {
  return typeof candidate === "string" && candidate.trim() !== "" ? candidate : undefined;
}

function validateChoice(
  rawChoice: unknown,
  turns: ChatTurn[],
  classifiableDisciplines: readonly TasteDisciplineId[],
): ExtractedChoice | undefined {
  if (typeof rawChoice !== "object" || rawChoice === null) return undefined;
  const fields = rawChoice as Record<string, unknown>;
  const turn = typeof fields.turnIndex === "number" ? turns[fields.turnIndex] : undefined;
  const quote = nonBlankString(fields.quote);
  const decided = nonBlankString(fields.decided);
  const { polarity, subject, discipline } = fields;
  if (!turn || !quote || !decided || !turn.said.includes(quote)) return undefined;
  if (!isMember(Object.values(TastePolarity), polarity) || !isMember(Object.values(TasteSubject), subject)) return undefined;
  if (!isMember<TasteDisciplineId>(classifiableDisciplines, discipline)) return undefined;

  const claimedSample = nonBlankString(fields.rejectedSample);
  const isSampleShown = claimedSample !== undefined && turn.context.includes(claimedSample);
  const fallbackSample = polarity === TastePolarity.Rejected ? turn.context : "";
  const rejectedSample = isSampleShown ? claimedSample : fallbackSample;
  return {
    turn: turn,
    quote: quote.slice(0, QUOTE_MAX_CHARACTERS),
    polarity: polarity,
    subject: subject,
    discipline: discipline,
    decided: screenChatText(decided).slice(0, DECIDED_MAX_CHARACTERS),
    ...(rejectedSample ? { rejectedSample: rejectedSample } : {}),
  };
}

/**
 * The model's choices that quote their turn verbatim and name known values, a custom discipline's id among them. A
 * rejected sample is kept only when it appears in the turn's context; a rejection without one takes the context.
 */
export function validateExtractedChoices(
  rawChoices: unknown[],
  turns: ChatTurn[],
  customDisciplines: readonly ITasteCustomDiscipline[] = [],
): ExtractedChoice[] {
  const classifiableDisciplines = listClassifiableDisciplines(customDisciplines);
  return rawChoices.flatMap((rawChoice) => {
    const choice = validateChoice(rawChoice, turns, classifiableDisciplines);
    return choice ? [choice] : [];
  });
}
