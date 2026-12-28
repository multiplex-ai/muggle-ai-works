import { readAllDecisionReadouts, readAllDecisionRecords } from "../pr-decision/decisionStore.js";
import { DecisionChannel, DecisionState } from "../pr-decision/types.js";
import { TOOL_RESULT_CONTENT_PART_TYPE, USER_ENTRY_TYPE } from "../transcript/constants.js";
import type { TranscriptContentPart, TranscriptEntry } from "../transcript/types.js";
import {
  DECISION_CHAT_LINE,
  DECISION_POSTED_LINE,
  DECISION_SPEC_POSTED_LINE,
  MAX_QUESTION_GATE_BLOCKS,
  NEEDS_INPUT_LINE,
  TRAILING_MARKDOWN,
} from "./constants.js";
import {
  QuestionGateAction,
  type GuardrailState,
  type QuestionGateDecision,
  type QuestionGateEvidence,
} from "./types.js";

/** Whether a closing message hands the turn to the user: its last non-empty line ends on `?` or opens with `needs input:`. */
export function closingMessageEndsOnQuestion(closingMessage: string): boolean {
  const lastLine = closingMessage
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .pop();
  if (lastLine === undefined) return false;
  return lastLine.replace(TRAILING_MARKDOWN, "").endsWith("?") || NEEDS_INPUT_LINE.test(lastLine);
}

// A turn opens on a user entry that is not a tool result: a typed prompt, a queued one, or a background notification.
function isTurnOpening(entry: TranscriptEntry): boolean {
  if (entry.type !== USER_ENTRY_TYPE || entry.toolUseResult !== undefined) return false;
  const content = entry.message?.content;
  if (!Array.isArray(content)) return true;
  return !(content as TranscriptContentPart[]).some((part) => part?.type === TOOL_RESULT_CONTENT_PART_TYPE);
}

function currentTurnText(transcriptTail: string): string {
  const lines = transcriptTail.split("\n");
  let turnStartIndex = 0;
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index]?.trim();
    if (!line) continue;
    try {
      if (isTurnOpening(JSON.parse(line) as TranscriptEntry)) {
        turnStartIndex = index;
        break;
      }
    } catch {
      continue;
    }
  }
  return lines.slice(turnStartIndex + 1).join("\n");
}

/** The comment ids `muggle decision post` printed since the current turn opened, read from a JSONL transcript tail. */
export function decisionCommentIdsPostedThisTurn(transcriptTail: string): number[] {
  return [...currentTurnText(transcriptTail).matchAll(DECISION_POSTED_LINE)].map((postedMatch) => Number(postedMatch[2]));
}

/** The decision ids `muggle decision post` printed as written into the spec document since the current turn opened. */
export function specDecisionIdsPostedThisTurn(transcriptTail: string): string[] {
  return [...currentTurnText(transcriptTail).matchAll(DECISION_SPEC_POSTED_LINE)].map((postedMatch) => postedMatch[1]);
}

/** Whether `muggle decision post` printed `DECISION-CHAT` since the current turn opened: the owner chose to be asked in chat. */
export function isChatDecisionThisTurn(transcriptTail: string): boolean {
  return DECISION_CHAT_LINE.test(currentTurnText(transcriptTail));
}

/** Whether any of the slots records an open decision whose comment is one of `commentIds`. */
export function hasOpenDecisionAmong(slotPaths: string[], commentIds: number[]): boolean {
  if (commentIds.length === 0) return false;
  return slotPaths.some((slotPath) =>
    readAllDecisionRecords(slotPath).some(
      (record) => record.state === DecisionState.Open && commentIds.includes(record.commentId),
    ),
  );
}

/** Whether any of the slots records an open spec-document decision under one of `decisionIds`. */
export function hasOpenSpecDecisionAmong(slotPaths: string[], decisionIds: string[]): boolean {
  if (decisionIds.length === 0) return false;
  return slotPaths.some((slotPath) =>
    readAllDecisionReadouts(slotPath).some(
      ({ decisionId, record }) =>
        record.state === DecisionState.Open && record.channel === DecisionChannel.SpecDocument && decisionIds.includes(decisionId),
    ),
  );
}

/**
 * Whether a decision `muggle decision post` printed this turn carries the turn's question: an open PR-comment or
 * spec-document decision a slot records, or a `DECISION-CHAT` line, which sends the question to chat.
 */
export function isDecisionCarriedThisTurn(slotPaths: string[], transcriptTail: string): boolean {
  return (
    isChatDecisionThisTurn(transcriptTail) ||
    hasOpenDecisionAmong(slotPaths, decisionCommentIdsPostedThisTurn(transcriptTail)) ||
    hasOpenSpecDecisionAmong(slotPaths, specDecisionIdsPostedThisTurn(transcriptTail))
  );
}

/**
 * Decide what the Stop hook does about a turn that ends on a question while questions are barred: a muggle-do slot
 * is active, or the user set `chatQuestions=never`.
 *
 * - `None`    — questions not barred, no closing question, or a decision posted this turn carries it; resets the count.
 * - `Block`   — refuse the turn end so the question moves to the PR or becomes a report; increments blockCount.
 * - `Release` — blocked `maxBlocks` times in a row already; let the turn end so the gate cannot trap the session.
 */
export function questionGateDecision(
  state: GuardrailState,
  evidence: QuestionGateEvidence,
  maxBlocks: number = MAX_QUESTION_GATE_BLOCKS,
): QuestionGateDecision {
  const blockCount = state.questionGateBlockCount ?? 0;
  const isQuestionBarred = evidence.isSlotActive || evidence.isChatQuestionsNever;
  if (!isQuestionBarred || !evidence.isQuestionEnding || evidence.isDecisionPostedThisTurn) {
    return { action: QuestionGateAction.None, blockCount: 0 };
  }
  if (blockCount >= maxBlocks) return { action: QuestionGateAction.Release, blockCount: blockCount };
  return { action: QuestionGateAction.Block, blockCount: blockCount + 1 };
}
