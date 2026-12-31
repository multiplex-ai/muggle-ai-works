/**
 * The artifact taste rule a session starts with: the rule, each discipline holding rows with what it covers, and the
 * Email, Writing and General rows inline within the session bound.
 */

import * as fs from "fs";

import { HostId } from "../../packages/mcps/src/shared/hosts/types.js";
import { listTasteDisciplineHeadings, isTasteCustomDisciplineId } from "../../packages/mcps/src/shared/taste-profile/taste-custom-discipline.js";
import { readTasteCustomDisciplineFile } from "../../packages/mcps/src/shared/taste-profile/taste-custom-discipline-store.js";
import { readStoredTaste } from "../../packages/mcps/src/shared/taste-profile/taste-profile-store.js";
import { TasteDiscipline, type TasteDisciplineId } from "../../packages/mcps/src/shared/taste-profile/types.js";
import { readTasteCheckLedger, writeTasteCheckLedger } from "./check-ledger-store.js";
import { getTasteCheckSessionPaths } from "./check-paths.js";
import {
  TASTE_ARTIFACT_SESSION_RULE,
  TASTE_CHECK_CONTEXT_RESET_SOURCES,
  TASTE_CHECK_DISCIPLINE_COVERS,
  TASTE_CHECK_INLINE_DISCIPLINES,
  TASTE_SESSION_CUSTOM_MARK,
  TASTE_SESSION_DISCIPLINES_HEADING,
  TASTE_SESSION_FIRST_TOUCH_MARK,
  TASTE_SESSION_INLINE_HEADING,
  TASTE_SESSION_INLINE_MARK,
  TASTE_SESSION_INLINE_POINTER,
  TASTE_SESSION_INLINE_ROWS_MAX_CHARACTERS,
  TASTE_SESSION_NO_TASTE_LINE,
} from "./constants.js";
import { renderTasteRowLines } from "./taste-row-lines.js";
import type { ITasteSessionRuleRequest } from "./types.js";

// After a compaction or a clear, the rows delivered on first touch are no longer in the agent's context.
function resetDeliveredRows(request: ITasteSessionRuleRequest): void {
  if (!request.sessionId || !request.source || !TASTE_CHECK_CONTEXT_RESET_SOURCES.includes(request.source)) return;
  fs.rmSync(getTasteCheckSessionPaths(request.dataDir, request.sessionId).touchedDir, { recursive: true, force: true });
}

// Codex's change set runs from the end of the last turn, so a session's first turn needs its start recorded.
function recordCodexSessionStart(request: ITasteSessionRuleRequest, nowIso: string): void {
  if (request.host !== HostId.Codex || !request.sessionId) return;
  const sessionPaths = getTasteCheckSessionPaths(request.dataDir, request.sessionId);
  if (fs.existsSync(sessionPaths.ledgerPath)) return;
  writeTasteCheckLedger(sessionPaths, {
    ...readTasteCheckLedger(sessionPaths, request.sessionId, nowIso),
    ...(request.cwd === undefined ? {} : { cwd: request.cwd }),
    lastTurnEndAt: nowIso,
  });
}

/**
 * The session's artifact taste notes, and the per-session state a start resets.
 * @param request - The session start.
 * @returns The notes, opening with a blank line; empty when the profile cannot be read at all.
 */
export function renderArtifactTasteNotes(request: ITasteSessionRuleRequest): string {
  try {
    resetDeliveredRows(request);
    recordCodexSessionStart(request, new Date().toISOString());
  } catch {
    // The rule still travels when the session's check files cannot be written.
  }
  const storedTaste = readStoredTaste(request.dataDir);
  const customDisciplines = readTasteCustomDisciplineFile(request.dataDir).customDisciplines;
  const projectId = request.cwd ? request.resolveProjectId(request.cwd) : undefined;
  const userPreferences = storedTaste.tasteProfile.userSection?.preferences ?? [];
  const projectPreferences = projectId ? (storedTaste.tasteProfile.projectSections[projectId]?.preferences ?? []) : [];
  const heldDisciplineIds = new Set<TasteDisciplineId>([...userPreferences, ...projectPreferences].map((preference) => preference.discipline));
  const blocks = [TASTE_ARTIFACT_SESSION_RULE];
  if (heldDisciplineIds.size === 0) {
    blocks.push(TASTE_SESSION_NO_TASTE_LINE);
    return `\n\n${blocks.join("\n")}`;
  }
  const disciplineLines = listTasteDisciplineHeadings(customDisciplines, heldDisciplineIds)
    .filter(([disciplineId]) => heldDisciplineIds.has(disciplineId))
    .map(([disciplineId, label]) => {
      if (isTasteCustomDisciplineId(disciplineId)) {
        const coversLine = customDisciplines.find((customDiscipline) => customDiscipline.id === disciplineId)?.coversLine ?? "";
        return `- ${label} [${disciplineId}]: ${coversLine} (${TASTE_SESSION_CUSTOM_MARK})`;
      }
      const covers = TASTE_CHECK_DISCIPLINE_COVERS[disciplineId as TasteDiscipline] ?? "";
      const mark = TASTE_CHECK_INLINE_DISCIPLINES.includes(disciplineId as TasteDiscipline) ? TASTE_SESSION_INLINE_MARK : TASTE_SESSION_FIRST_TOUCH_MARK;
      return `- ${label}: ${covers} (${mark})`;
    });
  blocks.push([TASTE_SESSION_DISCIPLINES_HEADING, ...disciplineLines].join("\n"));
  const userContext = storedTaste.tasteContext.userSection ?? {};
  const inlineLines = userPreferences
    .filter((preference) => TASTE_CHECK_INLINE_DISCIPLINES.includes(preference.discipline as TasteDiscipline))
    .sort((first, second) => TASTE_CHECK_INLINE_DISCIPLINES.indexOf(first.discipline as TasteDiscipline) - TASTE_CHECK_INLINE_DISCIPLINES.indexOf(second.discipline as TasteDiscipline))
    .map((preference) => renderTasteRowLines(preference, preference.id ? userContext[preference.id] : undefined));
  const inlineText = inlineLines.join("\n");
  if (inlineLines.length > 0) {
    blocks.push(inlineText.length <= TASTE_SESSION_INLINE_ROWS_MAX_CHARACTERS ? `${TASTE_SESSION_INLINE_HEADING}\n${inlineText}` : TASTE_SESSION_INLINE_POINTER);
  }
  return `\n\n${blocks.join("\n")}`;
}
