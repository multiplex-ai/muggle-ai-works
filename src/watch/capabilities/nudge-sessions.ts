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
import { MAX_NUDGES, NUDGE_NEXT_STEP_MAX_LENGTH, NUDGE_WINDOW_MS } from "./constants.js";
import { isKeptDown } from "./keep-down-list.js";
import { memoryShortfallOf } from "./memory-gate.js";
import { NudgeAction, type NudgeAttempt, type NudgeDecision, type NudgePlanContext } from "./types.js";

function isRecent(attempt: NudgeAttempt, nowMs: number): boolean {
  return nowMs - Date.parse(attempt.at) < NUDGE_WINDOW_MS;
}

function isNudgeable(entry: SessionRegisterEntry): boolean {
  return entry.agent === WorkSessionAgent.Claude && entry.health === SessionHealth.Slacking;
}

// Every nudge went through and the work stands where the first of them found it.
function isStalled(entry: SessionRegisterEntry, headSha: string | undefined, attempts: NudgeAttempt[]): boolean {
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
  if (isStalled(entry, context.headShaBySessionId.get(entry.sessionId), attempts)) return `${MAX_NUDGES} nudges brought no progress`;
  if (attempts.filter((attempt) => isRecent(attempt, context.nowMs)).length >= MAX_NUDGES) return `after ${MAX_NUDGES} nudges today`;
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

// Nudges past the daily window still count while the session sits where they left it.
function keptAttempts(attemptsBySession: Record<string, NudgeAttempt[]>, entries: SessionRegisterEntry[], nowMs: number): Record<string, NudgeAttempt[]> {
  const slackingIds = new Set(entries.filter(isNudgeable).map((entry) => entry.sessionId));
  return Object.fromEntries(
    Object.entries(attemptsBySession)
      .map(([sessionId, attempts]): [string, NudgeAttempt[]] => [
        sessionId,
        slackingIds.has(sessionId) ? attempts.slice(-MAX_NUDGES) : attempts.filter((attempt) => isRecent(attempt, nowMs)),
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
 * @param isStillBetweenTurns - Looked up right before the resume, since stopping a session cuts off a turn the user has just started.
 */
export function executeNudges(
  planned: NudgeDecision[],
  attemptsBySession: Record<string, NudgeAttempt[]>,
  entries: SessionRegisterEntry[],
  deps: RecoveryExecutionDeps,
  isStillBetweenTurns: (sessionId: string) => boolean,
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
      if (!isStillBetweenTurns(decision.sessionId)) return { ...decision, action: NudgeAction.Wait, reason: "a turn started since this pass began" };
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
): WatchFinding[] {
  return entries
    .filter((entry) => isNudgeable(entry) && isStalled(entry, headShaBySessionId.get(entry.sessionId), attemptsBySession[entry.sessionId] ?? []))
    .map((entry) => ({
      key: `${WatchFindingCode.SessionStalled}:${entry.sessionId}`,
      code: WatchFindingCode.SessionStalled,
      severity: WATCH_FINDING_SEVERITY[WatchFindingCode.SessionStalled],
      subject: entry.name ?? `session ${shortSessionId(entry.sessionId)}`,
      message: `still has work left after ${MAX_NUDGES} nudges; open it to see what it needs`,
    }));
}
