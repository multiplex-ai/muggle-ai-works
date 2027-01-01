import { restartDecisionOf, restartsWithinWindow } from "../restart-plan.js";
import { isPlaceholderSessionName } from "../session-names.js";
import { hasLiveProcess, isTurnOver } from "../session-liveness.js";
import { ClaudeSessionKind, ReloadAction, WorkSessionAgent, type ReloadDecision, type WorkSession } from "../types.js";
import { STUDIO_SESSION_NAME_PREFIX, TITLE_ALIGN_ATTEMPT_WINDOW_MS, TITLE_ALIGN_MAX_ATTEMPTS } from "./constants.js";
import { memoryShortfallOf } from "./memory-gate.js";
import type { SessionTitleObservation, SessionTitleReader } from "./types.js";

/** Every live background session with a real local name, and the title claude.ai shows for it. */
export function observeSessionTitles(sessions: WorkSession[], readTitle: SessionTitleReader): SessionTitleObservation[] {
  return sessions.flatMap((session) => {
    if (session.agent !== WorkSessionAgent.Claude || !hasLiveProcess(session) || !session.shortId) return [];
    if (isPlaceholderSessionName(session.name, session.shortId) || session.name?.startsWith(STUDIO_SESSION_NAME_PREFIX)) return [];
    const claudeAiTitle = readTitle(session.sessionId);
    return [
      {
        sessionId: session.sessionId,
        localName: session.name,
        ...(claudeAiTitle === undefined ? {} : { claudeAiTitle: claudeAiTitle }),
        isMatching: claudeAiTitle === undefined || claudeAiTitle === session.name,
      },
    ];
  });
}

/**
 * What to do with each session whose claude.ai title differs from its local
 * name: record the local name as its title and restart it between turns, so
 * claude.ai picks the title up. A running session can write its old title
 * back, so a second attempt is allowed, and none after it. A transcript that
 * names no title is left alone: there is nothing to tell apart.
 *
 * @param maxRestarts - Restarts this pass may still make, after the tick's other restarts.
 * Output shape: `[{ sessionId: "…", action: "respawn", reason: "claude.ai shows \"old\", local name \"csv export\"" }]`
 */
export function planTitleAlignment(
  sessions: WorkSession[],
  titles: SessionTitleObservation[],
  attemptsBySession: Record<string, string[]>,
  nowMs: number,
  maxRestarts: number,
  freeMemoryBytes: number,
): ReloadDecision[] {
  let restartsPlanned = 0;
  const sessionById = new Map(sessions.map((session) => [session.sessionId, session]));
  const memoryShortfall = memoryShortfallOf(freeMemoryBytes);
  const decisions: ReloadDecision[] = [];
  for (const title of titles) {
    const session = sessionById.get(title.sessionId);
    if (session === undefined || title.isMatching) continue;
    const gap = `claude.ai shows "${title.claudeAiTitle}", local name "${title.localName}"`;
    const attempts = restartsWithinWindow(attemptsBySession, session.sessionId, nowMs, TITLE_ALIGN_ATTEMPT_WINDOW_MS);
    if (session.kind !== ClaudeSessionKind.Background) {
      decisions.push(restartDecisionOf(session, ReloadAction.NotifyManual, `${gap} — terminal session, run /rename in it`));
    } else if (attempts.length >= TITLE_ALIGN_MAX_ATTEMPTS) {
      decisions.push(restartDecisionOf(session, ReloadAction.Skip, `${gap} after ${attempts.length} attempts`));
    } else if (!isTurnOver(session)) {
      decisions.push(restartDecisionOf(session, ReloadAction.Defer, `${gap} — turn in flight (${session.processStatus ?? session.turnStatus ?? "unknown"})`));
    } else if (memoryShortfall !== undefined) {
      decisions.push(restartDecisionOf(session, ReloadAction.Defer, `${gap} — ${memoryShortfall}`));
    } else if (restartsPlanned >= maxRestarts) {
      decisions.push(restartDecisionOf(session, ReloadAction.Defer, `${gap} — restart cap reached this pass`));
    } else {
      restartsPlanned++;
      decisions.push(restartDecisionOf(session, ReloadAction.Respawn, gap));
    }
  }
  return decisions;
}
