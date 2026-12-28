import { join } from "path";
import { SLOT_STATE_FILE_NAME } from "../guardrails/constants.js";
import { readSlotText } from "../pr-watch/slotFiles.js";
import {
  NO_SPEC_DOCUMENT_VALUE,
  SECTION_HEADING_LINE,
  SLOT_PREFLIGHT_ANSWERS_HEADING,
  SLOT_SPEC_DOCUMENT_LINE,
  SLOT_WORKING_TREE_LINE,
} from "./constants.js";
import type { DecisionSlotState } from "./types.js";

function stripCodeTicks(text: string): string {
  return text.replace(/^`(.*)`$/, "$1").trim();
}

/**
 * The spec document and working tree a slot's `state.md` records under `## Pre-flight answers`.
 *
 * Output shape: `{ specDocumentPath: "docs/specs/fix-login.md", workingTreePath: "/home/me/wt/fix-login" }`
 */
export function parseDecisionSlotState(stateText: string): DecisionSlotState {
  const lines = stateText.split(/\r?\n/);
  const headingAt = lines.findIndex((line) => SLOT_PREFLIGHT_ANSWERS_HEADING.test(line));
  const nextHeadingAt = lines.findIndex((line, index) => index > headingAt && SECTION_HEADING_LINE.test(line));
  const answerLines = headingAt < 0 ? [] : lines.slice(headingAt + 1, nextHeadingAt < 0 ? undefined : nextHeadingAt);
  const lineValue = (pattern: RegExp): string | null => {
    const recorded = answerLines.map((line) => pattern.exec(line)?.[1]).find((value) => value !== undefined);
    return recorded === undefined ? null : stripCodeTicks(recorded);
  };
  const specDocumentPath = lineValue(SLOT_SPEC_DOCUMENT_LINE);
  return {
    specDocumentPath: specDocumentPath === null || specDocumentPath === NO_SPEC_DOCUMENT_VALUE ? null : specDocumentPath,
    workingTreePath: lineValue(SLOT_WORKING_TREE_LINE),
  };
}

/** What a slot's `state.md` records for its decisions; both null when the file is missing. */
export function readDecisionSlotState(slotPath: string): DecisionSlotState {
  return parseDecisionSlotState(readSlotText(join(slotPath, SLOT_STATE_FILE_NAME)));
}
