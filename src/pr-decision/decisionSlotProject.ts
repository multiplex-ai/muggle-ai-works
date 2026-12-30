import {
  OPEN_PROJECT_RESOLUTION,
  RESOLVED_PROJECT_ID_IN_LINE,
  SLOT_PROJECT_RESOLUTION_LINE,
  SLOT_PROJECTS_FIELD_LINE,
} from "./constants.js";
import { readPreflightAnswerLines } from "./decisionPreflightAnswers.js";

function readResolutionLines(answerLines: string[]): string[] {
  // Every field counts: a multi-repo slot writes one per repo and names no repo on its lines, so a decision may use a
  // project only when it is the one project their resolved lines name; an `open:` line names none and is passed over.
  const resolutionLines: string[] = [];
  let isInField = false;
  for (const line of answerLines) {
    if (SLOT_PROJECTS_FIELD_LINE.test(line)) {
      isInField = true;
      continue;
    }
    isInField = isInField && SLOT_PROJECT_RESOLUTION_LINE.test(line);
    if (isInField) resolutionLines.push(line);
  }
  return resolutionLines;
}

/**
 * The Muggle Test project a slot's `state.md` resolves for its change: the one project every `Muggle Test projects:`
 * field under `## Pre-flight answers` names, `open:` lines aside. Null when they name none, or several different ones.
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
