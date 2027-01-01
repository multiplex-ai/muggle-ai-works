import type { ReapedWorkEpisode } from "../../guardrails/types.js";
import { shortSessionId } from "../format.js";
import { continuedOutcomeOf, eventKindOf } from "../limit-resume.js";
import { hasLiveProcess, isTurnOver } from "../session-liveness.js";
import { resumeSession } from "../session-restart.js";
import { isSessionWorkingFolderPresent } from "../../service-isolation/child-process-policy.js";
import { findClaudeSessionCwd } from "../claude-transcripts.js";
import {
  ClaudeSessionKind,
  WatcherRecoveryOutcome,
  WatchEventSource,
  WorkSessionAgent,
  type RecoveryExecutionDeps,
  type WatchEvent,
  type WorkSession,
} from "../types.js";
import { REAPED_WORK_MAX_WAKES, REAPED_WORK_WAKE_PROMPT, REAPED_WORK_WAKE_WINDOW_MS } from "./constants.js";
import { memoryShortfallOf } from "./memory-gate.js";
import { ReapedWorkWakeAction, type ReapedWorkWakeAttempt, type ReapedWorkWakeDecision } from "./types.js";

/** The key one reaped episode is woken for once by: its killed task ids, else their labels. */
export function noticeKeyOf(episode: ReapedWorkEpisode): string {
  return episode.unrestartedNotices.map((notice) => notice.taskId || notice.killedWorkLabel).join(",");
}

function recentAttempts(attempts: ReapedWorkWakeAttempt[], nowMs: number): ReapedWorkWakeAttempt[] {
  return attempts.filter((attempt) => nowMs - Date.parse(attempt.at) < REAPED_WORK_WAKE_WINDOW_MS);
}

/**
 * What to do with each session whose background work the low-memory reaper
 * killed and nothing restarted: wake it once memory is back to restart that
 * work, between turns only. A session whose user held the work, an episode
 * already woken for, and a terminal session get no wake.
 *
 * @param maxWakes - Wakes this pass may still make, after the tick's other restarts.
 * Output shape: `[{ sessionId: "…", action: "wait-for-memory", reason: "free memory 1.4 GB below 2 GB", noticeKey: "b8k2" }]`
 */
export function planReapedWorkWakes(
  sessions: WorkSession[],
  episodesBySessionId: Map<string, ReapedWorkEpisode>,
  attemptsBySession: Record<string, ReapedWorkWakeAttempt[]>,
  nowMs: number,
  freeMemoryBytes: number,
  maxWakes: number,
): ReapedWorkWakeDecision[] {
  let wakesPlanned = 0;
  const memoryShortfall = memoryShortfallOf(freeMemoryBytes);
  const decisions: ReapedWorkWakeDecision[] = [];
  for (const session of sessions) {
    const episode = episodesBySessionId.get(session.sessionId);
    if (session.agent !== WorkSessionAgent.Claude || episode === undefined) continue;
    if (episode.unrestartedNotices.length === 0 || episode.isHeldByUser) continue;
    const noticeKey = noticeKeyOf(episode);
    const attempts = attemptsBySession[session.sessionId] ?? [];
    if (attempts.some((attempt) => attempt.noticeKey === noticeKey && attempt.isWoken)) continue;
    const labels = episode.unrestartedNotices.map((notice) => notice.killedWorkLabel).join(", ");
    const decide = (action: ReapedWorkWakeAction, reason: string): ReapedWorkWakeDecision => ({
      sessionId: session.sessionId,
      ...(session.shortId === undefined ? {} : { shortId: session.shortId }),
      ...(session.name === undefined ? {} : { name: session.name }),
      action: action,
      reason: `${labels} — ${reason}`,
      noticeKey: noticeKey,
    });
    const isRunning = hasLiveProcess(session);
    if (session.kind !== ClaudeSessionKind.Background || session.shortId === undefined) {
      decisions.push(decide(ReapedWorkWakeAction.Skip, "terminal session, restart it there"));
    } else if (isRunning && !isTurnOver(session)) {
      decisions.push(decide(ReapedWorkWakeAction.Defer, `turn in flight (${session.processStatus ?? session.turnStatus ?? "unknown"})`));
    } else if (recentAttempts(attempts, nowMs).length >= REAPED_WORK_MAX_WAKES) {
      decisions.push(decide(ReapedWorkWakeAction.Skip, `after ${REAPED_WORK_MAX_WAKES} wakes today`));
    } else if (memoryShortfall !== undefined) {
      decisions.push(decide(ReapedWorkWakeAction.WaitForMemory, memoryShortfall));
    } else if (wakesPlanned >= maxWakes) {
      decisions.push(decide(ReapedWorkWakeAction.Defer, "restart cap reached this pass"));
    } else {
      wakesPlanned++;
      decisions.push({ ...decide(ReapedWorkWakeAction.Wake, "memory is back"), ...(isRunning ? { runningShortId: session.shortId } : {}) });
    }
  }
  return decisions;
}

/**
 * Wake each session the plan marked, resumed in place on the one restart
 * prompt, stopped first when it runs between turns and only where Claude will
 * bring it back in its workspace. Every attempt is recorded, so an episode is
 * woken for once and a session that cannot be woken is not retried past the daily cap.
 */
export function executeReapedWorkWakes(
  planned: ReapedWorkWakeDecision[],
  attemptsBySession: Record<string, ReapedWorkWakeAttempt[]>,
  deps: RecoveryExecutionDeps,
): { decisions: ReapedWorkWakeDecision[]; attemptsBySession: Record<string, ReapedWorkWakeAttempt[]>; events: WatchEvent[] } {
  const at = new Date(deps.nowMs).toISOString();
  const nextAttemptsBySession: Record<string, ReapedWorkWakeAttempt[]> = {};
  for (const [sessionId, attempts] of Object.entries(attemptsBySession)) {
    const kept = recentAttempts(attempts, deps.nowMs);
    if (kept.length > 0) nextAttemptsBySession[sessionId] = kept;
  }
  const events: WatchEvent[] = [];
  const decisions = planned.map((decision): ReapedWorkWakeDecision => {
    if (decision.action !== ReapedWorkWakeAction.Wake) return decision;
    const cwd = findClaudeSessionCwd(deps.claudeProjectsDir, decision.sessionId);
    if (!cwd || !isSessionWorkingFolderPresent(cwd)) return { ...decision, outcome: WatcherRecoveryOutcome.TranscriptMissing };
    let outcome: WatcherRecoveryOutcome;
    if (decision.runningShortId !== undefined && !deps.canRestartIn(cwd)) {
      outcome = WatcherRecoveryOutcome.RestartRefused;
    } else {
      const resumed = resumeSession(
        { sessionId: decision.sessionId, cwd: cwd, prompt: REAPED_WORK_WAKE_PROMPT, runningShortId: decision.runningShortId },
        deps.runCommand,
        deps.waitForExit,
        deps.isSessionRunning,
        deps.pinSessionName,
      );
      outcome = continuedOutcomeOf(resumed.outcome);
    }
    nextAttemptsBySession[decision.sessionId] = [
      ...(nextAttemptsBySession[decision.sessionId] ?? []),
      { noticeKey: decision.noticeKey, at: at, isWoken: outcome === WatcherRecoveryOutcome.Resumed },
    ];
    events.push({
      at: at,
      kind: eventKindOf(outcome),
      subject: `session ${decision.shortId ?? shortSessionId(decision.sessionId)}`,
      message: `woken to restart reaped work (${decision.reason}): ${outcome}`,
      source: WatchEventSource.Tick,
    });
    return { ...decision, outcome: outcome };
  });
  return { decisions: decisions, attemptsBySession: nextAttemptsBySession, events: events };
}
