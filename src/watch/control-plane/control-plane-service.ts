import { PreferenceValue } from "../../../packages/mcps/src/shared/preferences-types.js";
import { createPullRequestArmer } from "../capabilities/capability-passes.js";
import { resolveCapabilityStates } from "../capabilities/capability-switches.js";
import { CAPABILITY_PREFERENCE_KEYS } from "../capabilities/constants.js";
import { executePullRequestArms } from "../capabilities/arm-pull-requests.js";
import { holdSession, isKeptDown, readKeepDownList, releaseSession } from "../capabilities/keep-down-list.js";
import { memoryShortfallOf } from "../capabilities/memory-gate.js";
import { PullRequestArmAction, type WatchCapability } from "../capabilities/types.js";
import { readClaudeJobSummaries } from "../claude-jobs.js";
import { buildIsolationAudit } from "../isolation/isolation-audit.js";
import { appendWatchEvents, readRecentWatchEvents, readWatchLedgerState, readWatchSnapshot } from "../ledger.js";
import { createParticipantSessionResolver } from "../local-e2e/participant-sessions.js";
import { observeLocalE2e } from "../local-e2e/local-e2e-monitor.js";
import { readLocalE2eSources } from "../local-e2e/local-e2e-sources.js";
import type { LocalE2eSnapshot } from "../local-e2e/types.js";
import { readRegister } from "../register/register-store.js";
import { executeReloadFanOut } from "../reload-plugins.js";
import { restartDecisionOf, restartEventsOf } from "../restart-plan.js";
import { createSessionNamePinner } from "../session-name-pinner.js";
import { hasLiveProcess, isTurnOver } from "../session-liveness.js";
import {
  ClaudeProcessStatus,
  ClaudeSessionKind,
  ReloadAction,
  WatchEventKind,
  WatchEventSource,
  WatchServiceInstallOutcome,
  WorkSessionAgent,
  type WatchEvent,
  type WatchSchedulerKind,
  type WatchSnapshot,
  type WorkSession,
} from "../types.js";
import { canRestartSessionIn } from "../workspace-trust.js";
import { CONTROL_PLANE_EVENT_LIMIT } from "./constants.js";
import {
  PullRequestWatchState,
  SessionActivity,
  type ActionResult,
  type ControlPlaneDeps,
  type ControlPlaneOverview,
  type PullRequestRow,
  type ServiceView,
  type SessionRow,
} from "./types.js";

let isTickRunning = false;

function logGuiEvent(deps: ControlPlaneDeps, kind: WatchEventKind, subject: string, message: string): void {
  appendWatchEvents(deps.paths.watchDir, [
    { at: new Date(deps.nowMs()).toISOString(), kind: kind, subject: subject, message: message, source: WatchEventSource.Gui },
  ]);
}

function refused(message: string): ActionResult {
  return { isDone: false, message: message };
}

/** The service panel: whether the scheduled task is installed and when it last ran. */
export function readServiceView(deps: ControlPlaneDeps, snapshot: WatchSnapshot | null, scheduler: WatchSchedulerKind | undefined): ServiceView {
  return {
    platform: deps.platform,
    ...(scheduler === undefined ? {} : { scheduler: scheduler }),
    isInstalled: scheduler !== undefined,
    ...(snapshot === null ? {} : { lastTickAt: snapshot.takenAt }),
    ...(snapshot?.installedVersion === undefined ? {} : { installedVersion: snapshot.installedVersion }),
    freeMemoryBytes: deps.readFreeMemoryBytes(),
  };
}

/** Install or refresh the scheduled task, as `muggle watch install` does. */
export function installServiceAction(deps: ControlPlaneDeps): ActionResult {
  const report = deps.installService();
  const isDone = report.outcome === WatchServiceInstallOutcome.Installed || report.outcome === WatchServiceInstallOutcome.Refreshed;
  logGuiEvent(deps, WatchEventKind.ServiceInstalled, "muggle watch service", `${report.outcome}: ${report.detail}`);
  return { isDone: isDone, message: `${report.outcome}${report.detail ? ` — ${report.detail}` : ""}` };
}

/** Remove the scheduled task, keeping the ledger; refused unless the page confirmed it. */
export function uninstallServiceAction(deps: ControlPlaneDeps, isConfirmed: boolean): ActionResult {
  if (!isConfirmed) return refused("uninstall needs confirmation");
  const report = deps.uninstallService();
  logGuiEvent(deps, WatchEventKind.ServiceRemoved, "muggle watch service", `${report.outcome}: ${report.detail}`);
  return { isDone: report.outcome === WatchServiceInstallOutcome.Removed, message: `${report.outcome}${report.detail ? ` — ${report.detail}` : ""}` };
}

/** Switch one capability by writing its preference, the same key `muggle-preferences` writes. */
export function switchCapabilityAction(deps: ControlPlaneDeps, capability: WatchCapability, resultingValue: PreferenceValue): ActionResult {
  const preferenceKey = CAPABILITY_PREFERENCE_KEYS[capability];
  const previousValue = deps.readPreferences()[preferenceKey];
  deps.writePreference(preferenceKey, resultingValue);
  logGuiEvent(deps, WatchEventKind.CapabilitySwitched, preferenceKey, `${previousValue} -> ${resultingValue}`);
  return {
    isDone: true,
    message: `${preferenceKey}: ${previousValue} -> ${resultingValue}`,
    switched: { capability: capability, preferenceKey: preferenceKey, previousValue: previousValue, resultingValue: resultingValue },
  };
}

/** What a session is doing: offline, mid-turn, between turns with a background command, or idle. */
export function sessionActivityOf(session: WorkSession): SessionActivity {
  if (!hasLiveProcess(session)) return SessionActivity.Offline;
  if (!isTurnOver(session)) return SessionActivity.Busy;
  return session.processStatus === ClaudeProcessStatus.Shell ? SessionActivity.Running : SessionActivity.Idle;
}

function latestRestartAt(restartRecords: Array<Record<string, string[]> | undefined>, sessionId: string): string | undefined {
  const restarts = restartRecords.flatMap((record) => record?.[sessionId] ?? []).sort();
  return restarts[restarts.length - 1];
}

/** The sessions panel, from the last tick's snapshot, the ledger and the register. */
export function readSessionRows(deps: ControlPlaneDeps, snapshot: WatchSnapshot | null): SessionRow[] {
  const keepDownList = readKeepDownList(deps.paths.watchDir);
  const state = readWatchLedgerState(deps.paths.watchDir);
  const titleBySessionId = new Map((snapshot?.alignTitles?.titles ?? []).map((title) => [title.sessionId, title]));
  const registerEntryBySessionId = new Map(readRegister(deps.paths.watchDir).entries.map((entry) => [entry.sessionId, entry]));
  const restartRecords = [
    state.remoteControlRestartsBySession,
    state.mcpRecoverRestartsBySession,
    state.restoreRestartsBySession,
    state.titleAlignAttemptsBySession,
  ];
  return (snapshot?.sessions ?? [])
    .filter((session) => session.agent === WorkSessionAgent.Claude)
    .map((session) => {
      const title = titleBySessionId.get(session.sessionId);
      const lastRestartAt = latestRestartAt(restartRecords, session.sessionId);
      const registerEntry = registerEntryBySessionId.get(session.sessionId);
      return {
        sessionId: session.sessionId,
        ...(session.shortId === undefined ? {} : { shortId: session.shortId }),
        ...(session.name === undefined ? {} : { name: session.name }),
        activity: sessionActivityOf(session),
        isBackground: session.kind === ClaudeSessionKind.Background,
        isRemoteControlLinked: session.remoteControlSessionId !== undefined,
        ...(title === undefined ? {} : { isTitleMatching: title.isMatching }),
        ...(lastRestartAt === undefined ? {} : { lastRestartAt: lastRestartAt }),
        isKeptDown: isKeptDown(keepDownList, session),
        ...(registerEntry === undefined ? {} : { health: registerEntry.health, healthReason: registerEntry.healthReason }),
      };
    });
}

/**
 * Restart one session now through the same safe path the tick uses: a
 * background session only, between turns only, never one the user keeps
 * down, only with free memory, and only where Claude confirms it will bring
 * the session back. Busy sessions are refused, never interrupted.
 */
export function restartSessionAction(deps: ControlPlaneDeps, sessionRef: string): ActionResult {
  const sessions = deps.readSessions();
  if (sessions === null) return refused("could not list Claude sessions");
  const session = sessions.find((candidate) => candidate.sessionId === sessionRef || candidate.shortId === sessionRef);
  if (session === undefined) return refused(`no Claude session ${sessionRef}`);
  if (session.kind !== ClaudeSessionKind.Background || session.shortId === undefined) return refused("a terminal session; restart it there");
  if (isKeptDown(readKeepDownList(deps.paths.watchDir), session)) return refused("on the keep-down list; release it first");
  if (sessionActivityOf(session) === SessionActivity.Busy) return refused("busy: a turn is in flight");
  const memoryShortfall = memoryShortfallOf(deps.readFreeMemoryBytes());
  if (memoryShortfall !== undefined) return refused(memoryShortfall);
  const report = executeReloadFanOut(
    [restartDecisionOf(session, ReloadAction.Respawn, "restart requested in muggle watch ui")],
    deps.runCommand,
    (cwd) => canRestartSessionIn(cwd, deps.runCommand),
    createSessionNamePinner(deps.paths, sessions),
  );
  const at = new Date(deps.nowMs()).toISOString();
  const restartEvents = restartEventsOf(report, at, "restart requested in muggle watch ui").map((event): WatchEvent => ({ ...event, source: WatchEventSource.Gui }));
  appendWatchEvents(deps.paths.watchDir, [
    { at: at, kind: WatchEventKind.RestartRequested, subject: `session ${session.name ?? session.shortId}`, source: WatchEventSource.Gui },
    ...restartEvents,
  ]);
  if (report.respawnedSessionIds.length > 0) return { isDone: true, message: `restarted ${session.name ?? session.shortId}` };
  if (report.untrustedSessionIds.length > 0) return refused(`${session.cwd ?? "its workspace"} refuses a background restart`);
  return refused("claude respawn failed");
}

/** Put a session on the keep-down list, or take it off. */
export function setKeptDownAction(deps: ControlPlaneDeps, sessionRef: string, isKeptDownNow: boolean): ActionResult {
  const isChanged = isKeptDownNow
    ? holdSession(deps.paths.watchDir, sessionRef, WatchEventSource.Gui, new Date(deps.nowMs()))
    : releaseSession(deps.paths.watchDir, sessionRef);
  if (!isChanged) return refused(isKeptDownNow ? `${sessionRef} was on the keep-down list already` : `${sessionRef} was not on the keep-down list`);
  logGuiEvent(deps, isKeptDownNow ? WatchEventKind.SessionHeld : WatchEventKind.SessionReleased, `session ${sessionRef}`, isKeptDownNow ? "kept down" : "released");
  return { isDone: true, message: `${sessionRef} ${isKeptDownNow ? "kept down" : "released"}` };
}

/** The pull requests panel: every PR a slot watches, then every one the last arm pass found unwatched. */
export function readPullRequestRows(snapshot: WatchSnapshot | null): PullRequestRow[] {
  const watched: PullRequestRow[] = (snapshot?.slots ?? []).map((slot) => ({
    repo: slot.pr.repo,
    number: slot.pr.number,
    url: slot.pr.url,
    watchState: PullRequestWatchState.Watched,
    ...(slot.ownerSessionId === undefined ? {} : { ownerSessionId: slot.ownerSessionId }),
    isArmable: false,
  }));
  const unwatched: PullRequestRow[] = (snapshot?.armPullRequests?.decisions ?? []).map((decision) => ({
    repo: decision.repo,
    number: decision.number,
    url: decision.url,
    watchState: PullRequestWatchState.Unwatched,
    ...(decision.ownerSessionId === undefined ? {} : { ownerSessionId: decision.ownerSessionId }),
    armAction: decision.action,
    reason: decision.reason,
    isArmable: decision.ownerSessionId !== undefined && decision.action !== PullRequestArmAction.Armed,
  }));
  return [...watched, ...unwatched];
}

/** Arm one unwatched pull request under the owner the last arm pass found for it; an owner is never guessed. */
export function armPullRequestAction(deps: ControlPlaneDeps, url: string): ActionResult {
  const snapshot = readWatchSnapshot(deps.paths.watchDir);
  const decision = snapshot?.armPullRequests?.decisions.find((candidate) => candidate.url === url);
  if (decision === undefined) return refused("not an unwatched pull request the last pass listed");
  if (decision.ownerSessionId === undefined) return refused("no session owns it; arm it from the session that does");
  const at = new Date(deps.nowMs()).toISOString();
  const executed = executePullRequestArms(
    [{ ...decision, action: PullRequestArmAction.Armed }],
    createPullRequestArmer(deps.paths.slotsDir, deps.runCommand, deps.launchServiceLoop, new Date(deps.nowMs())),
    at,
    WatchEventSource.Gui,
  );
  appendWatchEvents(deps.paths.watchDir, executed.events);
  const outcome = executed.decisions[0];
  return outcome.action === PullRequestArmAction.Armed
    ? { isDone: true, message: `armed ${decision.repo}#${decision.number} under ${decision.ownerSessionId.slice(0, 8)}` }
    : refused(outcome.reason);
}

/** The local E2E slot as it is now, read without writing the ledger; the tick logs its transitions. */
export function readLocalE2eView(deps: ControlPlaneDeps, snapshot: WatchSnapshot | null): LocalE2eSnapshot {
  const sessions = snapshot?.sessions ?? [];
  const resolveSession = createParticipantSessionResolver(sessions, null, readClaudeJobSummaries(deps.paths.claudeJobsDir));
  return observeLocalE2e(readLocalE2eSources(deps.paths.muggleDataDir), deps.nowMs(), resolveSession, () => true);
}

/** Run one watch pass now; refused while one this control plane started is still running. */
export function runTickAction(deps: ControlPlaneDeps): ActionResult {
  if (isTickRunning) return refused("a pass is running already");
  isTickRunning = true;
  try {
    logGuiEvent(deps, WatchEventKind.TickRequested, "muggle watch tick", "requested in muggle watch ui");
    const snapshot = deps.runTick();
    return { isDone: true, message: `pass done: ${snapshot.sessions.length} sessions, ${snapshot.findings.length} findings` };
  } catch (error) {
    return refused(error instanceof Error ? error.message : String(error));
  } finally {
    isTickRunning = false;
  }
}

/** Everything the page shows, read in one call. */
export function readControlPlaneOverview(deps: ControlPlaneDeps, eventKind?: WatchEventKind): ControlPlaneOverview {
  const snapshot = readWatchSnapshot(deps.paths.watchDir);
  const capabilities = resolveCapabilityStates(deps.readPreferences());
  const scheduler = deps.findInstalledScheduler();
  const allEvents = readRecentWatchEvents(deps.paths.watchDir, CONTROL_PLANE_EVENT_LIMIT * 5);
  const events = (eventKind === undefined ? allEvents : allEvents.filter((event) => event.kind === eventKind)).slice(-CONTROL_PLANE_EVENT_LIMIT);
  return {
    mode: deps.mode,
    service: readServiceView(deps, snapshot, scheduler),
    capabilities: capabilities,
    sessions: readSessionRows(deps, snapshot),
    pullRequests: readPullRequestRows(snapshot),
    localE2e: readLocalE2eView(deps, snapshot),
    audit: buildIsolationAudit(deps.platform, scheduler, deps.roots, deps.paths.watchDir),
    events: events,
    eventKinds: [...new Set(allEvents.map((event) => event.kind))].sort(),
    isTickRunning: isTickRunning,
  };
}

/** The preference values a capability switch accepts. */
export function isSwitchValue(candidate: unknown): candidate is PreferenceValue {
  return candidate === PreferenceValue.Always || candidate === PreferenceValue.Ask || candidate === PreferenceValue.Never;
}
