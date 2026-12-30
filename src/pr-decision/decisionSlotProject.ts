import {
  OPEN_PROJECT_RESOLUTION,
  RESOLVED_PROJECT_ID_IN_LINE,
  SLOT_PROJECT_RESOLUTION_LINE,
  SLOT_PROJECTS_FIELD_LINE,
} from "./constants.js";
import { readPreflightAnswerLines } from "./decisionPreflightAnswers.js";

function readResolutionLines(answerLines: string[]): string[] {
  // The last field wins, as for `Spec document:`: a block copied from another slot keeps its field above this slot's.
  const fieldAt = answerLines.map((line) => SLOT_PROJECTS_FIELD_LINE.test(line)).lastIndexOf(true);
  if (fieldAt < 0) return [];
  const followingLines = answerLines.slice(fieldAt + 1);
  const endAt = followingLines.findIndex((line) => !SLOT_PROJECT_RESOLUTION_LINE.test(line));
  return followingLines.slice(0, endAt < 0 ? undefined : endAt);
}

/**
 * The Muggle Test project a slot's `state.md` resolves for its change: the one project its `Muggle Test projects:`
 * lines under `## Pre-flight answers` name, `open:` lines aside. Null when they name none, or several different ones.
 *
 * Output shape: `"3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f"`
 */
export function parseSlotProjectId(stateText: string): string | null {
  const resolvedProjectIds = new Set(
    readResolutionLines(readPreflightAnswerLines(stateText))
      .filter((line) => !OPEN_PROJECT_RESOLUTION.test(line))
      .map((line) => RESOLVED_PROJECT_ID_IN_LINE.exec(line)?.[1])
      .filter((projectId): projectId is string => projectId !== undefined),
  );
  return resolvedProjectIds.size === 1 ? [...resolvedProjectIds][0] : null;
}
