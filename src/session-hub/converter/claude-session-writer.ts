import { randomBytes, randomUUID } from "crypto";
import { REBUILT_CLAUDE_LINE_VERSION } from "../constants.js";
import { TurnRole, type DestinationSessionFile, type NeutralTurn } from "../types.js";
import { claudeProjectDirName } from "./ids.js";

/**
 * Builds a Claude Code session of the given turns: one user or assistant line per turn, each linked to the one before
 * by `parentUuid`, the shape `claude --resume` was proven to accept with no index.
 *
 * @returns The new session id, its path under `~/.claude/projects`, and its lines.
 */
export function buildClaudeSession(turns: NeutralTurn[], destinationCwd: string, nowMs: number, model: string | null): DestinationSessionFile {
  const sessionId = randomUUID();
  let parentUuid: string | null = null;
  let clockMs = nowMs - turns.length * 1000;
  const lines = turns.map((turn) => {
    const uuid = randomUUID();
    clockMs += 1000;
    const common = {
      parentUuid: parentUuid,
      isSidechain: false,
      userType: "external",
      cwd: destinationCwd,
      sessionId: sessionId,
      version: REBUILT_CLAUDE_LINE_VERSION,
      gitBranch: "",
      uuid: uuid,
      timestamp: new Date(clockMs).toISOString(),
    };
    parentUuid = uuid;
    if (turn.role === TurnRole.User) return JSON.stringify({ ...common, type: "user", message: { role: "user", content: turn.text } });
    return JSON.stringify({
      ...common,
      type: "assistant",
      message: {
        id: `msg_${randomBytes(12).toString("hex")}`,
        type: "message",
        role: "assistant",
        model: model ?? "unknown",
        content: [{ type: "text", text: turn.text }],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 0, output_tokens: 0 },
      },
    });
  });
  return { nativeSessionId: sessionId, relativePath: [claudeProjectDirName(destinationCwd), `${sessionId}.jsonl`], lines: lines };
}
