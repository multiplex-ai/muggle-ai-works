/**
 * Picks out of transcript lines what the user typed or picked; everything else is left behind.
 */

import {
  CONTEXT_MAX_CHARACTERS,
  HARNESS_BLOCK_PATTERN,
  INTERRUPTED_TURN_PREFIX,
  PICK_PAIR_PATTERN,
  PICK_RESULT_PREFIXES,
  PROGRAMMATIC_ENTRYPOINT_PREFIX,
  SLASH_COMMAND_PATTERN,
  TURN_MAX_CHARACTERS,
} from "./constants.js";
import { screenChatText } from "./screening.js";
import type { ChatTurn, TranscriptLine } from "./types.js";

interface ContentBlock {
  type?: unknown;
  text?: unknown;
  content?: unknown;
}

interface TranscriptEntry {
  type?: unknown;
  origin?: { kind?: unknown };
  entrypoint?: unknown;
  isSidechain?: unknown;
  isMeta?: unknown;
  timestamp?: unknown;
  cwd?: unknown;
  message?: { content?: unknown };
}

function parseEntry(lineText: string): TranscriptEntry | undefined {
  try {
    const parsedLine = JSON.parse(lineText) as unknown;
    return typeof parsedLine === "object" && parsedLine !== null ? (parsedLine as TranscriptEntry) : undefined;
  } catch {
    return undefined;
  }
}

function contentBlocks(content: unknown): ContentBlock[] {
  if (typeof content === "string") return [{ type: "text", text: content }];
  return Array.isArray(content) ? content.filter((block): block is ContentBlock => typeof block === "object" && block !== null) : [];
}

function textOf(content: unknown): string {
  return contentBlocks(content)
    .flatMap((block) => (block.type === "text" && typeof block.text === "string" ? [block.text] : []))
    .join("\n");
}

function agentTextOf(entry: TranscriptEntry): string | undefined {
  if (entry.type !== "assistant" || entry.isSidechain === true) return undefined;
  return textOf(entry.message?.content).trim() || undefined;
}

function contextFrom(precedingText: string): string {
  return screenChatText(precedingText).slice(-CONTEXT_MAX_CHARACTERS);
}

function isFromThePersonSince(entry: TranscriptEntry, captureSinceMs: number): boolean {
  return (
    entry.type === "user" &&
    entry.isSidechain !== true &&
    entry.isMeta !== true &&
    !(typeof entry.entrypoint === "string" && entry.entrypoint.startsWith(PROGRAMMATIC_ENTRYPOINT_PREFIX)) &&
    typeof entry.timestamp === "string" &&
    Date.parse(entry.timestamp) >= captureSinceMs
  );
}

function typedText(entry: TranscriptEntry): string | undefined {
  if (entry.origin?.kind !== "human") return undefined;
  const typed = textOf(entry.message?.content).replace(HARNESS_BLOCK_PATTERN, "").trim();
  const isCommandOrInterrupt = SLASH_COMMAND_PATTERN.test(typed) || typed.startsWith(INTERRUPTED_TURN_PREFIX);
  return typed === "" || isCommandOrInterrupt ? undefined : typed;
}

function answeredQuestions(entry: TranscriptEntry): { question: string; answer: string }[] {
  return contentBlocks(entry.message?.content)
    .filter((block) => block.type === "tool_result")
    .map((block) => textOf(block.content))
    .filter((resultText) => PICK_RESULT_PREFIXES.some((prefix) => resultText.startsWith(prefix)))
    .flatMap((resultText) => [...resultText.matchAll(PICK_PAIR_PATTERN)].map((pair) => ({ question: pair[1], answer: pair[2] })));
}

/**
 * The user's typed messages and answered questions since the opt-in, screened, oldest first.
 *
 * Output shape: `[{ said: "no drafts", context: "I opened a draft PR.", recordedAt: "2026-12-01T10:00:00.000Z", cwd: "/work/app", lineStartOffset: 512 }]`
 *
 * @param lookbackLines - Lines before the position, read only for the agent text the first turn answered.
 */
export function collectChatTurns({
  lines,
  lookbackLines,
  captureSinceMs,
}: {
  lines: TranscriptLine[];
  lookbackLines: string[];
  captureSinceMs: number;
}): ChatTurn[] {
  let precedingAgentText = "";
  for (const lookbackLine of lookbackLines) {
    const entry = parseEntry(lookbackLine);
    precedingAgentText = (entry && agentTextOf(entry)) ?? precedingAgentText;
  }

  const turns: ChatTurn[] = [];
  for (const line of lines) {
    const entry = parseEntry(line.lineText);
    if (!entry) continue;
    precedingAgentText = agentTextOf(entry) ?? precedingAgentText;
    if (!isFromThePersonSince(entry, captureSinceMs)) continue;

    const addTurn = (said: string, context: string): void => {
      const screenedSaid = screenChatText(said).slice(0, TURN_MAX_CHARACTERS);
      if (screenedSaid.trim() === "") return;
      turns.push({
        said: screenedSaid,
        context: context,
        recordedAt: entry.timestamp as string,
        ...(typeof entry.cwd === "string" ? { cwd: entry.cwd } : {}),
        lineStartOffset: line.startOffset,
      });
    };

    const typed = typedText(entry);
    if (typed !== undefined) addTurn(typed, contextFrom(precedingAgentText));
    for (const { question, answer } of answeredQuestions(entry)) addTurn(answer, contextFrom(question));
  }
  return turns;
}
