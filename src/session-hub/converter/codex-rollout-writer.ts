import { CODEX_ROLLOUT_PREFIX, NO_USER_MESSAGE_TEXT, REBUILT_CODEX_CLI_VERSION } from "../constants.js";
import { TurnRole, type DestinationSessionFile, type NeutralTurn } from "../types.js";
import { codexRolloutTime, uuidV7 } from "./ids.js";

interface TurnExchange {
  userText: string;
  assistantText: string;
}

function exchangesOf(turns: NeutralTurn[]): TurnExchange[] {
  const exchanges: TurnExchange[] = [];
  for (const turn of turns) {
    const lastExchange = exchanges[exchanges.length - 1];
    if (turn.role === TurnRole.User) exchanges.push({ userText: turn.text, assistantText: "" });
    else if (lastExchange === undefined) exchanges.push({ userText: NO_USER_MESSAGE_TEXT, assistantText: turn.text });
    else lastExchange.assistantText = lastExchange.assistantText === "" ? turn.text : `${lastExchange.assistantText}\n${turn.text}`;
  }
  return exchanges;
}

/**
 * Builds a Codex rollout of the given turns in the line set `codex exec resume` was proven to accept: `session_meta`,
 * then per exchange `task_started`, `turn_context`, the user message, its completion events, the assistant message and
 * `task_complete`. Codex registers the thread itself on first resume, so no index is written.
 *
 * @returns The new thread id, the rollout's path under `~/.codex/sessions`, and its lines.
 */
export function buildCodexRollout(turns: NeutralTurn[], destinationCwd: string, nowMs: number): DestinationSessionFile {
  const threadId = uuidV7(nowMs);
  const { dayDirs, stamp } = codexRolloutTime(nowMs);
  let clockMs = nowMs;
  const lines: string[] = [];
  const push = (type: string, payload: Record<string, unknown>) => {
    lines.push(JSON.stringify({ timestamp: new Date(clockMs).toISOString(), type: type, payload: payload }));
    clockMs += 1;
  };

  push("session_meta", {
    session_id: threadId,
    id: threadId,
    timestamp: new Date(nowMs).toISOString(),
    cwd: destinationCwd,
    originator: "codex_exec",
    cli_version: REBUILT_CODEX_CLI_VERSION,
    source: "exec",
    thread_source: "user",
    model_provider: "openai",
  });

  for (const exchange of exchangesOf(turns)) {
    const turnId = uuidV7(clockMs);
    const startedAt = Math.floor(clockMs / 1000);
    const userItemId = uuidV7(clockMs);
    push("event_msg", { type: "task_started", turn_id: turnId, root_turn_id: turnId, started_at: startedAt, collaboration_mode_kind: "default" });
    push("turn_context", { turn_id: turnId, root_turn_id: turnId, cwd: destinationCwd, approval_policy: "never", sandbox_policy: { type: "read-only" }, summary: "none" });
    push("response_item", { type: "message", id: `msg_${userItemId}`, role: "user", content: [{ type: "input_text", text: exchange.userText }] });
    push("event_msg", {
      type: "item_completed",
      thread_id: threadId,
      turn_id: turnId,
      item: { type: "UserMessage", id: userItemId, content: [{ type: "text", text: exchange.userText, text_elements: [] }] },
    });
    if (exchange.assistantText !== "") {
      const agentItemId = `msg_${uuidV7(clockMs).replace(/-/g, "")}`;
      push("event_msg", {
        type: "item_completed",
        thread_id: threadId,
        turn_id: turnId,
        item: { type: "AgentMessage", id: agentItemId, content: [{ type: "Text", text: exchange.assistantText }], phase: "final_answer" },
      });
      push("response_item", {
        type: "message",
        status: "completed",
        id: agentItemId,
        role: "assistant",
        content: [{ type: "output_text", text: exchange.assistantText, annotations: [] }],
        phase: "final_answer",
      });
    }
    push("event_msg", {
      type: "task_complete",
      turn_id: turnId,
      root_turn_id: turnId,
      last_agent_message: exchange.assistantText === "" ? null : exchange.assistantText,
      started_at: startedAt,
      completed_at: Math.floor(clockMs / 1000),
    });
  }

  return { nativeSessionId: threadId, relativePath: [...dayDirs, `${CODEX_ROLLOUT_PREFIX}${stamp}-${threadId}.jsonl`], lines: lines };
}
