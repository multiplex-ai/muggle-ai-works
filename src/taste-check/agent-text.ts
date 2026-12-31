/**
 * The agent's closing text of a turn, read from the transcript when the host does not send it.
 */

import { ASSISTANT_ENTRY_TYPE, TEXT_CONTENT_PART_TYPE } from "../transcript/constants.js";
import type { TranscriptContentPart, TranscriptEntry } from "../transcript/types.js";
import { readFileTail, userAuthoredText } from "../transcript/userTurns.js";
import { TASTE_CHECK_TRANSCRIPT_TAIL_BYTES } from "./constants.js";

/**
 * Everything the agent wrote since the person's last message, oldest first.
 * @param transcriptPath - The session transcript.
 * @returns The text; empty when the transcript cannot be read.
 */
export function readAgentTextSinceLastPrompt(transcriptPath: string): string {
  const transcriptTail = readFileTail(transcriptPath, TASTE_CHECK_TRANSCRIPT_TAIL_BYTES) ?? "";
  const agentTexts: string[] = [];
  const transcriptLines = transcriptTail.split("\n");
  for (let lineIndex = transcriptLines.length - 1; lineIndex >= 0; lineIndex -= 1) {
    let entry: TranscriptEntry;
    try {
      entry = JSON.parse(transcriptLines[lineIndex]) as TranscriptEntry;
    } catch {
      continue;
    }
    if (userAuthoredText(entry) !== null) break;
    if (entry.type !== ASSISTANT_ENTRY_TYPE || !Array.isArray(entry.message?.content)) continue;
    const textParts = (entry.message.content as TranscriptContentPart[])
      .filter((part) => part?.type === TEXT_CONTENT_PART_TYPE && typeof part.text === "string")
      .map((part) => part.text as string);
    agentTexts.unshift(textParts.join("\n"));
  }
  return agentTexts.join("\n");
}
