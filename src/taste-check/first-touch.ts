/**
 * A file tool's touch, answered: the rows of the artifact's discipline the first time the session makes one, unless
 * they ride in the session already, and the findings a background check left for the agent's next tool result.
 */

import * as fs from "fs";
import * as path from "path";

import type { HostId } from "../../packages/mcps/src/shared/hosts/types.js";
import { readStoredTaste } from "../../packages/mcps/src/shared/taste-profile/taste-profile-store.js";
import { resolveTasteDisciplineLabel } from "../../packages/mcps/src/shared/taste-profile/taste-custom-discipline.js";
import type { TasteDiscipline, TasteDisciplineId } from "../../packages/mcps/src/shared/taste-profile/types.js";
import { envelope } from "../guardrails/emit.js";
import type { HookInput } from "../guardrails/types.js";
import { resolveFileArtifactKind } from "./artifact-discipline.js";
import { isTasteCheckMarkerSet, markTasteCheckExtensionTouched, setTasteCheckMarker } from "./check-ledger-store.js";
import { getTasteCheckSessionPaths } from "./check-paths.js";
import {
  TASTE_CHECK_DELIVERED_DISCIPLINE_PREFIX,
  TASTE_CHECK_FIRST_TOUCH_HEADING,
  TASTE_CHECK_INLINE_DISCIPLINES,
  TASTE_CHECK_TOUCH_HOOK_EVENT,
} from "./constants.js";
import { renderTasteRowLines } from "./taste-row-lines.js";
import type { ITasteCheckDeps, ITasteCheckSessionPaths } from "./types.js";

function takeUndeliveredText(sessionPaths: ITasteCheckSessionPaths): string {
  try {
    const undeliveredText = fs.readFileSync(sessionPaths.undeliveredPath, "utf-8");
    setTasteCheckMarker(sessionPaths.undeliveredPath, false);
    return undeliveredText;
  } catch {
    return "";
  }
}

function renderDisciplineRows(disciplineId: TasteDisciplineId, cwd: string | undefined, deps: Pick<ITasteCheckDeps, "dataDir" | "resolveProjectId">): string {
  const storedTaste = readStoredTaste(deps.dataDir);
  const projectId = cwd ? deps.resolveProjectId(cwd) : undefined;
  const sections = [
    { section: projectId ? storedTaste.tasteProfile.projectSections[projectId] : undefined, sectionContext: projectId ? storedTaste.tasteContext.projectSections[projectId] : undefined },
    { section: storedTaste.tasteProfile.userSection ?? undefined, sectionContext: storedTaste.tasteContext.userSection ?? undefined },
  ];
  const rowLines = sections.flatMap(({ section, sectionContext }) =>
    (section?.preferences ?? [])
      .filter((preference) => preference.discipline === disciplineId)
      .map((preference) => renderTasteRowLines(preference, preference.id ? sectionContext?.[preference.id] : undefined)),
  );
  if (rowLines.length === 0) return "";
  return [TASTE_CHECK_FIRST_TOUCH_HEADING, `${resolveTasteDisciplineLabel(disciplineId, [])}:`, ...rowLines].join("\n");
}

/**
 * The hook output for a file tool's touch: the discipline's rows on its first artifact this session, and any findings
 * waiting to be shown.
 * @param input - The PostToolUse payload.
 * @param deps - The Muggle home directory and the project lookup.
 * @param host - The host that fired the hook.
 * @returns The hook output, `{}` when there is nothing to add.
 */
export function answerTasteArtifactTouch(input: HookInput, deps: Pick<ITasteCheckDeps, "dataDir" | "resolveProjectId">, host: HostId): string {
  const sessionPaths = getTasteCheckSessionPaths(deps.dataDir, input.session_id ?? "unknown");
  const contextBlocks = [takeUndeliveredText(sessionPaths)];
  const toolInput = (input.tool_input ?? {}) as Record<string, unknown>;
  const touchedPath = typeof toolInput.file_path === "string" ? toolInput.file_path : typeof toolInput.notebook_path === "string" ? toolInput.notebook_path : undefined;
  if (touchedPath) {
    const filePath = path.resolve(input.cwd ?? process.cwd(), touchedPath);
    // The extension as the hook saw it, case kept, since the hook tests the marker in-shell.
    markTasteCheckExtensionTouched(sessionPaths, path.extname(filePath).slice(1));
    const disciplineId = resolveFileArtifactKind(filePath, deps.dataDir)?.disciplineId;
    const deliveredMarker = disciplineId ? path.join(sessionPaths.touchedDir, `${TASTE_CHECK_DELIVERED_DISCIPLINE_PREFIX}${disciplineId}`) : undefined;
    if (disciplineId && deliveredMarker && !TASTE_CHECK_INLINE_DISCIPLINES.includes(disciplineId as TasteDiscipline) && !isTasteCheckMarkerSet(deliveredMarker)) {
      setTasteCheckMarker(deliveredMarker, true);
      contextBlocks.push(renderDisciplineRows(disciplineId, input.cwd, deps));
    }
  }
  return envelope(TASTE_CHECK_TOUCH_HOOK_EVENT, contextBlocks.filter((block) => block).join("\n\n"), host);
}
