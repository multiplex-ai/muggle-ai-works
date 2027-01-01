import { restartDecisionOf, restartsWithinWindow } from "../restart-plan.js";
import { hasLiveProcess } from "../session-liveness.js";
import { ClaudeJobState, ClaudeSessionKind, ReloadAction, WorkSessionAgent, type ReloadDecision, type WorkSession } from "../types.js";
import { RESTORE_MAX_RESTARTS, RESTORE_RESTART_COOLDOWN_MS, RESTORE_RESTART_WINDOW_MS, STUDIO_SESSION_NAME_PREFIX } from "./constants.js";
import { isKeptDown } from "./keep-down-list.js";
import { memoryShortfallOf } from "./memory-gate.js";
import type { KeptDownSession } from "./types.js";

/**
 * What to do with each background session that has no live process — done,
 * stopped or failed — so the work it carries comes back. A restart keeps the
 * session id and types nothing into it. Never restarted: a session on the
 * keep-down list, one whose job records the user stopping it, one whose working
 * folder is gone, and Muggle Studio's own jobs. A session restored recently is given time to come up,
 * and one restored `RESTORE_MAX_RESTARTS` times in a day is left alone.
 *
 * @param maxRestarts - Restarts this pass may still make, after the tick's other restarts.
 * Output shape: `[{ sessionId: "…", shortId: "6f573971", action: "respawn", reason: "offline (done)" }]`
 */
export function planSessionRestores(
  allSessions: WorkSession[],
  keepDownList: KeptDownSession[],
  restartsBySession: Record<string, string[]>,
  nowMs: number,
  maxRestarts: number,
  freeMemoryBytes: number,
  isWorkingFolderPresent: (cwd: string) => boolean,
): ReloadDecision[] {
  let restartsPlanned = 0;
  const decisions: ReloadDecision[] = [];
  const memoryShortfall = memoryShortfallOf(freeMemoryBytes);
  for (const session of allSessions) {
    if (session.agent !== WorkSessionAgent.Claude || session.kind !== ClaudeSessionKind.Background || !session.shortId) continue;
    if (hasLiveProcess(session)) continue;
    const offlineState = `offline (${session.jobState ?? "ended"})`;
    const restartsMs = restartsWithinWindow(restartsBySession, session.sessionId, nowMs, RESTORE_RESTART_WINDOW_MS);
    if (session.name?.startsWith(STUDIO_SESSION_NAME_PREFIX)) {
      decisions.push(restartDecisionOf(session, ReloadAction.Skip, `${offlineState} — a Muggle Studio job, Studio's to manage`));
    } else if (isKeptDown(keepDownList, session)) {
      decisions.push(restartDecisionOf(session, ReloadAction.Skip, `${offlineState} — on the keep-down list`));
    } else if (session.jobState === ClaudeJobState.Stopped) {
      decisions.push(restartDecisionOf(session, ReloadAction.Skip, `${offlineState} — you stopped it`));
    } else if (!session.cwd || !isWorkingFolderPresent(session.cwd)) {
      decisions.push(restartDecisionOf(session, ReloadAction.Skip, `${offlineState} — its working folder is gone`));
    } else if (restartsMs.length >= RESTORE_MAX_RESTARTS) {
      decisions.push(restartDecisionOf(session, ReloadAction.Skip, `${offlineState} after ${restartsMs.length} restores today`));
    } else if (nowMs - Math.max(-Infinity, ...restartsMs) < RESTORE_RESTART_COOLDOWN_MS) {
      decisions.push(restartDecisionOf(session, ReloadAction.Skip, `${offlineState} — restored recently, waiting for it to come up`));
    } else if (memoryShortfall !== undefined) {
      decisions.push(restartDecisionOf(session, ReloadAction.Defer, `${offlineState} — ${memoryShortfall}`));
    } else if (restartsPlanned >= maxRestarts) {
      decisions.push(restartDecisionOf(session, ReloadAction.Defer, `${offlineState} — restart cap reached this pass`));
    } else {
      restartsPlanned++;
      decisions.push(restartDecisionOf(session, ReloadAction.Respawn, offlineState));
    }
  }
  return decisions;
}
