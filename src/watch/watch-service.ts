import { resolve } from "path";
import { isRemoteControlAtStartup, readClaudeLogin } from "./claude-account.js";
import { isSessionRunning, readClaudeSessions, waitForSessionExit } from "./claude-sessions.js";
import { readCodexSessions } from "./codex-sessions.js";
import { defaultCommandRunner } from "./command-runner.js";
import { pinClaudeJobName, readClaudeJob } from "./claude-jobs.js";
import { isMuggleMcpServerListed, readCustomTitle, readLimitStop } from "./claude-transcripts.js";
import {
  MAX_RESPAWNS_PER_TICK,
  MAX_RESUMES_PER_TICK,
  MCP_RECOVER_RESTART_WINDOW_MS,
  REMOTE_CONTROL_RESTART_WINDOW_MS,
  WATCH_NOTIFICATION_TITLE,
  WATCH_REGISTRATION_SOURCE_CLI,
} from "./constants.js";
import { assessWatchSlots, computeCoverage, deriveWatchFindings, reconcileActiveFindings } from "./findings.js";
import { shortSessionId } from "./format.js";
import { readInstallHistory } from "./install-history.js";
import { executeLimitResumes, planLimitResumes } from "./limit-resume.js";
import {
  appendWatchEvents,
  readWatchLedgerState,
  readWatchSnapshot,
  withWatchLock,
  writeWatchLedgerState,
  writeWatchSnapshot,
} from "./ledger.js";
import { planMcpRecoverRestarts } from "./mcp-recover.js";
import { composeTickNotification, createDesktopNotifier } from "./notify.js";
import { clearOwnerOfflineNotices, planOwnerOfflineNotices, postOwnerOfflineNotices } from "./owner-offline-notice.js";
import { resolveWatchPaths } from "./paths.js";
import { readMugglePluginUpdatedAtMs } from "./plugins-updated.js";
import { fetchPrLiveStatuses, isTerminalPrState } from "./pr-status.js";
import { readProcessTable } from "./process-table.js";
import { executeWatcherRecoveries, findRunningOwner, isSlotCloseOutDue, planWatcherRecoveries } from "./recovery.js";
import { advancePendingReload, executeReloadFanOut, planReloadFanOut } from "./reload-plugins.js";
import { advanceClaudeLogin, planRemoteControlRestarts } from "./remote-control.js";
import { recordRestartAttempts } from "./restart-plan.js";
import { startServiceLoops } from "./service-loop.js";
import { createServiceLoopLauncher } from "./service-loop-launcher.js";
import { resolveReloadTargetAtMs, stampSessionLoads } from "./session-drift.js";
import { resolveSessionName } from "./session-names.js";
import { hasLiveProcess } from "./session-liveness.js";
import { partitionByTerminalCache, updateTerminalCache } from "./terminal-pr-cache.js";
import { classifyTrackedProcesses } from "./tracked-processes.js";
import { claudeUsageLimitResetsAtMs, isClaudeUsageLimitInForce } from "./usage-limit.js";
import {
  closeOutWatchSlot,
  isPrPollingDisabled,
  readOpenWatchSlots,
  removeSlotRegistration,
  writeSlotRegistration,
} from "./watch-slots.js";
import { canRestartSessionIn } from "./workspace-trust.js";
import { deriveWatchQosObservations, watchQosHostsBySessionId } from "./watch-qos-detectors.js";
import { resolveWatchQosPaths } from "../watch-qos/ledger.js";
import { ciRedObservedAtMs, recordWatchQosObservation } from "../watch-qos/recorder.js";
import {
  ClaudeProcessStatus,
  ReloadAction,
  WatcherRecoveryOutcome,
  WatchEventKind,
  type ClaudeLoginRecord,
  type InstallRecord,
  type LimitResumeAttempt,
  type LimitResumeReport,
  type LimitStop,
  type PendingReload,
  type ReconnectReport,
  type RecoveryExecutionDeps,
  type ReloadReport,
  type ServiceArm,
  type SessionNamePinner,
  type TrackedProcess,
  type WatcherRecovery,
  type WatchEvent,
  type WatchLedgerState,
  type WatchPaths,
  type WatchQosTickInput,
  type WatchSlotAssessment,
  type WatchSnapshot,
  type WatchTickDeps,
  type WorkSession,
} from "./types.js";

/** The real edges: this machine's processes, sessions, `gh`, `claude` and desktop notifications. */
export function createDefaultWatchTickDeps(options: {
  isAutoReloadEnabled: boolean;
  isRecoveryEnabled: boolean;
  isRemoteControlKeptOn: boolean;
  isLimitResumeEnabled: boolean;
  isMcpRecoverEnabled: boolean;
}): WatchTickDeps {
  return {
    nowMs: Date.now(),
    platform: process.platform,
    paths: resolveWatchPaths(),
    runCommand: defaultCommandRunner,
    notify: createDesktopNotifier(process.platform, defaultCommandRunner),
    isAutoReloadEnabled: options.isAutoReloadEnabled,
    isRecoveryEnabled: options.isRecoveryEnabled,
    isRemoteControlKeptOn: options.isRemoteControlKeptOn,
    isLimitResumeEnabled: options.isLimitResumeEnabled,
    isMcpRecoverEnabled: options.isMcpRecoverEnabled,
    launchServiceLoop: createServiceLoopLauncher(process.platform, defaultCommandRunner),
  };
}

function notifyIfAny(deps: WatchTickDeps, lines: string[]): void {
  if (lines.length > 0) deps.notify(WATCH_NOTIFICATION_TITLE, lines);
}

function lockedOrThrow<T>(watchDir: string, run: () => T): T {
  const outcome = withWatchLock(watchDir, run);
  if (outcome === undefined) throw new Error("another muggle watch run holds the lock — try again shortly");
  return outcome;
}

/** Live processes and sessions, each Claude session stamped with the build it loaded. */
function observeSessions(deps: WatchTickDeps, installs: InstallRecord[]): {
  processes: TrackedProcess[] | null;
  claudeSessions: WorkSession[] | null;
  sessions: WorkSession[];
} {
  const table = readProcessTable(deps.platform, deps.runCommand, deps.nowMs);
  const processes = table ? classifyTrackedProcesses(table, deps.platform) : null;
  const listedSessions = readClaudeSessions(deps.runCommand, deps.paths.claudeSessionRegistryDir);
  const claudeSessions =
    listedSessions && table && processes ? stampSessionLoads(listedSessions, table, processes, installs, deps.nowMs) : listedSessions;
  const sessions = [...(claudeSessions ?? []), ...readCodexSessions(deps.paths.codexSessionsDir, deps.nowMs)];
  return { processes: processes, claudeSessions: claudeSessions, sessions: sessions };
}

// A running Claude session with no turn and no background command holds no watch loop.
function idleSinceBySessionId(runningSessions: WorkSession[]): Map<string, number> {
  return new Map(
    runningSessions.flatMap((session) =>
      session.processStatus === ClaudeProcessStatus.Idle && session.processStatusSinceMs !== undefined
        ? [[session.sessionId, session.processStatusSinceMs] as [string, number]]
        : [],
    ),
  );
}

function isRestartAttempted(recovery: WatcherRecovery): boolean {
  return (
    recovery.outcome === WatcherRecoveryOutcome.Resumed ||
    recovery.outcome === WatcherRecoveryOutcome.ResumeFailed ||
    recovery.outcome === WatcherRecoveryOutcome.ResumeForked
  );
}

// A PR whose status this tick could not fetch still counts as open: respawning
// its owner would cut its watch loop off from it.
function watchOwnersOf(slots: WatchSlotAssessment[]): Set<string> {
  return new Set(slots.flatMap((slot) => (!isTerminalPrState(slot.live?.state) && slot.ownerSessionId ? [slot.ownerSessionId] : [])));
}

/** @param restartPurpose - Why the pass restarts sessions, logged with each restart; a plugin reload logs none. */
function reloadEvents(report: ReloadReport, at: string, restartPurpose?: string): WatchEvent[] {
  const decisionById = new Map(report.decisions.map((decision) => [decision.sessionId, decision]));
  const describe = (sessionId: string): string => `session ${decisionById.get(sessionId)?.name ?? shortSessionId(sessionId)}`;
  const purposeOf = (sessionId: string): { message?: string } =>
    restartPurpose === undefined ? {} : { message: `${restartPurpose}: ${decisionById.get(sessionId)?.reason ?? ""}` };
  return [
    ...report.respawnedSessionIds.map((sessionId) => ({ at: at, kind: WatchEventKind.Respawned, subject: describe(sessionId), ...purposeOf(sessionId) })),
    ...report.failedSessionIds.map((sessionId) => ({ at: at, kind: WatchEventKind.RespawnFailed, subject: describe(sessionId), ...purposeOf(sessionId) })),
    ...report.untrustedSessionIds.map((sessionId) => ({
      at: at,
      kind: WatchEventKind.RestartRefused,
      subject: describe(sessionId),
      message: `workspace ${decisionById.get(sessionId)?.cwd ?? "?"} refuses a background restart`,
    })),
  ];
}

// The record is kept per target build, so a session handled once for a build —
// restarted, told to reload, or found unrestartable — is never tried again for it.
// A record an earlier release wrote lacks the newer lists, hence the defaults.
function reloadRecordFor(state: WatchLedgerState, targetAtMs: number): PendingReload {
  const fresh: PendingReload = { changedAtMs: targetAtMs, respawnedSessionIds: [], notifiedSessionIds: [], skippedSessionIds: [] };
  return state.pendingReload?.changedAtMs === targetAtMs ? { ...fresh, ...state.pendingReload } : fresh;
}

function runReloadPass(
  record: PendingReload,
  claudeSessions: WorkSession[],
  watchOwnerSessionIds: Set<string>,
  deps: WatchTickDeps,
  at: string,
): { report: ReloadReport; pendingReload: PendingReload; events: WatchEvent[] } {
  const decisions = planReloadFanOut(claudeSessions, record, watchOwnerSessionIds);
  const report = executeReloadFanOut(decisions, deps.runCommand, canRestartVia(deps), pinSessionNameVia(deps, claudeSessions));
  return { report: report, pendingReload: advancePendingReload(record, report), events: reloadEvents(report, at) };
}

function runRemoteControlPass(
  login: ClaudeLoginRecord,
  claudeSessions: WorkSession[],
  restartsBySession: Record<string, string[]>,
  maxRestarts: number,
  deps: WatchTickDeps,
  at: string,
): { report: ReconnectReport; restartsBySession: Record<string, string[]>; events: WatchEvent[] } {
  const plan = planRemoteControlRestarts(claudeSessions, login, restartsBySession, deps.nowMs, maxRestarts);
  const executed = executeReloadFanOut(plan.decisions, deps.runCommand, canRestartVia(deps), pinSessionNameVia(deps, claudeSessions));
  return {
    report: { ...executed, connectedSessionIds: plan.connectedSessionIds },
    restartsBySession: recordRestartAttempts(restartsBySession, executed, deps.nowMs, REMOTE_CONTROL_RESTART_WINDOW_MS),
    events: reloadEvents(executed, at, "restarted to reconnect Remote Control"),
  };
}

function runMcpRecoverPass(
  claudeSessions: WorkSession[],
  missingSinceBySession: Record<string, string>,
  restartsBySession: Record<string, string[]>,
  maxRestarts: number,
  deps: WatchTickDeps,
  at: string,
): { report: ReconnectReport; missingSinceBySession: Record<string, string>; restartsBySession: Record<string, string[]>; events: WatchEvent[] } {
  const plan = planMcpRecoverRestarts(
    claudeSessions,
    (sessionId) => isMuggleMcpServerListed(deps.paths.claudeProjectsDir, sessionId),
    missingSinceBySession,
    restartsBySession,
    deps.nowMs,
    maxRestarts,
  );
  const executed = executeReloadFanOut(plan.decisions, deps.runCommand, canRestartVia(deps), pinSessionNameVia(deps, claudeSessions));
  return {
    report: { ...executed, connectedSessionIds: plan.connectedSessionIds },
    missingSinceBySession: plan.missingSinceBySession,
    restartsBySession: recordRestartAttempts(restartsBySession, executed, deps.nowMs, MCP_RECOVER_RESTART_WINDOW_MS),
    events: reloadEvents(executed, at, "restarted to reconnect the Muggle MCP server"),
  };
}

function canRestartVia(deps: WatchTickDeps): (cwd: string) => boolean {
  return (cwd) => canRestartSessionIn(cwd, deps.runCommand);
}

function waitForExitVia(deps: WatchTickDeps): (sessionId: string) => boolean {
  return (sessionId) => waitForSessionExit(deps.runCommand, deps.paths.claudeSessionRegistryDir, sessionId, deps.sleep);
}

// An unreadable listing counts as running: a resume on a guess may start a copy.
function isSessionRunningVia(deps: WatchTickDeps): (sessionId: string) => boolean {
  return (sessionId) => isSessionRunning(deps.runCommand, deps.paths.claudeSessionRegistryDir, sessionId) !== false;
}

function pinSessionNameVia(deps: WatchTickDeps, claudeSessions: WorkSession[] | null): SessionNamePinner {
  return (sessionId, shortId) => {
    const name = resolveSessionName({
      shortId: shortId,
      customTitle: readCustomTitle(deps.paths.claudeProjectsDir, sessionId),
      job: readClaudeJob(deps.paths.claudeJobsDir, shortId),
      registeredName: claudeSessions?.find((session) => session.sessionId === sessionId)?.name,
    });
    if (name !== undefined) pinClaudeJobName(deps.paths.claudeJobsDir, shortId, name);
  };
}

function resumeDepsOf(deps: WatchTickDeps, claudeSessions: WorkSession[] | null): RecoveryExecutionDeps {
  return {
    runCommand: deps.runCommand,
    claudeProjectsDir: deps.paths.claudeProjectsDir,
    nowMs: deps.nowMs,
    canRestartIn: canRestartVia(deps),
    waitForExit: waitForExitVia(deps),
    isSessionRunning: isSessionRunningVia(deps),
    pinSessionName: pinSessionNameVia(deps, claudeSessions),
  };
}

function runLimitResumePass(
  claudeSessions: WorkSession[],
  attemptsBySession: Record<string, LimitResumeAttempt[]>,
  maxContinues: number,
  deps: WatchTickDeps,
): { report: LimitResumeReport; attemptsBySession: Record<string, LimitResumeAttempt[]>; events: WatchEvent[] } {
  const limitStopsBySessionId = new Map<string, LimitStop>();
  for (const session of claudeSessions) {
    const stop = readLimitStop(deps.paths.claudeProjectsDir, session.sessionId);
    if (stop !== undefined) limitStopsBySessionId.set(session.sessionId, stop);
  }
  const planned = planLimitResumes(
    claudeSessions,
    limitStopsBySessionId,
    attemptsBySession,
    deps.nowMs,
    isClaudeUsageLimitInForce(deps.paths.claudeGlobalConfigFile, deps.nowMs),
    maxContinues,
  );
  const executed = executeLimitResumes(planned, attemptsBySession, resumeDepsOf(deps, claudeSessions));
  return { report: { decisions: executed.decisions }, attemptsBySession: executed.attemptsBySession, events: executed.events };
}

/** When every live session's plugins should date from, per the install log and Claude's plugin record. */
function reloadTargetAtMs(deps: WatchTickDeps, installs: InstallRecord[]): number | undefined {
  return resolveReloadTargetAtMs(installs, readMugglePluginUpdatedAtMs(deps.paths.claudeInstalledPluginsFile));
}

// A manual pass dates its sweep to when it ran, so the sweep in progress is the newer of that and the install.
function activeReloadTargetAtMs(state: WatchLedgerState, installTargetAtMs: number | undefined): number | undefined {
  const requestedAtMs = state.pendingReload?.changedAtMs;
  if (installTargetAtMs === undefined || requestedAtMs === undefined) return installTargetAtMs ?? requestedAtMs;
  return Math.max(installTargetAtMs, requestedAtMs);
}

// A sweep still owing idle sessions carries on, so a repeat run reaches the next
// sessions instead of restarting the first ones again. Only a finished sweep opens a new one.
function manualReloadRecord(
  state: WatchLedgerState,
  installTargetAtMs: number | undefined,
  claudeSessions: WorkSession[],
  watchOwnerSessionIds: Set<string>,
  nowMs: number,
): PendingReload {
  const activeTargetAtMs = activeReloadTargetAtMs(state, installTargetAtMs);
  if (activeTargetAtMs === undefined) return reloadRecordFor(state, nowMs);
  const activeRecord = reloadRecordFor(state, activeTargetAtMs);
  const isRestartOwed = planReloadFanOut(claudeSessions, activeRecord, watchOwnerSessionIds)
    .some((decision) => decision.action === ReloadAction.Respawn);
  return isRestartOwed ? activeRecord : reloadRecordFor(state, nowMs);
}

function closeOutTerminalSlots(assessments: WatchSlotAssessment[], deps: WatchTickDeps, at: string): {
  closedOutSlugs: string[];
  events: WatchEvent[];
} {
  const closedOutSlugs: string[] = [];
  const events: WatchEvent[] = [];
  for (const assessment of assessments) {
    if (!isSlotCloseOutDue(assessment) || !assessment.live) continue;
    const terminalState = assessment.live.state.toLowerCase();
    if (!closeOutWatchSlot(assessment.slotDir, assessment.pr, terminalState, new Date(deps.nowMs))) continue;
    closedOutSlugs.push(assessment.slug);
    events.push({
      at: at,
      kind: WatchEventKind.ClosedOut,
      subject: `${assessment.pr.repo}#${assessment.pr.number}`,
      message: `slot ${assessment.slug} closed out: PR ${terminalState}`,
    });
  }
  return { closedOutSlugs: closedOutSlugs, events: events };
}

/** Append this tick's watch quality-of-service observations to the local ledger; the upload happens apart from the tick. */
function recordWatchQos(deps: WatchTickDeps, input: Omit<WatchQosTickInput, "nowMs" | "ciRedObservedAtMs">): void {
  const watchQosPaths = resolveWatchQosPaths(deps.paths.watchQosDir);
  const observations = deriveWatchQosObservations({
    ...input,
    nowMs: deps.nowMs,
    ciRedObservedAtMs: (prReference, headSha) => ciRedObservedAtMs(prReference, headSha, watchQosPaths),
  });
  for (const observation of observations) recordWatchQosObservation(observation, deps.nowMs, watchQosPaths);
}

function runTickUnlocked(deps: WatchTickDeps): WatchSnapshot {
  const at = new Date(deps.nowMs).toISOString();
  const installs = readInstallHistory(deps.paths.muggleInstallLogFile);
  const { processes, claudeSessions, sessions } = observeSessions(deps, installs);
  // Without Claude's listing no owner can be judged ended, which is what keeps
  // recovery from resuming a session that is in fact still running. A listed
  // session with no process behind it has ended all the same.
  const runningSessions = sessions.filter(hasLiveProcess);
  const activeSessionIds = claudeSessions === null ? null : new Set(runningSessions.map((session) => session.sessionId));
  const slots = readOpenWatchSlots(deps.paths.slotsDir);
  const isPollingDisabled = isPrPollingDisabled(deps.paths.slotsDir);
  const state = readWatchLedgerState(deps.paths.watchDir);

  const slotPrs = slots.flatMap((slot) => slot.openPrs);
  const { prsToQuery, cachedStatuses } = partitionByTerminalCache(slotPrs, state.terminalPrsByUrl, deps.nowMs);
  const liveStatusesByUrl = fetchPrLiveStatuses(prsToQuery, deps.runCommand);
  const terminalPrsByUrl = updateTerminalCache(
    state.terminalPrsByUrl,
    [...liveStatusesByUrl.values()],
    new Set(slotPrs.map((pr) => pr.url)),
    at,
  );
  for (const cachedStatus of cachedStatuses) liveStatusesByUrl.set(cachedStatus.url, cachedStatus);

  const allAssessments = assessWatchSlots(slots, processes, activeSessionIds, liveStatusesByUrl, deps.nowMs, idleSinceBySessionId(runningSessions));
  const closeOut = closeOutTerminalSlots(allAssessments, deps, at);
  const assessments = allAssessments.filter((assessment) => !closeOut.closedOutSlugs.includes(assessment.slug));
  const findings = deriveWatchFindings(assessments, processes ?? [], isPollingDisabled);

  const transitions = reconcileActiveFindings(state.activeFindings, findings, at);
  // Every assessment, terminal ones included: a PR that merged or closed red is judged before its slot is closed out.
  recordWatchQos(deps, {
    assessments: allAssessments,
    lastSeenJsonBySlotDir: new Map(slots.map((slot) => [slot.slotDir, slot.lastSeenJson])),
    transitions: transitions,
    hostBySessionId: watchQosHostsBySessionId(sessions),
  });
  const events: WatchEvent[] = [
    ...transitions.raised.map((raised) => ({ at: at, kind: WatchEventKind.Raised, key: raised.key, code: raised.code, subject: raised.subject, message: raised.message })),
    ...transitions.cleared.map(({ key, record }) => ({ at: at, kind: WatchEventKind.Cleared, key: key, code: record.code, subject: record.subject })),
    ...closeOut.events,
  ];

  let recoveries: WatcherRecovery[] = [];
  let serviceArms: ServiceArm[] = [];
  let recoveryAttemptsByOwner = state.recoveryAttemptsByOwner;
  if (deps.isRecoveryEnabled) {
    const sessionsById = new Map(runningSessions.map((session) => [session.sessionId, session]));
    const usageLimitResetsAtMs = claudeUsageLimitResetsAtMs(deps.paths.claudeGlobalConfigFile, deps.nowMs);
    const planned = planWatcherRecoveries(
      assessments,
      recoveryAttemptsByOwner,
      deps.nowMs,
      isPollingDisabled,
      sessionsById,
      usageLimitResetsAtMs !== undefined,
    );
    const executed = executeWatcherRecoveries(planned, recoveryAttemptsByOwner, resumeDepsOf(deps, claudeSessions));
    recoveries = executed.recoveries;
    recoveryAttemptsByOwner = executed.attemptsByOwner;
    events.push(...executed.events);
    clearOwnerOfflineNotices(recoveries, assessments);
    const offlineNotices = planOwnerOfflineNotices(
      recoveries,
      assessments,
      (ownerSessionId) => findRunningOwner(sessionsById, ownerSessionId) !== undefined,
      usageLimitResetsAtMs,
    );
    events.push(...postOwnerOfflineNotices(offlineNotices, deps.runCommand, at));
    // An owner woken this tick arms its own loop when it handles the report.
    const wokenSlotDirs = new Set(
      recoveries.filter((recovery) => recovery.outcome === WatcherRecoveryOutcome.Resumed).map((recovery) => recovery.slotDir),
    );
    const started = startServiceLoops(
      assessments.filter((assessment) => !wokenSlotDirs.has(assessment.slotDir)),
      deps.nowMs,
      isPollingDisabled,
      (ownerSessionId) => findRunningOwner(sessionsById, ownerSessionId),
      deps.launchServiceLoop,
    );
    serviceArms = started.serviceArms;
    events.push(...started.events);
  }

  // An owner just woken loads the installed build and links to Remote Control on
  // its own; a restart would only cut into the turn it was woken for.
  const restartedSessionIds = new Set(recoveries.filter(isRestartAttempted).map((recovery) => recovery.ownerSessionId));

  let limitResumeAttemptsBySession = state.limitResumeAttemptsBySession ?? {};
  let limitResumes: LimitResumeReport | undefined;
  if (deps.isLimitResumeEnabled && claudeSessions !== null) {
    const pass = runLimitResumePass(
      claudeSessions.filter((session) => !restartedSessionIds.has(session.sessionId)),
      limitResumeAttemptsBySession,
      Math.max(0, MAX_RESUMES_PER_TICK - restartedSessionIds.size),
      deps,
    );
    limitResumes = pass.report;
    limitResumeAttemptsBySession = pass.attemptsBySession;
    events.push(...pass.events);
    for (const decision of pass.report.decisions) {
      if (decision.outcome !== undefined) restartedSessionIds.add(decision.sessionId);
    }
  }

  let pendingReload = state.pendingReload;
  let reload: ReloadReport | undefined;
  const targetAtMs = activeReloadTargetAtMs(state, reloadTargetAtMs(deps, installs));
  if (deps.isAutoReloadEnabled && targetAtMs !== undefined && claudeSessions !== null) {
    const reloadableSessions = claudeSessions.filter((session) => !restartedSessionIds.has(session.sessionId));
    const pass = runReloadPass(reloadRecordFor(state, targetAtMs), reloadableSessions, watchOwnersOf(assessments), deps, at);
    pendingReload = pass.pendingReload;
    reload = pass.report;
    events.push(...pass.events);
    for (const sessionId of [...reload.respawnedSessionIds, ...reload.failedSessionIds]) restartedSessionIds.add(sessionId);
  }
  let respawnsThisTick = reload ? reload.respawnedSessionIds.length + reload.failedSessionIds.length : 0;

  let mcpMissingSinceBySession = state.mcpMissingSinceBySession ?? {};
  let mcpRecoverRestartsBySession = state.mcpRecoverRestartsBySession ?? {};
  let mcpRecover: ReconnectReport | undefined;
  if (deps.isMcpRecoverEnabled && claudeSessions !== null) {
    const pass = runMcpRecoverPass(
      claudeSessions.filter((session) => !restartedSessionIds.has(session.sessionId)),
      mcpMissingSinceBySession,
      mcpRecoverRestartsBySession,
      Math.max(0, MAX_RESPAWNS_PER_TICK - respawnsThisTick),
      deps,
      at,
    );
    mcpRecover = pass.report;
    mcpMissingSinceBySession = pass.missingSinceBySession;
    mcpRecoverRestartsBySession = pass.restartsBySession;
    events.push(...pass.events);
    for (const sessionId of [...mcpRecover.respawnedSessionIds, ...mcpRecover.failedSessionIds]) restartedSessionIds.add(sessionId);
    respawnsThisTick += mcpRecover.respawnedSessionIds.length + mcpRecover.failedSessionIds.length;
  }

  const observedLogin = readClaudeLogin(deps.paths.claudeGlobalConfigFile, deps.paths.claudeCredentialsFile);
  const claudeLogin = advanceClaudeLogin(state.claudeLogin, observedLogin, deps.nowMs);
  let remoteControlRestartsBySession = state.remoteControlRestartsBySession ?? {};
  let remoteControl: ReconnectReport | undefined;
  // Remote Control needs a claude.ai login; without one read this tick there is no account to link under.
  if (
    deps.isRemoteControlKeptOn &&
    claudeSessions !== null &&
    claudeLogin !== undefined &&
    observedLogin.accountUuid !== undefined &&
    isRemoteControlAtStartup(deps.paths.claudeSettingsFile)
  ) {
    const pass = runRemoteControlPass(
      claudeLogin,
      claudeSessions.filter((session) => !restartedSessionIds.has(session.sessionId)),
      remoteControlRestartsBySession,
      Math.max(0, MAX_RESPAWNS_PER_TICK - respawnsThisTick),
      deps,
      at,
    );
    remoteControl = pass.report;
    remoteControlRestartsBySession = pass.restartsBySession;
    events.push(...pass.events);
  }

  appendWatchEvents(deps.paths.watchDir, events);
  notifyIfAny(deps, composeTickNotification(transitions.raised, recoveries, reload));
  writeWatchLedgerState(deps.paths.watchDir, {
    activeFindings: transitions.activeFindings,
    recoveryAttemptsByOwner: recoveryAttemptsByOwner,
    terminalPrsByUrl: terminalPrsByUrl,
    pendingReload: pendingReload,
    claudeLogin: claudeLogin,
    remoteControlRestartsBySession: remoteControlRestartsBySession,
    limitResumeAttemptsBySession: limitResumeAttemptsBySession,
    mcpRecoverRestartsBySession: mcpRecoverRestartsBySession,
    mcpMissingSinceBySession: mcpMissingSinceBySession,
  });
  const snapshot: WatchSnapshot = {
    takenAt: at,
    installedVersion: installs.length === 0 ? undefined : installs[installs.length - 1].version,
    sessions: sessions,
    processes: processes ?? [],
    slots: assessments,
    coverage: computeCoverage(assessments),
    closedOutSlugs: closeOut.closedOutSlugs,
    findings: findings,
    recoveries: recoveries,
    serviceArms: serviceArms,
    reload: reload,
    remoteControl: remoteControl,
    limitResumes: limitResumes,
    mcpRecover: mcpRecover,
  };
  writeWatchSnapshot(deps.paths.watchDir, snapshot);
  return snapshot;
}

/**
 * One pass of the standing watch: snapshot sessions, processes and PR slots,
 * record what changed, close out slots nobody else will, restart dead loops of
 * registered slots as programs outside every session, wake an owner session
 * only with its own PR's report, tell a PR once when its owner has ended or
 * sits at a usage limit and cannot be woken, bring sessions behind the installed build up
 * to it, continue background sessions a usage limit cut off once it resets,
 * restart sessions whose Muggle MCP server is gone, put sessions off Remote
 * Control for the current login back on, and notify on what is new.
 *
 * @throws When another run holds the watch lock.
 */
export function runWatchTick(deps: WatchTickDeps): WatchSnapshot {
  return lockedOrThrow(deps.paths.watchDir, () => runTickUnlocked(deps));
}

/**
 * Bring every live Claude session onto the plugins on disk now, whatever the
 * auto-reload switch says and whether or not an install changed them — a
 * checkout a session loads skills from changes without one. Restart the idle
 * background sessions loaded before now (resuming watch owners on reconcile)
 * and name the terminal ones; sessions still mid-turn or past the restart cap
 * are left for later passes, which continue this record. While a sweep still
 * owes idle sessions, a run continues it rather than opening a new one. Watch
 * ownership comes from the last tick's snapshot.
 *
 * @returns The pass's report, or null when Claude's session listing could not be read.
 * @throws When another run holds the watch lock.
 */
export function runReloadPluginsPass(deps: WatchTickDeps, isDryRun: boolean): ReloadReport | null {
  return lockedOrThrow(deps.paths.watchDir, () => {
    const installs = readInstallHistory(deps.paths.muggleInstallLogFile);
    const { claudeSessions } = observeSessions(deps, installs);
    if (claudeSessions === null) return null;
    const state = readWatchLedgerState(deps.paths.watchDir);
    const watchOwnerSessionIds = watchOwnersOf(readWatchSnapshot(deps.paths.watchDir)?.slots ?? []);
    const record = manualReloadRecord(state, reloadTargetAtMs(deps, installs), claudeSessions, watchOwnerSessionIds, deps.nowMs);
    if (isDryRun) {
      return {
        decisions: planReloadFanOut(claudeSessions, record, watchOwnerSessionIds),
        respawnedSessionIds: [],
        failedSessionIds: [],
        untrustedSessionIds: [],
      };
    }
    const at = new Date(deps.nowMs).toISOString();
    const pass = runReloadPass(record, claudeSessions, watchOwnerSessionIds, deps, at);
    appendWatchEvents(deps.paths.watchDir, [
      { at: at, kind: WatchEventKind.ReloadRequested, message: "requested with muggle watch reload-plugins" },
      ...pass.events,
    ]);
    notifyIfAny(deps, composeTickNotification([], [], pass.report));
    writeWatchLedgerState(deps.paths.watchDir, { ...state, pendingReload: pass.pendingReload });
    return pass.report;
  });
}

/** The last tick's snapshot, or null when the watch has never run. */
export function loadLastWatchSnapshot(paths: WatchPaths = resolveWatchPaths()): WatchSnapshot | null {
  return readWatchSnapshot(paths.watchDir);
}

/**
 * Opt a PR-watch slot into out-of-session recovery.
 *
 * @throws When the slot has no `prs.json` yet.
 */
export function registerWatchSlot(slotDir: string, now: Date = new Date()): void {
  writeSlotRegistration(resolve(slotDir), WATCH_REGISTRATION_SOURCE_CLI, now);
}

/** Withdraw a slot from recovery; returns false when it was not registered. */
export function unregisterWatchSlot(slotDir: string): boolean {
  return removeSlotRegistration(resolve(slotDir));
}
