import {
  DECISION_ANSWER_HINT,
  DECISION_DEFAULT_DEADLINE,
  DECISION_DEFAULT_OPTION,
  DECISION_HEADING,
  DECISION_MARKER_PATTERN,
  DECISION_OPTION_LINE,
  DECISION_QUESTION_LINE,
  NO_AUTOMATIC_DEFAULT_TEXT,
} from "./constants.js";
import { signLoopBody } from "./postSignature.js";
import type { DecisionCommentSpec, DecisionMarker } from "./types.js";

// A decision comment is read line by line, so a value spanning lines would break its own option or question line.
function asSingleLine(text: string): string {
  return text.replace(/\s*[\r\n]+\s*/g, " ").trim();
}

/** The hidden first line naming a decision and its slot. */
export function renderDecisionMarker(marker: DecisionMarker): string {
  return `<!-- muggle-decision:v1 id=${marker.decisionId} slot=${marker.slotSlug} -->`;
}

function renderDefaultLine(spec: DecisionCommentSpec): string {
  const defaultIndex = spec.defaultOption === null ? -1 : spec.defaultOption - 1;
  const defaultText = spec.options[defaultIndex];
  if (defaultText === undefined) return `Default: none ${NO_AUTOMATIC_DEFAULT_TEXT}`;
  const deadline =
    spec.defaultAfterEpochSeconds === null
      ? NO_AUTOMATIC_DEFAULT_TEXT
      : `(taken automatically after ${new Date(spec.defaultAfterEpochSeconds * 1000).toISOString()})`;
  return `Default: ${spec.defaultOption} — ${asSingleLine(defaultText)} ${deadline}`;
}

/**
 * The signed body of a decision comment: the marker first, then the question, one checkbox per option, the default,
 * and how to answer.
 */
export function renderDecisionComment(spec: DecisionCommentSpec): string {
  const optionLines = spec.options.map((option, index) => `- [ ] ${index + 1}. ${asSingleLine(option)}`);
  const body = [
    renderDecisionMarker({ decisionId: spec.decisionId, slotSlug: spec.slotSlug }),
    DECISION_HEADING,
    `**${asSingleLine(spec.question)}**`,
    "",
    ...optionLines,
    "",
    renderDefaultLine(spec),
    DECISION_ANSWER_HINT,
  ].join("\n");
  return signLoopBody(body);
}

/** The decision and slot a comment's marker names, or null when its first line is no decision marker. */
export function parseDecisionMarker(body: string): DecisionMarker | null {
  const firstLine = body.split(/\r?\n/, 1)[0]?.trim() ?? "";
  const markerMatch = DECISION_MARKER_PATTERN.exec(firstLine);
  return markerMatch ? { decisionId: markerMatch[1], slotSlug: markerMatch[2] } : null;
}

/**
 * A decision comment read back into what rendered it, or null when the body is not one.
 *
 * Output shape: `{ decisionId: "e2e-repair", slotSlug: "fix-login", question: "Ship?", options: ["Repair", "Waive"],
 * defaultOption: 1, defaultAfterEpochSeconds: 1764700000 }`
 */
export function parseDecisionComment(body: string): DecisionCommentSpec | null {
  const marker = parseDecisionMarker(body);
  if (!marker) return null;
  const lines = body.split(/\r?\n/).map((line) => line.trim());
  const question = lines.map((line) => DECISION_QUESTION_LINE.exec(line)?.[1]).find((text) => text !== undefined);
  const options = lines
    .map((line) => DECISION_OPTION_LINE.exec(line))
    .filter((optionMatch): optionMatch is RegExpExecArray => optionMatch !== null)
    .map((optionMatch) => optionMatch[3]);
  const defaultLine = lines.find((line) => line.startsWith("Default: ")) ?? "";
  const defaultOptionMatch = DECISION_DEFAULT_OPTION.exec(defaultLine);
  const deadlineMatch = DECISION_DEFAULT_DEADLINE.exec(defaultLine);
  const deadlineMs = deadlineMatch ? Date.parse(deadlineMatch[1]) : NaN;
  return {
    decisionId: marker.decisionId,
    slotSlug: marker.slotSlug,
    question: question ?? "",
    options: options,
    defaultOption: defaultOptionMatch ? Number(defaultOptionMatch[1]) : null,
    defaultAfterEpochSeconds: Number.isNaN(deadlineMs) ? null : Math.floor(deadlineMs / 1000),
  };
}

/** The 1-based option ticked in a decision comment, or null unless exactly one box is ticked. */
export function readTickedOption(body: string): number | null {
  const tickedOptions = body
    .split(/\r?\n/)
    .map((line) => DECISION_OPTION_LINE.exec(line.trim()))
    .filter((optionMatch): optionMatch is RegExpExecArray => optionMatch !== null && optionMatch[1] !== " ")
    .map((optionMatch) => Number(optionMatch[2]));
  return tickedOptions.length === 1 ? tickedOptions[0] : null;
}
