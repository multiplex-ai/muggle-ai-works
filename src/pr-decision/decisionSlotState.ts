import { join } from "path";
import { SLOT_STATE_FILE_NAME } from "../guardrails/constants.js";
import { slotWorkingTrees } from "../guardrails/muggleSlotActivity.js";
import { readSlotText } from "../pr-watch/slotFiles.js";
import {
  NO_SPEC_DOCUMENT_VALUE,
  SECTION_HEADING_LINE,
  SLOT_PREFLIGHT_ANSWERS_HEADING,
  SLOT_SPEC_DOCUMENT_LINE,
  SLOT_TICKET_LINE,
  SPEC_DOCUMENT_PATH_IN_VALUE,
} from "./constants.js";
import { parseTicketRef } from "./decisionLinear.js";
import type { DecisionSlotState } from "./types.js";

/** The last value a line pattern captures under `## Pre-flight answers`, or null when there is none. */
function readLastRecordedValue(stateText: string, linePattern: RegExp): string | null {
  const lines = stateText.split(/\r?\n/);
  const headingAt = lines.findIndex((line) => SLOT_PREFLIGHT_ANSWERS_HEADING.test(line));
  if (headingAt < 0) return null;
  const nextHeadingAt = lines.findIndex((line, index) => index > headingAt && SECTION_HEADING_LINE.test(line));
  const answerLines = lines.slice(headingAt + 1, nextHeadingAt < 0 ? undefined : nextHeadingAt);
  // The last line wins: a block copied from another slot keeps that slot's line above the one recorded for this one.
  return (
    answerLines
      .map((line) => linePattern.exec(line)?.[1])
      .filter((value): value is string => value !== undefined)
      .pop() ?? null
  );
}

function readSpecDocumentPath(stateText: string): string | null {
  const recordedValue = readLastRecordedValue(stateText, SLOT_SPEC_DOCUMENT_LINE);
  const pathMatch = recordedValue === null ? null : SPEC_DOCUMENT_PATH_IN_VALUE.exec(recordedValue);
  const specDocumentPath = pathMatch ? (pathMatch[1] ?? pathMatch[2]).trim() : "";
  return specDocumentPath === "" || specDocumentPath.toLowerCase() === NO_SPEC_DOCUMENT_VALUE ? null : specDocumentPath;
}

function readTicketRef(stateText: string): string | null {
  const recordedValue = readLastRecordedValue(stateText, SLOT_TICKET_LINE);
  return recordedValue === null ? null : parseTicketRef(recordedValue);
}

/**
 * The spec document and the ticket a slot's `state.md` records under `## Pre-flight answers` (its last `Spec document:`
 * and `Ticket:` lines), and every working tree it names, read the way the guardrails read them.
 *
 * Output shape: `{ specDocumentPath: "docs/specs/fix-login.md", workingTreePaths: ["/home/me/wt/web", "/home/me/wt/api"],
 * ticketRef: "ENG-123" }`
 */
export function parseDecisionSlotState(stateText: string): DecisionSlotState {
  return {
    specDocumentPath: readSpecDocumentPath(stateText),
    workingTreePaths: slotWorkingTrees(stateText),
    ticketRef: readTicketRef(stateText),
  };
}

/** What a slot's `state.md` records for its decisions; nothing when the file is missing. */
export function readDecisionSlotState(slotPath: string): DecisionSlotState {
  return parseDecisionSlotState(readSlotText(join(slotPath, SLOT_STATE_FILE_NAME)));
}
