import { join } from "path";
import { SLOT_STATE_FILE_NAME } from "../guardrails/constants.js";
import { slotWorkingTrees } from "../guardrails/muggleSlotActivity.js";
import { readSlotText } from "../pr-watch/slotFiles.js";
import { NO_SPEC_DOCUMENT_VALUE, SLOT_SPEC_DOCUMENT_LINE, SPEC_DOCUMENT_PATH_IN_VALUE } from "./constants.js";
import { readPreflightAnswerLines } from "./decisionPreflightAnswers.js";
import { parseSlotProjectId } from "./decisionSlotProject.js";
import type { DecisionSlotState } from "./types.js";

function readSpecDocumentPath(stateText: string): string | null {
  const answerLines = readPreflightAnswerLines(stateText);
  // The last line wins: a block copied from another slot keeps that slot's line above the one recorded for this one.
  const recordedValue = answerLines
    .map((line) => SLOT_SPEC_DOCUMENT_LINE.exec(line)?.[1])
    .filter((value): value is string => value !== undefined)
    .pop();
  const pathMatch = recordedValue === undefined ? null : SPEC_DOCUMENT_PATH_IN_VALUE.exec(recordedValue);
  const specDocumentPath = pathMatch ? (pathMatch[1] ?? pathMatch[2]).trim() : "";
  return specDocumentPath === "" || specDocumentPath.toLowerCase() === NO_SPEC_DOCUMENT_VALUE ? null : specDocumentPath;
}

/**
 * The spec document a slot's `state.md` records under `## Pre-flight answers` (its last `Spec document:` line), every
 * working tree it names, read the way the guardrails read them, and the one Muggle Test project it resolves.
 *
 * Output shape: `{ specDocumentPath: "docs/specs/fix-login.md", workingTreePaths: ["/home/me/wt/web", "/home/me/wt/api"],
 * projectId: "3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f" }`
 */
export function parseDecisionSlotState(stateText: string): DecisionSlotState {
  return {
    specDocumentPath: readSpecDocumentPath(stateText),
    workingTreePaths: slotWorkingTrees(stateText),
    projectId: parseSlotProjectId(stateText),
  };
}

/** What a slot's `state.md` records for its decisions; nothing when the file is missing. */
export function readDecisionSlotState(slotPath: string): DecisionSlotState {
  return parseDecisionSlotState(readSlotText(join(slotPath, SLOT_STATE_FILE_NAME)));
}
