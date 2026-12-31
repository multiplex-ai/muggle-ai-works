/**
 * What the check tells the agent, and what the agent tells it back: the violations that stand with how to fix or keep
 * each, the advisory findings on a run's screens, what went unchecked, and the `Kept` lines of the agent's report.
 */

import * as path from "path";

import { resolveTasteDisciplineLabel } from "../../packages/mcps/src/shared/taste-profile/taste-custom-discipline.js";
import { isPathInside } from "./artifact-discipline.js";
import {
  TASTE_CHECK_ADVISORY_LINE,
  TASTE_CHECK_FIX_OR_KEEP_INSTRUCTION,
  TASTE_CHECK_LAST_HOLD_LINE,
  TASTE_CHECK_MAX_BLOCKS,
  TASTE_CHECK_TEXT_HEADING,
  TASTE_CHECK_UNCHECKED_LINE,
  TASTE_KEPT_REASON_WORDS,
  TASTE_KEPT_VIOLATION_PATTERN,
} from "./constants.js";
import type { ITasteCheckFinding, ITasteCheckTextParts, ITasteKeptViolation } from "./types.js";

/**
 * The violations an agent's text keeps, each once: `Kept tf_… (reason): why` lines naming an open finding.
 * @param agentText - The agent's closing message or report.
 * @param openFindingIds - The findings that may be kept.
 * @returns The kept violations.
 */
export function parseKeptViolations(agentText: string, openFindingIds: ReadonlySet<string>): ITasteKeptViolation[] {
  const keptById = new Map<string, ITasteKeptViolation>();
  for (const match of agentText.matchAll(new RegExp(TASTE_KEPT_VIOLATION_PATTERN.source, TASTE_KEPT_VIOLATION_PATTERN.flags))) {
    const [, findingId, reasonWord, note] = match;
    const reason = TASTE_KEPT_REASON_WORDS[reasonWord];
    if (openFindingIds.has(findingId) && reason !== undefined && note.trim()) {
      keptById.set(findingId, { findingId: findingId, reason: reason, note: note.trim() });
    }
  }
  return [...keptById.values()];
}

function displayRef(artifactRef: string, cwd: string | undefined): string {
  if (cwd && path.isAbsolute(artifactRef) && isPathInside(artifactRef, cwd)) return path.relative(cwd, artifactRef) || artifactRef;
  return artifactRef;
}

function findingLine(finding: ITasteCheckFinding, parts: ITasteCheckTextParts): string {
  const disciplineLabel = resolveTasteDisciplineLabel(finding.disciplineId, parts.customDisciplines);
  const showsPart = finding.shows ? ` — shows: ${finding.shows}` : "";
  return `- ${finding.findingId} · ${displayRef(finding.artifactRef, parts.cwd)} · ${disciplineLabel} [${finding.preferenceId}]: ${finding.statement}${showsPart}`;
}

/**
 * The check's text to the agent; empty when there is nothing to say.
 * @param parts - What the check found.
 * @returns The text.
 */
export function renderTasteCheckText(parts: ITasteCheckTextParts): string {
  const blocks: string[] = [];
  const tally = [
    parts.fixedCount > 0 ? `${parts.fixedCount} fixed since the last check` : "",
    parts.keptCount > 0 ? `${parts.keptCount} kept` : "",
  ].filter((tallyPart) => tallyPart);
  if (parts.standingViolations.length > 0) {
    const holdPart = parts.blockCount > 0 ? ` (hold ${parts.blockCount} of ${TASTE_CHECK_MAX_BLOCKS})` : "";
    blocks.push(
      [
        `${TASTE_CHECK_TEXT_HEADING}: ${parts.standingViolations.length} taste violation${parts.standingViolations.length === 1 ? "" : "s"} stand${parts.standingViolations.length === 1 ? "s" : ""} in what you made${holdPart}${tally.length > 0 ? `; ${tally.join(", ")}` : ""}.`,
        ...parts.standingViolations.map((finding) => findingLine(finding, parts)),
        TASTE_CHECK_FIX_OR_KEEP_INSTRUCTION,
        ...(parts.blockCount >= TASTE_CHECK_MAX_BLOCKS ? [TASTE_CHECK_LAST_HOLD_LINE] : []),
      ].join("\n"),
    );
  } else if (parts.isSummaryWanted) {
    blocks.push(
      `${TASTE_CHECK_TEXT_HEADING}: ${parts.judgedArtifactCount} artifact${parts.judgedArtifactCount === 1 ? "" : "s"} judged; no violation stands${tally.length > 0 ? `; ${tally.join(", ")}` : ""}.`,
    );
  }
  if (parts.advisoryFindings.length > 0) {
    blocks.push([`${TASTE_CHECK_TEXT_HEADING}, run screens: ${TASTE_CHECK_ADVISORY_LINE}`, ...parts.advisoryFindings.map((finding) => findingLine(finding, parts))].join("\n"));
  }
  if (parts.uncheckedNotes.length > 0) {
    blocks.push([`${TASTE_CHECK_TEXT_HEADING}. ${TASTE_CHECK_UNCHECKED_LINE}`, ...parts.uncheckedNotes.map((note) => `- ${note}`)].join("\n"));
  }
  return blocks.join("\n\n");
}
