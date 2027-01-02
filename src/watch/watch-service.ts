import { freemem } from "os";
import { join, resolve } from "path";
import { isRemoteControlAtStartup, readClaudeLogin } from "./claude-account.js";
import { isSessionRunning, readClaudeSessions, waitForSessionExit } from "./claude-sessions.js";
import { activeCodexSessionsOf, listCodexSessions } from "./codex-sessions.js";
import { defaultCommandRunner } from "./command-runner.js";
import { isMuggleMcpServerListed, readLimitStop } from "./claude-transcripts.js";
import {
  MAX_RESPAWNS_PER_TICK,
  MAX_RESUMES_PER_TICK,
  MCP_RECOVER_RESTART_WINDOW_MS,
  REMOTE_CONTROL_RESTART_WINDOW_MS,
  WATCH_NOTIFICATION_TITLE,
  WATCH_REGISTRATION_SOURCE_CLI,
} from "./constants.js";
import { assessWatchSlots, computeCoverage, deriveWatchFindings, reconcileActiveFindings } from "./findings.js";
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
import { isAtLimit, limitResetsAtMs, readAccountUsage } from "./register/account-usage.js";
import { CLAUDE_USAGE_FILE } from "./register/constants.js";
import type { AccountUsage } from "./register/types.js";
import { observeRegister } from "./register/observe-register.js";
import { readRegister, writeRegister } from "./register/register-store.js";
import { advancePendingReload, executeReloadFanOut, planReloadFanOut } from "./reload-plugins.js";
import { advanceClaudeLogin, planRemoteControlRestarts } from "./remote-control.js";
import { recordRestartAttempts, restartEventsOf } from "./restart-plan.js";
import { startServiceLoops } from "./service-loop.js";
import { createServiceLoopLauncher } from "./service-loop-launcher.js";
import { resolveReloadTargetAtMs, stampSessionLoads } from "./session-drift.js";
import { createSessionNamePinner } from "./session-name-pinner.js";
import { hasLiveProcess } from "./session-liveness.js";
import { partitionByTerminalCache, updateTerminalCache } from "./terminal-pr-cache.js";
import { classifyTrackedProcesses } from "./tracked-processes.js";
import { claudeUsageLimitResetsAtMs } from "./usage-limit.js";
import {
  closeOutWatchSlot,
  isPrPollingDisabled,
  readOpenWatchSlots,
  removeSlotRegistration,
  writeSlotRegistration,
} from "./watch-slots.js";
import { canRestartSessionIn } from "./workspace-trust.js";
import {
  runAlignTitlesPass,
  runArmPullRequestsPass,
  runLocalE2eMonitorPass,
  runNudgeSessionsPass,
  runRestartReapedWorkPass,
  runRestoreSessionsPass,
} from "./capabilities/capability-passes.js";
import { capabilitySwitchesOf } from "./capabilities/capability-switches.js";
import { isKeptDown, readKeepDownList } from "./capabilities/keep-down-list.js";
import { memoryShortfallOf } from "./capabilities/memory-gate.js";
import { releaseReturnedSessions } from "./capabilities/park-sessions.js";
import { stalledSessionFindings } from "./capabilities/nudge-sessions.js";
import {
  WatchCapability,
  type CapabilityPassEdges,
  type CapabilityState,
  type NudgeReport,
  type PullRequestArmReport,
  type ReapedWorkReport,
  type TitleAlignReport,
} from "./capabilities/types.js";
import type { LocalE2eSnapshot } from "./local-e2e/types.js";
import { createServiceCommandRunner } from "./isolation/isolation-runtime.js";
import { deriveWatchQosObservations, watchQosHostsBySessionId } from "./watch-qos-detectors.js";
import { resolveWatchQosPaths } from "../watch-qos/ledger.js";
import { ciRedObservedAtMs, recordWatchQosObservation } from "../watch-qos/recorder.js";
import {
  ClaudeProcessStatus,
  ReloadAction,
  WatcherRecoveryOutcome,
  WatchEventKind,
  WorkSessionAgent,
  WatchEventSource,
  type ClaudeLoginRecord,
  type CodexSessionRecord,
  type InstallRecord,
  type ProcessTableEntry,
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

/**
 * The real edges: this machine's processes, sessions, `gh`, `claude` and
 * desktop notifications. With `isIsolated` every program goes through the
 * service's allowlist and trimmed environment.
 */
export function createDefaultWatchTickDeps(options: {
  isAutoReloadEnabled: boolean;
  isRecoveryEnabled: boolean;
  isRemoteControlKeptOn: boolean;
  isLimitResumeEnabled: boolean;
  isMcpRecoverEnabled: boolean;
  capabilities?: CapabilityState[];
  isIsolated?: boolean;
  source?: WatchEventSource;
}): WatchTickDeps {
  const paths = resolveWatchPaths();
  const runCommand = options.isIsolated ? createServiceCommandRunner(defaultCommandRunner, paths, process.env, options.source) : defaultCommandRunner;
  return {
    nowMs: Date.now(),
    platform: process.platform,
    paths: paths,
    runCommand: runCommand,
    notify: createDesktopNotifier(process.platform, runCommand),
    isAutoReloadEnabled: options.isAutoReloadEnabled,
    isRecoveryEnabled: options.isRecoveryEnabled,
    isRemoteControlKeptOn: options.isRemoteControlKeptOn,
    isLimitResumeEnabled: options.isLimitResumeEnabled,
    isMcpRecoverEnabled: options.isMcpRecoverEnabled,
    launchServiceLoop: createServiceLoopLauncher(process.platform, runCommand),
    ...(options.capabilities === undefined ? {} : { capabilities: options.capabilities }),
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
  processTable: ProcessTableEntry[] | null;
  processes: TrackedProcess[] | null;
  claudeSessions: WorkSession[] | null;
  sessions: WorkSession[];
  codexRecords: CodexSessionRecord[];
} {
  const table = readProcessTable(deps.platform, deps.runCommand, deps.nowMs);
  const processes = table ? classifyTrackedProcesses(table, deps.platform) : null;
  const listedSessions = readClaudeSessions(deps.runCommand, deps.paths.claudeSessionRegistryDir);
  const claudeSessions =
    listedSessions && table && processes ? stampSessionLoads(listedSessions, table, processes, installs, deps.nowMs) : listedSessions;
  const codexRecords = listCodexSessions(deps.paths.codexSessionsDir, deps.nowMs);
  const sessions = [...(claudeSessions ?? []), ...activeCodexSessionsOf(codexRecords, deps.nowMs)];
  return { processTable: table, processes: processes, claudeSessions: claudeSessions, sessions: sessions, codexRecords: codexRecords };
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
  return { report: report, pendingReload: advancePendingReload(record, report), events: restartEventsOf(report, at) };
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
    events: restartEventsOf(executed, at, "restarted to reconnect Remote Control"),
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
    events: restartEventsOf(executed, at, "restarted to reconnect the Muggle MCP server"),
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
  return createSessionNamePinner(deps.paths, claudeSessions);
}

function resumeDepsOf(deps: WatchTickDeps, claudeSessions: WorkSession[] | null): RecoveryExecutionDeps {
  return {
    runCommand: deps.runCommand,
    platform: deps.platform,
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
  isUsageLimitInForce: boolean,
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
    isUsageLimitInForce,
    maxContinues,
  );
  const executed = executeLimitResumes(planned, attemptsBySession, resumeDepsOf(deps, claudeSessions));
  return { report: { decisions: executed.decisions }, attemptsBySession: executed.attemptsBySession, events: executed.events };
}

// Claude's own cache and the status line can each be missing or stale; the later reset wins.
function claudeLimitResetsAtMs(deps: WatchTickDeps, claudeLogin: ClaudeLoginRecord | undefined, accountUsage: AccountUsage[]): number | undefined {
  const signedInUsage = accountUsage.find((usage) => usage.agent === WorkSessionAgent.Claude && usage.accountId === claudeLogin?.accountUuid);
  const resetTimesMs = [
    claudeUsageLimitResetsAtMs(deps.paths.claudeGlobalConfigFile, deps.nowMs),
    signedInUsage === undefined ? undefined : limitResetsAtMs(signedInUsage),
  ].filter((resetsAtMs) => resetsAtMs !== undefined);
  return resetTimesMs.length === 0 ? undefined : Math.max(...resetTimesMs);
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

// Where each owner's open pull requests stand, so a pushed commit counts as progress.
function openPullRequestHeadsBySession(assessments: WatchSlotAssessment[]): Map<string, string> {
  const headsBySession = new Map<string, string[]>();
  for (const { ownerSessionId, live } of assessments) {
    if (ownerSessionId === undefined || live?.headSha === undefined) continue;
    headsBySession.set(ownerSessionId, [...(headsBySession.get(ownerSessionId) ?? []), live.headSha]);
  }
  return new Map([...headsBySession].map(([sessionId, heads]) => [sessionId, heads.sort().join("+")]));
}

function runTickUnlocked(deps: WatchTickDeps): WatchSnapshot {
  const at = new Date(deps.nowMs).toISOString();
  const installs = readInstallHistory(deps.paths.muggleInstallLogFile);
  const { processTable, processes, claudeSessions, sessions, codexRecords } = observeSessions(deps, installs);
  const switches = capabilitySwitchesOf(deps.capabilities ?? []);
  const keptDownSessions = readKeepDownList(deps.paths.watchDir);
  const freeMemoryBytes = (deps.readFreeMemoryBytes ?? freemem)();
  const isListingNeeded = switches[WatchCapability.RestoreSessions] || switches[WatchCapability.ArmOpenPullRequests] ||
    switches[WatchCapability.RestartReapedWork] ||
    switches[WatchCapability.NudgeSessions];
  // Ended background sessions appear only in the full listing; the restore, arm and reaped-work passes need them.
  const allClaudeSessions = isListingNeeded ? readClaudeSessions(deps.runCommand, deps.paths.claudeSessionRegistryDir, true) : null;
  const edges: CapabilityPassEdges = {
    deps: deps,
    at: at,
    freeMemoryBytes: freeMemoryBytes,
    canRestartIn: canRestartVia(deps),
    pinSessionName: pinSessionNameVia(deps, claudeSessions),
    resumeDeps: resumeDepsOf(deps, claudeSessions),
  };
  // Without Claude's listing no owner can be judged ended, which is what keeps
  // recovery from resuming a session that is in fact still running. A listed
  // session with no process behind it has ended all the same.
  const runningSessions = sessions.filter(hasLiveProcess);
  const activeSessionIds = claudeSessions === null ? null : new Set(runningSessions.map((session) => session.sessionId));
  const slots = readOpenWatchSlots(deps.paths.slotsDir);
  // A quiet Codex owner can be older than the active-session window. Match
  // legacy owner.json files by full rollout id, even on a Codex-only machine.
  const codexOwners = new Map(codexRecords.map((record) => [record.sessionId, record]));
  for (const slot of slots) {
    if (slot.ownerSessionId && codexOwners.has(slot.ownerSessionId)) slot.ownerAgent ??= WorkSessionAgent.Codex;
  }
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

  const allAssessments = assessWatchSlots(slots, processes, activeSessionIds, liveStatusesByUrl, deps.nowMs, idleSinceBySessionId(runningSessions), codexOwners);
  const closeOut = closeOutTerminalSlots(allAssessments, deps, at);
  const assessments = allAssessments.filter((assessment) => !closeOut.closedOutSlugs.includes(assessment.slug));
  const findings = deriveWatchFindings(assessments, processes ?? [], isPollingDisabled);
  const observedLogin = readClaudeLogin(deps.paths.claudeGlobalConfigFile, deps.paths.claudeCredentialsFile);
  const claudeLogin = advanceClaudeLogin(state.claudeLogin, observedLogin, deps.nowMs);
  const previousRegister = readRegister(deps.paths.watchDir);
  const accountUsage = readAccountUsage({
    claudeUsageFile: join(deps.paths.watchDir, CLAUDE_USAGE_FILE),
    claudeLogin: claudeLogin,
    claudeSessions: claudeSessions ?? [],
    codexRecords: codexRecords,
    previous: previousRegister.accountUsage,
    nowMs: deps.nowMs,
  });
  const usageLimitResetsAtMs = claudeLimitResetsAtMs(deps, claudeLogin, accountUsage);
  const register = observeRegister({
    paths: deps.paths,
    claudeSessions: claudeSessions,
    codexRecords: codexRecords,
    processTable: processTable,
    assessments: assessments,
    keptDownSessions: keptDownSessions,
    previous: { ...previousRegister, accountUsage: accountUsage },
    nowMs: deps.nowMs,
  });
  const capabilityEvents: WatchEvent[] = releaseReturnedSessions(deps.paths.watchDir, register.entries, at);
  const headShaBySessionId = openPullRequestHeadsBySession(assessments);
  let nudgesBySession = state.nudgesBySession ?? {};
  if (switches[WatchCapability.NudgeSessions]) findings.push(...stalledSessionFindings(register.entries, nudgesBySession, headShaBySessionId, deps.nowMs));

  let localE2e: LocalE2eSnapshot | undefined;
  let localE2eState = state.localE2e;
  if (switches[WatchCapability.MonitorLocalE2e]) {
    const pass = runLocalE2eMonitorPass(edges, allClaudeSessions ?? sessions, processTable, state.localE2e);
    localE2e = pass.report;
    localE2eState = pass.record;
    findings.push(...pass.findings);
    capabilityEvents.push(...pass.events);
  }

  let armPullRequests: PullRequestArmReport | undefined;
  let pullRequestOwnersByUrl = state.pullRequestOwnersByUrl ?? {};
  if (switches[WatchCapability.ArmOpenPullRequests]) {
    const pass = runArmPullRequestsPass(edges, allClaudeSessions ?? claudeSessions ?? [], new Set(slotPrs.map((pr) => pr.url)), pullRequestOwnersByUrl);
    armPullRequests = pass.report;
    pullRequestOwnersByUrl = pass.record;
    findings.push(...pass.findings);
    capabilityEvents.push(...pass.events);
  }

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
    ...capabilityEvents,
  ];

  let recoveries: WatcherRecovery[] = [];
  let serviceArms: ServiceArm[] = [];
  let recoveryAttemptsByOwner = state.recoveryAttemptsByOwner;
  if (deps.isRecoveryEnabled) {
    const sessionsById = new Map(runningSessions.map((session) => [session.sessionId, session]));
    for (const [id, record] of codexOwners) sessionsById.set(id, record);
    const limitedCodexAccounts = new Set(accountUsage
      .filter((usage) => usage.agent === WorkSessionAgent.Codex && isAtLimit(usage))
      .map((usage) => usage.accountId));
    const planned = planWatcherRecoveries(
      assessments,
      recoveryAttemptsByOwner,
      deps.nowMs,
      isPollingDisabled,
      sessionsById,
      usageLimitResetsAtMs !== undefined,
      new Set(codexRecords.filter((record) => limitedCodexAccounts.has(record.accountId)).map((record) => record.sessionId)),
    );
    const executed = executeWatcherRecoveries(planned, recoveryAttemptsByOwner, { ...resumeDepsOf(deps, claudeSessions), codexOwners });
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
      usageLimitResetsAtMs !== undefined,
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
  let resumesThisTick = restartedSessionIds.size;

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

  let remoteControlRestartsBySession = state.remoteControlRestartsBySession ?? {};
  let remoteControl: ReconnectReport | undefined;
  const memoryShortfall = memoryShortfallOf(freeMemoryBytes);
  const isRelinkOn = deps.capabilities === undefined || switches[WatchCapability.RelinkRemoteControl];
  const restartableSessions = (claudeSessions ?? []).filter((session) => !isKeptDown(keptDownSessions, session));
  // Remote Control needs a claude.ai login; without one read this tick there is no account to link under.
  if (
    deps.isRemoteControlKeptOn &&
    isRelinkOn &&
    claudeSessions !== null &&
    claudeLogin !== undefined &&
    observedLogin.accountUuid !== undefined &&
    isRemoteControlAtStartup(deps.paths.claudeSettingsFile)
  ) {
    const pass = runRemoteControlPass(
      claudeLogin,
      restartableSessions.filter((session) => !restartedSessionIds.has(session.sessionId)),
      remoteControlRestartsBySession,
      memoryShortfall === undefined ? Math.max(0, MAX_RESPAWNS_PER_TICK - respawnsThisTick) : 0,
      deps,
      at,
    );
    remoteControl = pass.report;
    remoteControlRestartsBySession = pass.restartsBySession;
    events.push(...pass.events);
    for (const sessionId of [...remoteControl.respawnedSessionIds, ...remoteControl.failedSessionIds]) restartedSessionIds.add(sessionId);
    respawnsThisTick += remoteControl.respawnedSessionIds.length + remoteControl.failedSessionIds.length;
  }

  let restoreSessions: ReloadReport | undefined;
  let restoreRestartsBySession = state.restoreRestartsBySession ?? {};
  if (switches[WatchCapability.RestoreSessions] && allClaudeSessions !== null) {
    const pass = runRestoreSessionsPass(
      edges,
      allClaudeSessions.filter((session) => !restartedSessionIds.has(session.sessionId)),
      keptDownSessions,
      restoreRestartsBySession,
      Math.max(0, MAX_RESPAWNS_PER_TICK - respawnsThisTick),
    );
    restoreSessions = pass.report;
    restoreRestartsBySession = pass.record;
    events.push(...pass.events);
    for (const sessionId of [...restoreSessions.respawnedSessionIds, ...restoreSessions.failedSessionIds]) restartedSessionIds.add(sessionId);
    respawnsThisTick += restoreSessions.respawnedSessionIds.length + restoreSessions.failedSessionIds.length;
  }

  let alignTitles: TitleAlignReport | undefined;
  let titleAlignAttemptsBySession = state.titleAlignAttemptsBySession ?? {};
  if (switches[WatchCapability.AlignTitles] && claudeSessions !== null) {
    const pass = runAlignTitlesPass(
      edges,
      restartableSessions.filter((session) => !restartedSessionIds.has(session.sessionId)),
      titleAlignAttemptsBySession,
      Math.max(0, MAX_RESPAWNS_PER_TICK - respawnsThisTick),
    );
    alignTitles = pass.report;
    titleAlignAttemptsBySession = pass.record;
    events.push(...pass.events);
    for (const sessionId of [...alignTitles.respawnedSessionIds, ...alignTitles.failedSessionIds]) restartedSessionIds.add(sessionId);
  }

  let reapedWork: ReapedWorkReport | undefined;
  let reapedWorkWakesBySession = state.reapedWorkWakesBySession ?? {};
  const wakeableSessions = allClaudeSessions ?? claudeSessions;
  if (switches[WatchCapability.RestartReapedWork] && wakeableSessions !== null) {
    const pass = runRestartReapedWorkPass(
      edges,
      wakeableSessions.filter((session) => !restartedSessionIds.has(session.sessionId) && !isKeptDown(keptDownSessions, session)),
      reapedWorkWakesBySession,
      Math.max(0, MAX_RESUMES_PER_TICK - resumesThisTick),
    );
    reapedWork = pass.report;
    reapedWorkWakesBySession = pass.record;
    events.push(...pass.events);
    for (const decision of pass.report.decisions) {
      if (decision.outcome === undefined) continue;
      restartedSessionIds.add(decision.sessionId);
      resumesThisTick++;
    }
  }

  // Last, so a session another pass has just restarted or woken is not stopped again for a nudge.
  let nudges: NudgeReport | undefined;
  if (switches[WatchCapability.NudgeSessions] && allClaudeSessions !== null) {
    const pass = runNudgeSessionsPass(
      edges,
      register.entries,
      restartedSessionIds,
      nudgesBySession,
      {
        nowMs: deps.nowMs,
        sessions: allClaudeSessions,
        keptDownSessions: keptDownSessions,
        freeMemoryBytes: freeMemoryBytes,
        signedInAccountId: claudeLogin?.accountUuid,
        isUsageLimitInForce: usageLimitResetsAtMs !== undefined,
        headShaBySessionId: headShaBySessionId,
        maxNudges: Math.max(0, MAX_RESUMES_PER_TICK - resumesThisTick),
      },
    );
    nudges = pass.report;
    nudgesBySession = pass.record;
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
    restoreRestartsBySession: restoreRestartsBySession,
    titleAlignAttemptsBySession: titleAlignAttemptsBySession,
    reapedWorkWakesBySession: reapedWorkWakesBySession,
    nudgesBySession: nudgesBySession,
    pullRequestOwnersByUrl: pullRequestOwnersByUrl,
    ...(localE2eState === undefined ? {} : { localE2e: localE2eState }),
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
    capabilities: deps.capabilities ?? [],
    freeMemoryBytes: freeMemoryBytes,
    restoreSessions: restoreSessions,
    alignTitles: alignTitles,
    armPullRequests: armPullRequests,
    reapedWork: reapedWork,
    nudges: nudges,
    localE2e: localE2e,
    keptDownSessions: keptDownSessions,
  };
  writeRegister(deps.paths.watchDir, register);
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
