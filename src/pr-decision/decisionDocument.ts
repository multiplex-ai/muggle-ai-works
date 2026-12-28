import {
  CODE_FENCE_LINE,
  DOCUMENT_ANSWER_HINT_PREFIX,
  DOCUMENT_DECIDED_PREFIX,
  DOCUMENT_DECISIONS_HEADING,
  OTHER_CHOICE_LABEL,
  SECTION_HEADING_LINE,
} from "./constants.js";
import { readTickedOption, renderDecisionMarker } from "./decisionComment.js";
import { asSingleLine, renderBlocksLine, renderDefaultLine, renderFallbackLines, renderOptionLines } from "./decisionLines.js";
import type { DecisionRecord } from "./types.js";

interface TextSpan {
  start: number;
  end: number;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// A block is written in the file's own line ending, so replacing it never mixes endings in a CRLF file.
function lineEndingOf(fileText: string): string {
  return fileText.includes("\r\n") ? "\r\n" : "\n";
}

function renderEndMarker(decisionId: string): string {
  return `<!-- /muggle-decision id=${decisionId} -->`;
}

// The span runs from the start of the marker line to the end of the end-marker line, its line ending excluded.
function findDecisionBlock(fileText: string, decisionId: string): TextSpan | null {
  const escapedId = escapeRegExp(decisionId);
  const startMatch = new RegExp(`^[ \\t]*<!-- muggle-decision:v1 id=${escapedId} slot=\\S+ -->[ \\t]*(?=\\r?$)`, "m").exec(fileText);
  if (!startMatch) return null;
  const afterStart = startMatch.index + startMatch[0].length;
  const endMatch = new RegExp(`^[ \\t]*${escapeRegExp(renderEndMarker(decisionId))}[ \\t]*(?=\\r?$)`, "m").exec(
    fileText.slice(afterStart),
  );
  if (!endMatch) return null;
  return { start: startMatch.index, end: afterStart + endMatch.index + endMatch[0].length };
}

// Where a new block goes in an existing `## Open decisions` section: after its last non-blank line, fenced code
// skipped. Null when the file has no such heading outside a fence.
function openDecisionsSectionEnd(fileText: string): number | null {
  let lineStart = 0;
  let isInFence = false;
  let sectionEnd: number | null = null;
  for (const rawLine of fileText.split("\n")) {
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    const lineEnd = lineStart + line.length;
    lineStart += rawLine.length + 1;
    const isFenceLine = CODE_FENCE_LINE.test(line);
    const isOutsideFence = !isInFence && !isFenceLine;
    if (isFenceLine) isInFence = !isInFence;
    if (sectionEnd === null) {
      if (isOutsideFence && line.trim().toLowerCase() === DOCUMENT_DECISIONS_HEADING.toLowerCase()) sectionEnd = lineEnd;
      continue;
    }
    if (isOutsideFence && SECTION_HEADING_LINE.test(line)) break;
    if (line.trim() !== "") sectionEnd = lineEnd;
  }
  return sectionEnd;
}

/**
 * A decision as the spec document carries it: the PR comment's marker, question, option and default lines, what it
 * blocks, the fallback note when it applied, how to answer, and an end marker naming the id.
 * @param branch - The pull request's head branch, where a ticked box must be committed.
 */
export function renderDocumentDecisionBlock(record: DecisionRecord, decisionId: string, slotSlug: string, branch: string): string {
  return [
    renderDecisionMarker({ decisionId: decisionId, slotSlug: slotSlug }),
    `**${asSingleLine(record.question)}**`,
    "",
    ...renderOptionLines(record.options),
    "",
    renderBlocksLine(record.blocks),
    renderDefaultLine(record.options, record.defaultOption, record.defaultAfterEpochSeconds),
    ...renderFallbackLines(record.fallbackReason),
    `${DOCUMENT_ANSWER_HINT_PREFIX} and committing it to \`${branch}\`, or reply \`/muggle ${decisionId} <n>\` on the pull request.`,
    renderEndMarker(decisionId),
  ].join("\n");
}

/**
 * The file with `block` in place of the decision's block, or appended under `## Open decisions` (the heading added at
 * the end when absent). Every byte outside the block's own span is kept.
 */
export function upsertDocumentDecision(fileText: string, decisionId: string, block: string): string {
  const lineEnding = lineEndingOf(fileText);
  const blockText = block.replace(/\r?\n/g, lineEnding);
  const existingBlock = findDecisionBlock(fileText, decisionId);
  if (existingBlock) return `${fileText.slice(0, existingBlock.start)}${blockText}${fileText.slice(existingBlock.end)}`;
  const sectionEnd = openDecisionsSectionEnd(fileText);
  if (sectionEnd !== null) {
    return `${fileText.slice(0, sectionEnd)}${lineEnding}${lineEnding}${blockText}${fileText.slice(sectionEnd)}`;
  }
  const appendedSection = `${DOCUMENT_DECISIONS_HEADING}${lineEnding}${lineEnding}${blockText}${lineEnding}`;
  if (fileText === "") return appendedSection;
  const closingLineEnding = fileText.endsWith("\n") ? "" : lineEnding;
  return `${fileText}${closingLineEnding}${lineEnding}${appendedSection}`;
}

/** The 1-based option ticked in the decision's block, or null unless the block exists with exactly one box ticked. */
export function readDocumentDecisionChoice(fileText: string, decisionId: string): number | null {
  const block = findDecisionBlock(fileText, decisionId);
  return block ? readTickedOption(fileText.slice(block.start, block.end)) : null;
}

/**
 * The file with the decision's answer line replaced by `Decided: <n|other> — <text>.`; its boxes are left as the owner
 * ticked them. A file without the block is returned unchanged.
 * @param choice - The 1-based option chosen, or null for a free-text `other` answer.
 */
export function markDocumentDecisionAnswered(fileText: string, decisionId: string, choice: number | null, choiceText: string): string {
  const block = findDecisionBlock(fileText, decisionId);
  if (!block) return fileText;
  const answerLine = new RegExp(`^([ \\t]*)(?:${escapeRegExp(DOCUMENT_ANSWER_HINT_PREFIX)}|${escapeRegExp(DOCUMENT_DECIDED_PREFIX)})[^\\r\\n]*`, "m");
  const choiceLabel = choice === null ? OTHER_CHOICE_LABEL : String(choice);
  const decidedLine = `${DOCUMENT_DECIDED_PREFIX}${choiceLabel} — ${asSingleLine(choiceText)}.`;
  const markedBlock = fileText
    .slice(block.start, block.end)
    .replace(answerLine, (_matched, indentation: string) => `${indentation}${decidedLine}`);
  return `${fileText.slice(0, block.start)}${markedBlock}${fileText.slice(block.end)}`;
}

/**
 * The file without the decision's block and the blank line `upsertDocumentDecision` set before it; every other byte
 * is kept, an emptied `## Open decisions` heading included. A file without the block is returned unchanged.
 */
export function removeDocumentDecision(fileText: string, decisionId: string): string {
  const block = findDecisionBlock(fileText, decisionId);
  if (!block) return fileText;
  const lineEnding = lineEndingOf(fileText);
  const blankLineBefore = `${lineEnding}${lineEnding}`;
  const isAfterBlankLine = fileText.slice(0, block.start).endsWith(blankLineBefore);
  const removedFrom = isAfterBlankLine ? block.start - blankLineBefore.length : block.start;
  const isLineEndingAfter = fileText.slice(block.end).startsWith(lineEnding);
  const removedTo = !isAfterBlankLine && isLineEndingAfter ? block.end + lineEnding.length : block.end;
  return `${fileText.slice(0, removedFrom)}${fileText.slice(removedTo)}`;
}
