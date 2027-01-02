import { CLAUDE_REASONING_BLOCK_TYPES, TOOL_CALL_TEXT_PREFIX, TOOL_RESULT_TEXT_PREFIX } from "../constants.js";
import { HarnessKind, OmittedKind, TurnRole, type NeutralSession, type NeutralTurn, type OmittedCounts } from "../types.js";
import { appendTurnPiece, buildSessionHeader, emptyOmittedCounts, stringField } from "./turn-builder.js";
import type { JsonlEntry } from "./types.js";

type ClaudeLine = Record<string, unknown> & { uuid?: string; parentUuid?: string | null; type?: string; isSidechain?: boolean };
type ContentBlock = Record<string, unknown> & { type?: string };

function isConversational(line: ClaudeLine): boolean {
  return (line.type === "user" || line.type === "assistant") && line.isSidechain !== true;
}

// Claude stores a tree; the resumable conversation is the path from the newest leaf back to the root.
function mainLine(lines: ClaudeLine[]): ClaudeLine[] {
  const byUuid = new Map(lines.filter((line) => typeof line.uuid === "string").map((line) => [line.uuid as string, line]));
  const conversational = lines.filter(isConversational);
  const chain: ClaudeLine[] = [];
  const visited = new Set<string>();
  for (let node: ClaudeLine | undefined = conversational[conversational.length - 1]; node !== undefined; node = byUuid.get(node.parentUuid ?? "")) {
    if (node.uuid !== undefined && visited.has(node.uuid)) break;
    if (node.uuid !== undefined) visited.add(node.uuid);
    chain.unshift(node);
  }
  return chain;
}

function abandonedBranchCount(lines: ClaudeLine[], chain: ClaudeLine[]): number {
  const parentUuids = new Set(lines.map((line) => line.parentUuid).filter((parentUuid): parentUuid is string => typeof parentUuid === "string"));
  const chainUuids = new Set(chain.map((line) => line.uuid));
  return lines.filter((line) => isConversational(line) && !parentUuids.has(line.uuid ?? "") && !chainUuids.has(line.uuid)).length;
}

function subAgentRunCount(lines: ClaudeLine[]): number {
  const sidechainUuids = new Set(lines.filter((line) => line.isSidechain === true).map((line) => line.uuid));
  return lines.filter((line) => line.isSidechain === true && !sidechainUuids.has(line.parentUuid ?? undefined)).length;
}

function contentBlocks(line: ClaudeLine): ContentBlock[] {
  const message = line.message as { content?: unknown } | undefined;
  const content = message?.content;
  if (typeof content === "string") return [{ type: "text", text: content }];
  return Array.isArray(content) ? (content as ContentBlock[]) : [];
}

function toolResultText(block: ContentBlock): string {
  const content = block.content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((part: ContentBlock) => (typeof part.text === "string" ? part.text : `[${String(part.type)}]`)).join("\n");
}

function countOmittedBlock(block: ContentBlock, omitted: OmittedCounts): void {
  if (CLAUDE_REASONING_BLOCK_TYPES.includes(String(block.type))) omitted[OmittedKind.Reasoning] += 1;
  else if (block.type === "image") omitted[OmittedKind.Image] += 1;
}

function piecesOf(line: ClaudeLine, omitted: OmittedCounts): NeutralTurn[] {
  const timestamp = stringField(line, "timestamp");
  const pieces: NeutralTurn[] = [];
  for (const block of contentBlocks(line)) {
    if (block.type === "text" && typeof block.text === "string") {
      const role = line.type === "assistant" ? TurnRole.Assistant : TurnRole.User;
      pieces.push({ role: role, text: block.text, timestamp: timestamp, toolCallCount: 0 });
    } else if (block.type === "tool_use") {
      const callText = `${TOOL_CALL_TEXT_PREFIX} ${String(block.name)}: ${JSON.stringify(block.input ?? {})}]`;
      pieces.push({ role: TurnRole.Assistant, text: callText, timestamp: timestamp, toolCallCount: 1 });
    } else if (block.type === "tool_result") {
      // A result belongs to the assistant's own work, though Claude files it under the user role.
      pieces.push({ role: TurnRole.Assistant, text: `${TOOL_RESULT_TEXT_PREFIX}: ${toolResultText(block)}]`, timestamp: timestamp, toolCallCount: 0 });
    } else {
      countOmittedBlock(block, omitted);
    }
  }
  return pieces;
}

/**
 * Reads a Claude Code session (a parentUuid tree of JSONL lines) into the neutral form: its main line only, split
 * assistant responses merged, tool calls and results as text; reasoning, sub-agent runs, attachments, images and
 * abandoned branches are counted, never carried.
 */
export function readClaudeCodeSession(entries: JsonlEntry[], fallbackSessionId: string): NeutralSession {
  const lines = entries.map((entry) => entry.record as ClaudeLine);
  const chain = mainLine(lines);
  const omitted = emptyOmittedCounts();
  omitted[OmittedKind.AbandonedBranch] = abandonedBranchCount(lines, chain);
  omitted[OmittedKind.SubAgentRun] = subAgentRunCount(lines);
  omitted[OmittedKind.Attachment] = lines.filter((line) => line.type === "attachment").length;

  const turns: NeutralTurn[] = [];
  for (const line of chain) {
    if (!isConversational(line)) continue;
    if (line.isMeta === true) {
      omitted[OmittedKind.HarnessContext] += 1;
      continue;
    }
    for (const piece of piecesOf(line, omitted)) appendTurnPiece(turns, piece);
  }

  const lastLine = chain[chain.length - 1] ?? lines[lines.length - 1];
  const model = chain.map((line) => stringField(line.message, "model")).filter((name): name is string => name !== null).pop() ?? null;
  return {
    header: buildSessionHeader({
      harness: HarnessKind.ClaudeCode,
      nativeSessionId: stringField(lastLine, "sessionId") ?? fallbackSessionId,
      turns: turns,
      model: model,
      project: { cwd: stringField(lastLine, "cwd") ?? "", repositoryUrl: null, branch: stringField(lastLine, "gitBranch") || null, lastCommit: null },
      omitted: omitted,
    }),
    turns: turns,
  };
}
