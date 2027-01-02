import { basename } from "path";
import { listCodexSessions } from "../../watch/codex-sessions.js";
import { ClaudeTurnStatus } from "../../watch/types.js";
import { clipText, isoOf } from "../text.js";
import { SessionActivity, type SessionEvidence } from "../types.js";

/**
 * Every Codex session Codex's rollouts show in the listed window. Codex
 * records no intent or PRs, so the board degrades to its working folder and
 * activity; anything more comes from the task's own declarations.
 *
 * Output shape: `[{ session: { sessionId: "019a…", agent: "codex", name: "Codex in muggle-ai-works", activity: "waiting", … }, goal: "Codex in muggle-ai-works", pullRequestLinks: [] }]`
 */
export function readCodexSessions(sessionsDir: string, nowMs: number): SessionEvidence[] {
  return listCodexSessions(sessionsDir, nowMs).map((record) => {
    const name = clipText(record.cwd === undefined ? `Codex session ${record.sessionId.slice(0, 8)}` : `Codex in ${basename(record.cwd)}`);
    const updatedAt = isoOf(record.lastActivityAtMs) ?? new Date(0).toISOString();
    return {
      session: {
        sessionId: record.sessionId,
        agent: record.agent,
        ...(record.accountId === undefined ? {} : { accountId: record.accountId }),
        name: name,
        activity: record.turnStatus === ClaudeTurnStatus.Busy ? SessionActivity.Working : SessionActivity.Waiting,
        updatedAt: updatedAt,
        link: record.rolloutPath,
        events: [{ at: updatedAt, text: record.turnStatus === ClaudeTurnStatus.Busy ? "Turn in progress" : "Turn complete" }],
      },
      goal: name,
      pullRequestLinks: [],
    };
  });
}
