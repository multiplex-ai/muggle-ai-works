import { isSessionWorkingFolderPresent } from "../../service-isolation/child-process-policy.js";
import { findClaudeSessionCwd } from "../claude-transcripts.js";
import { WATCH_FINDING_SEVERITY } from "../constants.js";
import { shortSessionId } from "../format.js";
import { continuedOutcomeOf, eventKindOf } from "../limit-resume.js";
import { SessionHealth, type SessionRegisterEntry } from "../register/types.js";
import { resumeSession } from "../session-restart.js";
import {
  ClaudeSessionKind,
  WatcherRecoveryOutcome,
  WatchEventKind,
  WatchEventSource,
  WatchFindingCode,
  WorkSessionAgent,
  type RecoveryExecutionDeps,
  type WatchEvent,
  type WatchFinding,
} from "../types.js";
import { MAX_NUDGES, MAX_NUDGES_WITHOUT_COMMIT, NUDGE_NEXT_STEP_MAX_LENGTH, NUDGE_STALL_WINDOW_MS, NUDGE_WINDOW_MS, SETTLED_HEALTH_STATES } from "./constants.js";
import { isKeptDown } from "./keep-down-list.js";
import { memoryShortfallOf } from "./memory-gate.js";
import { NudgeAction, type NudgeAttempt, type NudgeDecision, type NudgePlanContext } from "./types.js";

function isWithin(attempt: NudgeAttempt, windowMs: number, nowMs: number): boolean {
  return nowMs - Date.parse(attempt.at) < windowMs;
}

function isNudgeable(entry: SessionRegisterEntry): boolean {
  return entry.agent === WorkSessionAgent.Claude && entry.health === SessionHealth.Slacking;
}

// Either the last nudges left the work where they found it, or a week of them
// brought no commit: a next step is the model's own wording and can change alone.
function isStalled(entry: SessionRegisterEntry, headSha: string | undefined, attempts: NudgeAttempt[], nowMs: number): boolean {
  const atThisCommit = attempts.filter((attempt) => attempt.headSha === headSha && isWithin(attempt, NUDGE_STALL_WINDOW_MS, nowMs));
  if (atThisCommit.length >= MAX_NUDGES_WITHOUT_COMMIT) return true;
  const latest = attempts.slice(-MAX_NUDGES);
  return latest.length === MAX_NUDGES && latest.every((attempt) => attempt.isSent && attempt.nextStep === entry.nextStep && attempt.headSha === headSha);
}

// Why this session gets no nudge at all, whatever the machine's state.
function skipReasonOf(entry: SessionRegisterEntry, attempts: NudgeAttempt[], context: NudgePlanContext): string | undefined {
  const session = context.sessions.find((candidate) => candidate.sessionId === entry.sessionId);
  if (session === undefined) return "Claude no longer lists it";
  if (session.kind !== ClaudeSessionKind.Background || session.shortId === undefined) return "terminal session, continue it there";
  if (entry.isParked || isKeptDown(context.keptDownSessions, session)) return "kept down";
  if (entry.accountId !== undefined && entry.accountId !== context.signedInAccountId) return "it belongs to another account";
  if (!context.isFolderPresent(entry.sessionId)) return "its working folder is gone";
  if (isStalled(entry, context.headShaBySessionId.get(entry.sessionId), attempts, context.nowMs)) return "its nudges brought no progress";
  if (attempts.filter((attempt) => isWithin(attempt, NUDGE_WINDOW_MS, context.nowMs)).length >= MAX_NUDGES) return `after ${MAX_NUDGES} nudges today`;
  return undefined;
}

/**
 * What to do with each Claude session that stopped with work left: nudge it,
 * wait for room on the machine or the account, or leave it alone and say why.
 * Sessions in any other health state get no decision.
 *
 * Output shape: `[{ sessionId: "…", action: "nudge", reason: "work left, nothing running for 47m", nextStep: "start the build" }]`
 */
export function planNudges(
  entries: SessionRegisterEntry[],
  attemptsBySession: Record<string, NudgeAttempt[]>,
  context: NudgePlanContext,
): NudgeDecision[] {
  const memoryShortfall = memoryShortfallOf(context.freeMemoryBytes);
  let nudgesPlanned = 0;
  return entries.filter(isNudgeable).map((entry): NudgeDecision => {
    const headSha = context.headShaBySessionId.get(entry.sessionId);
    const decide = (action: NudgeAction, reason: string): NudgeDecision => ({
      sessionId: entry.sessionId,
      ...(entry.shortId === undefined ? {} : { shortId: entry.shortId }),
      ...(entry.name === undefined ? {} : { name: entry.name }),
      action: action,
      reason: reason,
      ...(entry.nextStep === undefined ? {} : { nextStep: entry.nextStep }),
      ...(headSha === undefined ? {} : { headSha: headSha }),
    });
    const skipReason = skipReasonOf(entry, attemptsBySession[entry.sessionId] ?? [], context);
    if (skipReason !== undefined) return decide(NudgeAction.Skip, skipReason);
    if (context.isUsageLimitInForce) return decide(NudgeAction.Wait, "the account is at a usage limit");
    if (memoryShortfall !== undefined) return decide(NudgeAction.Wait, memoryShortfall);
    if (nudgesPlanned >= context.maxNudges) return decide(NudgeAction.Wait, "tick cap reached");
    nudgesPlanned++;
    return { ...decide(NudgeAction.Nudge, entry.healthReason), ...(entry.isInMemory === true ? { runningShortId: entry.shortId } : {}) };
  });
}

/** The one prompt a nudged session resumes on, quoting its recorded next step when it has one. */
export function nudgePromptOf(nextStep: string | undefined): string {
  const step = nextStep?.replace(/\s+/g, " ").trim();
  const quotedStep = step !== undefined && step.length > NUDGE_NEXT_STEP_MAX_LENGTH ? `${step.slice(0, NUDGE_NEXT_STEP_MAX_LENGTH)}…` : step;
  return [
    "Muggle Watch: you stopped with work left.",
    ...(quotedStep ? [`Your last recorded next step was: "${quotedStep}".`] : []),
    "Continue it now. If the work is finished, say so and stop. If you need the user, state exactly what you need and stop. Do not repeat an action that already succeeded.",
  ].join(" ");
}

// Nudges past the daily window still count until the session's work settles.
function keptAttempts(attemptsBySession: Record<string, NudgeAttempt[]>, entries: SessionRegisterEntry[], nowMs: number): Record<string, NudgeAttempt[]> {
  const unsettledIds = new Set(entries.filter((entry) => !SETTLED_HEALTH_STATES.includes(entry.health)).map((entry) => entry.sessionId));
  return Object.fromEntries(
    Object.entries(attemptsBySession)
      .map(([sessionId, attempts]): [string, NudgeAttempt[]] => [
        sessionId,
        attempts.filter(
          (attempt, index) =>
            isWithin(attempt, NUDGE_WINDOW_MS, nowMs) ||
            (unsettledIds.has(sessionId) && (index >= attempts.length - MAX_NUDGES || isWithin(attempt, NUDGE_STALL_WINDOW_MS, nowMs))),
        ),
      ])
      .filter(([, attempts]) => attempts.length > 0),
  );
}

/**
 * Send each planned nudge: the session is resumed in place on one prompt,
 * stopped first when its process is still up, and only where Claude will bring
 * it back in its workspace. Every try is recorded, sent or not, so a session
 * that cannot be resumed is not retried past the daily cap.
 *
 * @param isStillSlacking - Looked up right before the resume: the user may have answered the session since the pass judged it.
 */
export function executeNudges(
  planned: NudgeDecision[],
  attemptsBySession: Record<string, NudgeAttempt[]>,
  entries: SessionRegisterEntry[],
  deps: RecoveryExecutionDeps,
  isStillSlacking: (sessionId: string) => boolean,
): { decisions: NudgeDecision[]; attemptsBySession: Record<string, NudgeAttempt[]>; events: WatchEvent[] } {
  const at = new Date(deps.nowMs).toISOString();
  const nextAttemptsBySession = keptAttempts(attemptsBySession, entries, deps.nowMs);
  const events: WatchEvent[] = [];
  const decisions = planned.map((decision): NudgeDecision => {
    if (decision.action !== NudgeAction.Nudge) return decision;
    const cwd = findClaudeSessionCwd(deps.claudeProjectsDir, decision.sessionId);
    if (!cwd || !isSessionWorkingFolderPresent(cwd)) return { ...decision, outcome: WatcherRecoveryOutcome.TranscriptMissing };
    let outcome = WatcherRecoveryOutcome.RestartRefused;
    if (deps.canRestartIn(cwd)) {
      if (!isStillSlacking(decision.sessionId)) return { ...decision, action: NudgeAction.Wait, reason: "it moved on since this pass began" };
      const resumed = resumeSession(
        { sessionId: decision.sessionId, cwd: cwd, prompt: nudgePromptOf(decision.nextStep), runningShortId: decision.runningShortId },
        deps.runCommand,
        deps.waitForExit,
        deps.isSessionRunning,
        deps.pinSessionName,
      );
      outcome = continuedOutcomeOf(resumed.outcome);
    }
    const isSent = outcome === WatcherRecoveryOutcome.Resumed;
    nextAttemptsBySession[decision.sessionId] = [
      ...(nextAttemptsBySession[decision.sessionId] ?? []),
      {
        at: at,
        ...(decision.nextStep === undefined ? {} : { nextStep: decision.nextStep }),
        ...(decision.headSha === undefined ? {} : { headSha: decision.headSha }),
        isSent: isSent,
      },
    ];
    events.push({
      at: at,
      kind: isSent ? WatchEventKind.Nudged : eventKindOf(outcome),
      subject: `session ${decision.shortId ?? shortSessionId(decision.sessionId)}`,
      message: `nudge (${decision.reason}): ${outcome}`,
      source: WatchEventSource.Tick,
    });
    return { ...decision, outcome: outcome };
  });
  return { decisions: decisions, attemptsBySession: nextAttemptsBySession, events: events };
}

/** An alert for each session still slacking where its nudges left it; gone once it moves. */
export function stalledSessionFindings(
  entries: SessionRegisterEntry[],
  attemptsBySession: Record<string, NudgeAttempt[]>,
  headShaBySessionId: ReadonlyMap<string, string>,
  nowMs: number,
): WatchFinding[] {
  return entries
    .filter((entry) => isNudgeable(entry) && isStalled(entry, headShaBySessionId.get(entry.sessionId), attemptsBySession[entry.sessionId] ?? [], nowMs))
    .map((entry) => ({
      key: `${WatchFindingCode.SessionStalled}:${entry.sessionId}`,
      code: WatchFindingCode.SessionStalled,
      severity: WATCH_FINDING_SEVERITY[WatchFindingCode.SessionStalled],
      subject: entry.name ?? `session ${shortSessionId(entry.sessionId)}`,
      message: "still has work left and its nudges brought no progress; open it to see what it needs",
    }));
}
