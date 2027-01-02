import { CODEX_HARNESS_CONTEXT_PREFIXES, CODEX_USER_TEXT_KINDS, TOOL_CALL_TEXT_PREFIX, TOOL_RESULT_TEXT_PREFIX } from "../constants.js";
import { HarnessKind, OmittedKind, TurnRole, type NeutralSession, type NeutralTurn, type OmittedCounts } from "../types.js";
import { appendTurnPiece, buildSessionHeader, emptyOmittedCounts, stringField } from "./turn-builder.js";
import type { JsonlEntry } from "./types.js";

type Payload = Record<string, unknown> & { type?: string; role?: string };
type ContentPart = Record<string, unknown> & { type?: string; text?: string };

function isHarnessContext(payload: Payload, text: string): boolean {
  const metadata = payload.internal_chat_message_metadata_passthrough as { content_item_kinds?: string[] } | undefined;
  const kinds = metadata?.content_item_kinds ?? [];
  if (kinds.some((kind) => !CODEX_USER_TEXT_KINDS.includes(kind))) return true;
  const openingText = text.trimStart();
  return CODEX_HARNESS_CONTEXT_PREFIXES.some((prefix) => openingText.startsWith(prefix));
}

function messageText(payload: Payload, omitted: OmittedCounts): string {
  const parts = Array.isArray(payload.content) ? (payload.content as ContentPart[]) : [];
  omitted[OmittedKind.Image] += parts.filter((part) => part.type === "input_image").length;
  return parts
    .filter((part) => (part.type === "input_text" || part.type === "output_text") && typeof part.text === "string")
    .map((part) => part.text as string)
    .join("\n");
}

function outputText(payload: Payload): string {
  return typeof payload.output === "string" ? payload.output : JSON.stringify(payload.output ?? null);
}

function pieceOf(payload: Payload, timestamp: string | null, omitted: OmittedCounts): NeutralTurn | null {
  switch (payload.type) {
    case "message": {
      if (payload.role !== "user" && payload.role !== "assistant") return null;
      const text = messageText(payload, omitted);
      if (payload.role === "user" && isHarnessContext(payload, text)) {
        omitted[OmittedKind.HarnessContext] += 1;
        return null;
      }
      const role = payload.role === "user" ? TurnRole.User : TurnRole.Assistant;
      return { role: role, text: text, timestamp: timestamp, toolCallCount: 0 };
    }
    case "function_call":
    case "custom_tool_call": {
      const callArguments = stringField(payload, "arguments") ?? stringField(payload, "input") ?? "";
      return { role: TurnRole.Assistant, text: `${TOOL_CALL_TEXT_PREFIX} ${String(payload.name)}: ${callArguments}]`, timestamp: timestamp, toolCallCount: 1 };
    }
    case "function_call_output":
    case "custom_tool_call_output":
      return { role: TurnRole.Assistant, text: `${TOOL_RESULT_TEXT_PREFIX}: ${outputText(payload)}]`, timestamp: timestamp, toolCallCount: 0 };
    case "reasoning":
      omitted[OmittedKind.Reasoning] += 1;
      return null;
    default:
      return null;
  }
}

/**
 * Reads a Codex rollout (an ordered event stream) into the neutral form: typed user messages and assistant replies in
 * order, function calls and outputs as text in the assistant turn; harness context, encrypted reasoning and images are
 * counted, never carried.
 */
export function readCodexSession(entries: JsonlEntry[], fallbackSessionId: string): NeutralSession {
  const omitted = emptyOmittedCounts();
  const turns: NeutralTurn[] = [];
  let sessionMeta: Payload | null = null;
  let model: string | null = null;
  for (const { record } of entries) {
    const payload = (record.payload ?? {}) as Payload;
    if (record.type === "session_meta" && sessionMeta === null) sessionMeta = payload;
    if (record.type === "turn_context") model = stringField(payload, "model") ?? model;
    if (record.type !== "response_item") continue;
    const piece = pieceOf(payload, stringField(record, "timestamp"), omitted);
    if (piece !== null) appendTurnPiece(turns, piece);
  }

  const git = (sessionMeta?.git ?? null) as Record<string, unknown> | null;
  return {
    header: buildSessionHeader({
      harness: HarnessKind.Codex,
      nativeSessionId: stringField(sessionMeta, "id") ?? fallbackSessionId,
      turns: turns,
      model: model,
      project: {
        cwd: stringField(sessionMeta, "cwd") ?? "",
        repositoryUrl: stringField(git, "repository_url"),
        branch: stringField(git, "branch"),
        lastCommit: stringField(git, "commit_hash"),
      },
      omitted: omitted,
    }),
    turns: turns,
  };
}
