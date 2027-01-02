import { CHAT_DECISION_INSTRUCTION, NO_AUTOMATIC_DEFAULT_TEXT, THREAD_COPY_ANSWER_HINT } from "./constants.js";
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

/** One numbered line per option, with no checkbox: `2. Waive the failure`. */
export function renderNumberedOptionLines(options: string[]): string[] {
  return options.map((option, index) => `${index + 1}. ${asSingleLine(option)}`);
}

/** The line naming what the decision blocks: `Blocks: e2e-decision`. */
export function renderBlocksLine(blocks: string): string {
  return `Blocks: ${asSingleLine(blocks)}`;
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
      : `(taken automatically after ${new Date(defaultAfterEpochSeconds * 1000).toISOString()})`;
  return `Default: ${defaultOption} — ${asSingleLine(defaultText)} ${deadline}`;
}

/** How a decision's receipt opens: `Decision <id>: chose `. */
export function renderReceiptOpening(decisionId: string): string {
  return `Decision ${decisionId}: chose `;
}

/** The fallback note, `_Asked here because <reason>._`, as a list of none or one line. */
export function renderFallbackLines(fallbackReason: string | null): string[] {
  return fallbackReason === null ? [] : [`_Asked here because ${asSingleLine(fallbackReason)}._`];
}

/** What every rendering of a decision carries: the question, the options, what it blocks and the default. */
type DecisionBodySpec = Pick<DecisionCommentSpec, "question" | "options" | "defaultOption" | "defaultAfterEpochSeconds" | "blocks">;

/**
 * The lines every rendering of a decision shares: the bold question, one line per option, what it blocks, and the
 * default.
 * @param renderOptions - Renders the option lines; checkboxes unless the channel cannot tick them.
 */
export function renderDecisionBodyLines(
  spec: DecisionBodySpec,
  renderOptions: (options: string[]) => string[] = renderOptionLines,
): string[] {
  return [
    `**${asSingleLine(spec.question)}**`,
    "",
    ...renderOptions(spec.options),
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

/**
 * A decision's copy in a review thread, before its signature: the bold question, the options numbered without
 * checkboxes (nobody can tick another person's reply), and how to answer, linking the decision comment.
 *
 * Output shape: `"**Which did you mean?**\n\n1. Drop it\n2. leave as is\n\nReply `/muggle <n>` here, or answer on the decision: <url>."`
 */
export function renderThreadCopyBody(spec: Pick<DecisionCommentSpec, "question" | "options">, decisionUrl: string): string {
  return [
    `**${asSingleLine(spec.question)}**`,
    "",
    ...renderNumberedOptionLines(spec.options),
    "",
    `${THREAD_COPY_ANSWER_HINT}${decisionUrl}.`,
  ].join("\n");
}
