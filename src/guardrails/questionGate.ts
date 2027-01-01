import { readAllDecisionReadouts, readAllDecisionRecords } from "../pr-decision/decisionStore.js";
import { DecisionChannel, DecisionState } from "../pr-decision/types.js";
import { TOOL_RESULT_CONTENT_PART_TYPE, USER_ENTRY_TYPE } from "../transcript/constants.js";
import type { TranscriptContentPart, TranscriptEntry } from "../transcript/types.js";
import {
  DECISION_CHAT_LINE,
  DECISION_POSTED_LINE,
  DECISION_SPEC_POSTED_LINE,
  DECISION_TICKET_POSTED_LINE,
  MAX_QUESTION_GATE_BLOCKS,
  NEEDS_INPUT_LINE,
  TRAILING_MARKDOWN,
} from "./constants.js";
import {
  QuestionGateAction,
  type GuardrailState,
  type QuestionGateDecision,
  type QuestionGateEvidence,
  type SpecDecisionPost,
  type TicketDecisionPost,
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

function currentTurnLines(transcriptTail: string): string[] {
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
  return lines.slice(turnStartIndex + 1);
}

function currentTurnText(transcriptTail: string): string {
  return currentTurnLines(transcriptTail).join("\n");
}

function toolResultText(part: TranscriptContentPart): string {
  if (typeof part.content === "string") return part.content;
  if (!Array.isArray(part.content)) return "";
  return (part.content as TranscriptContentPart[])
    .map((textPart) => (typeof textPart?.text === "string" ? textPart.text : ""))
    .join("\n");
}

// Only a tool's own output, line by line: the agent's prose, or a skill file it read and quoted, cannot print a
// whole `DECISION-CHAT` line into a tool result the way `muggle decision post` does.
function toolResultLinesThisTurn(transcriptTail: string): string[] {
  return currentTurnLines(transcriptTail).flatMap((line) => {
    try {
      const entry = JSON.parse(line) as TranscriptEntry;
      const content = entry.message?.content;
      if (entry.type !== USER_ENTRY_TYPE || !Array.isArray(content)) return [];
      return (content as TranscriptContentPart[])
        .filter((part) => part?.type === TOOL_RESULT_CONTENT_PART_TYPE)
        .flatMap((part) => toolResultText(part).split(/\r?\n/))
        .map((resultLine) => resultLine.trim());
    } catch {
      return [];
    }
  });
}

/** The comment ids `muggle decision post` printed since the current turn opened, read from a JSONL transcript tail. */
export function decisionCommentIdsPostedThisTurn(transcriptTail: string): number[] {
  return [...currentTurnText(transcriptTail).matchAll(DECISION_POSTED_LINE)].map((postedMatch) => Number(postedMatch[2]));
}

/** The spec-document decisions `muggle decision post` printed, as whole tool-result lines, since the current turn opened. */
export function specDecisionsPostedThisTurn(transcriptTail: string): SpecDecisionPost[] {
  return toolResultLinesThisTurn(transcriptTail).flatMap((resultLine) => {
    const postedMatch = DECISION_SPEC_POSTED_LINE.exec(resultLine);
    return postedMatch ? [{ decisionId: postedMatch[1], documentPath: postedMatch[2] }] : [];
  });
}

/** The Linear issue decisions `muggle decision post` printed, as whole tool-result lines, since the current turn opened. */
export function ticketDecisionsPostedThisTurn(transcriptTail: string): TicketDecisionPost[] {
  return toolResultLinesThisTurn(transcriptTail).flatMap((resultLine) => {
    const postedMatch = DECISION_TICKET_POSTED_LINE.exec(resultLine);
    return postedMatch ? [{ decisionId: postedMatch[1], issueIdentifier: postedMatch[2] }] : [];
  });
}

/**
 * Whether `muggle decision post` printed `DECISION-CHAT`, as a whole tool-result line, since the current turn opened.
 * The line alone is not leave to ask: the gate also checks the owner's channel is chat and that chat is reachable.
 */
export function isChatDecisionThisTurn(transcriptTail: string): boolean {
  return toolResultLinesThisTurn(transcriptTail).some((resultLine) => DECISION_CHAT_LINE.test(resultLine));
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

/** Whether any of the slots records an open spec-document decision matching one of `posts` by id and document. */
export function hasOpenSpecDecisionAmong(slotPaths: string[], posts: SpecDecisionPost[]): boolean {
  if (posts.length === 0) return false;
  return slotPaths.some((slotPath) =>
    readAllDecisionReadouts(slotPath).some(
      ({ decisionId, record }) =>
        record.state === DecisionState.Open &&
        record.channel === DecisionChannel.SpecDocument &&
        posts.some((post) => post.decisionId === decisionId && post.documentPath === record.documentPath),
    ),
  );
}

/** Whether any of the slots records an open Linear issue decision matching one of `posts` by id and issue. */
export function hasOpenTicketDecisionAmong(slotPaths: string[], posts: TicketDecisionPost[]): boolean {
  if (posts.length === 0) return false;
  return slotPaths.some((slotPath) =>
    readAllDecisionReadouts(slotPath).some(
      ({ decisionId, record }) =>
        record.state === DecisionState.Open &&
        record.channel === DecisionChannel.Ticket &&
        posts.some((post) => post.decisionId === decisionId && post.issueIdentifier === record.ticketIdentifier),
    ),
  );
}

/**
 * Whether a decision `muggle decision post` printed this turn carries the turn's question: an open PR-comment,
 * spec-document or Linear issue decision a slot records, or a `DECISION-CHAT` line while the owner's channel is chat
 * and reachable.
 * @param isChatChannelOpen - Whether `decisionChannel` resolves to `chat` and someone can answer in chat now.
 */
export function isDecisionCarriedThisTurn(slotPaths: string[], transcriptTail: string, isChatChannelOpen: boolean): boolean {
  return (
    (isChatChannelOpen && isChatDecisionThisTurn(transcriptTail)) ||
    hasOpenDecisionAmong(slotPaths, decisionCommentIdsPostedThisTurn(transcriptTail)) ||
    hasOpenSpecDecisionAmong(slotPaths, specDecisionsPostedThisTurn(transcriptTail)) ||
    hasOpenTicketDecisionAmong(slotPaths, ticketDecisionsPostedThisTurn(transcriptTail))
  );
}

/**
 * Decide what the Stop hook does about a turn that ends on a question while questions are barred: a muggle-do slot
 * is active, or the session is doing Muggle work and the user set `chatQuestions=never`.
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
  const isQuestionBarred = evidence.isSlotActive || evidence.isChatQuestionBarred;
  if (!isQuestionBarred || !evidence.isQuestionEnding || evidence.isDecisionPostedThisTurn) {
    return { action: QuestionGateAction.None, blockCount: 0 };
  }
  if (blockCount >= maxBlocks) return { action: QuestionGateAction.Release, blockCount: blockCount };
  return { action: QuestionGateAction.Block, blockCount: blockCount + 1 };
}
