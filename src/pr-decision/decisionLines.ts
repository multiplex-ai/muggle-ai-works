import { CHAT_DECISION_INSTRUCTION, NO_AUTOMATIC_DEFAULT_TEXT } from "./constants.js";
import type { DecisionCommentSpec } from "./types.js";

/**
 * A value on one line. A decision is read back line by line, so a value spanning lines would break its own option or
 * question line.
 */
export function asSingleLine(text: string): string {
  return text.replace(/\s*[\r\n]+\s*/g, " ").trim();
}

/** One unticked checkbox line per option, numbered from 1: `- [ ] 2. Waive the failure`. */
export function renderOptionLines(options: string[]): string[] {
  return options.map((option, index) => `- [ ] ${index + 1}. ${asSingleLine(option)}`);
}

/** The line naming what the decision blocks: `Blocks: e2e-decision`. */
export function renderBlocksLine(blocks: string): string {
  return `Blocks: ${asSingleLine(blocks)}`;
}

/** When a decision's default is taken, as its default line and its Slack message say it: `2026-12-02T18:00:00.000Z`. */
export function formatDefaultDeadline(defaultAfterEpochSeconds: number): string {
  return new Date(defaultAfterEpochSeconds * 1000).toISOString();
}

/** The default line: the option taken when nobody answers, and when, or that the decision waits. */
export function renderDefaultLine(
  options: string[],
  defaultOption: number | null,
  defaultAfterEpochSeconds: number | null,
): string {
  const defaultText = defaultOption === null ? undefined : options[defaultOption - 1];
  if (defaultText === undefined) return `Default: none ${NO_AUTOMATIC_DEFAULT_TEXT}`;
  const deadline =
    defaultAfterEpochSeconds === null
      ? NO_AUTOMATIC_DEFAULT_TEXT
      : `(taken automatically after ${formatDefaultDeadline(defaultAfterEpochSeconds)})`;
  return `Default: ${defaultOption} — ${asSingleLine(defaultText)} ${deadline}`;
}

/** The fallback note, `_Asked here because <reason>._`, as a list of none or one line. */
export function renderFallbackLines(fallbackReason: string | null): string[] {
  return fallbackReason === null ? [] : [`_Asked here because ${asSingleLine(fallbackReason)}._`];
}

/** What every rendering of a decision carries: the question, the options, what it blocks and the default. */
type DecisionBodySpec = Pick<DecisionCommentSpec, "question" | "options" | "defaultOption" | "defaultAfterEpochSeconds" | "blocks">;

/**
 * The lines the PR comment, the spec block and the chat question share: the bold question, one checkbox per option,
 * what it blocks, and the default.
 */
export function renderDecisionBodyLines(spec: DecisionBodySpec): string[] {
  return [
    `**${asSingleLine(spec.question)}**`,
    "",
    ...renderOptionLines(spec.options),
    "",
    renderBlocksLine(spec.blocks),
    renderDefaultLine(spec.options, spec.defaultOption, spec.defaultAfterEpochSeconds),
  ];
}

/**
 * The lines printed under `DECISION-CHAT`: the instruction to ask the owner, then the decision as the PR comment and
 * the spec block carry it. Nothing takes a default in chat, so the default line never names a deadline.
 *
 * Output shape: `["Ask the owner now ...", "**Proceed how?**", "", "- [ ] 1. Repair", "", "Blocks: e2e-decision", "Default: 1 — Repair (no automatic default — this waits for you)"]`
 */
export function renderChatDecisionLines(spec: Omit<DecisionBodySpec, "defaultAfterEpochSeconds">): string[] {
  return [CHAT_DECISION_INSTRUCTION, ...renderDecisionBodyLines({ ...spec, defaultAfterEpochSeconds: null })];
}
