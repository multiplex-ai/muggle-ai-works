import { findReapedWorkEpisode } from "../../guardrails/reapedWork.js";
import { isSessionWorkingFolderPresent } from "../../service-isolation/child-process-policy.js";
import type { ReapedWorkEpisode } from "../../guardrails/types.js";
import { readClaudeJobSummaries } from "../claude-jobs.js";
import { readClaudeSessions } from "../claude-sessions.js";
import {
  appendCustomTitleEntry,
  findClaudeSessionCwd,
  findFirstTranscriptMentionAtMs,
  readLastTurnAtMs,
  readLatestTranscriptTitle,
  readTranscriptTail,
} from "../claude-transcripts.js";
import { WATCH_FINDING_SEVERITY, WATCH_REGISTRATION_SOURCE_SERVICE } from "../constants.js";
import { createParticipantSessionResolver } from "../local-e2e/participant-sessions.js";
import { localE2eFindings, localE2eTransitions, observeLocalE2e } from "../local-e2e/local-e2e-monitor.js";
import { readLocalE2eSources } from "../local-e2e/local-e2e-sources.js";
import type { LocalE2eLedgerState, LocalE2eSnapshot } from "../local-e2e/types.js";
import type { SessionRegisterEntry } from "../register/types.js";
import { executeReloadFanOut } from "../reload-plugins.js";
import { recordRestartAttempts, restartEventsOf } from "../restart-plan.js";
import { hasLiveProcess, isTurnOver } from "../session-liveness.js";
import { readStoppedSlotPullRequestUrls, seedPullRequestSlot, writeSlotRegistration } from "../watch-slots.js";
import {
  ClaudeJobState,
  ReloadAction,
  WatchEventKind,
  WatchEventSource,
  WatchFindingCode,
  type CommandRunner,
  type ProcessTableEntry,
  type ReloadReport,
  type ServiceLoopLauncher,
  type WatchEvent,
  type WatchFinding,
  type WatchTickDeps,
  type WorkSession,
} from "../types.js";
import { planTitleAlignment, observeSessionTitles } from "./align-titles.js";
import { executePullRequestArms, planPullRequestArms, resolvePullRequestOwners } from "./arm-pull-requests.js";
import { listAuthoredOpenPullRequests, readPullRequestBaseBranch } from "./authored-pull-requests.js";
import { OWNER_SEARCH_BYTE_BUDGET, RESTORE_RESTART_WINDOW_MS, TITLE_ALIGN_ATTEMPT_WINDOW_MS } from "./constants.js";
import { executeNudges, planNudges } from "./nudge-sessions.js";
import { executeReapedWorkWakes, planReapedWorkWakes } from "./restart-reaped-work.js";
import { planSessionRestores } from "./restore-sessions.js";
import {
  PullRequestArmAction,
  type CapabilityPassEdges,
  type CapabilityPassOutcome,
  type KeptDownSession,
  type NudgeAttempt,
  type NudgePlanContext,
  type NudgeReport,
  type PullRequestArmer,
  type PullRequestArmReport,
  type PullRequestOwnerRecord,
  type ReapedWorkReport,
  type ReapedWorkWakeAttempt,
  type TitleAlignReport,
} from "./types.js";

/**
 * Restore offline background sessions through `claude respawn`, between the
 * keep-down list, the daily cap and the memory gate.
 *
 * @param allSessions - Claude's full listing, ended background sessions included.
 */
export function runRestoreSessionsPass(
  edges: CapabilityPassEdges,
  allSessions: WorkSession[],
  keptDownSessions: KeptDownSession[],
  restartsBySession: Record<string, string[]>,
  maxRestarts: number,
): CapabilityPassOutcome<ReloadReport, Record<string, string[]>> {
  const { deps } = edges;
  const decisions = planSessionRestores(
    allSessions,
    keptDownSessions,
    restartsBySession,
    deps.nowMs,
    maxRestarts,
    edges.freeMemoryBytes,
    isSessionWorkingFolderPresent,
  );
  const executed = executeReloadFanOut(decisions, deps.runCommand, edges.canRestartIn, edges.pinSessionName);
  return {
    report: executed,
    record: recordRestartAttempts(restartsBySession, executed, deps.nowMs, RESTORE_RESTART_WINDOW_MS),
    events: restartEventsOf(executed, edges.at, "restored an offline session"),
    findings: [],
  };
}

/**
 * Record each mismatched session's local name as its title, then restart it
 * between turns so claude.ai shows it. A session whose transcript could not
 * take the entry is not restarted: the restart alone changes nothing.
 */
export function runAlignTitlesPass(
  edges: CapabilityPassEdges,
  claudeSessions: WorkSession[],
  attemptsBySession: Record<string, string[]>,
  maxRestarts: number,
): CapabilityPassOutcome<TitleAlignReport, Record<string, string[]>> {
  const { deps, at } = edges;
  const projectsDir = deps.paths.claudeProjectsDir;
  const titles = observeSessionTitles(claudeSessions, (sessionId) => readLatestTranscriptTitle(projectsDir, sessionId));
  const planned = planTitleAlignment(claudeSessions, titles, attemptsBySession, deps.nowMs, maxRestarts, edges.freeMemoryBytes);
  const titledSessionIds: string[] = [];
  const titleEvents: WatchEvent[] = [];
  const decisions = planned.map((decision) => {
    if (decision.action !== ReloadAction.Respawn) return decision;
    if (decision.name === undefined || !appendCustomTitleEntry(projectsDir, decision.sessionId, decision.name)) {
      return { ...decision, action: ReloadAction.Skip, reason: `${decision.reason} — its transcript could not take the title` };
    }
    titledSessionIds.push(decision.sessionId);
    titleEvents.push({
      at: at,
      kind: WatchEventKind.TitleAligned,
      subject: `session ${decision.name}`,
      message: decision.reason,
      source: WatchEventSource.Tick,
    });
    return decision;
  });
  const executed = executeReloadFanOut(decisions, deps.runCommand, edges.canRestartIn, edges.pinSessionName);
  return {
    report: { ...executed, titles: titles, titledSessionIds: titledSessionIds },
    record: recordRestartAttempts(attemptsBySession, executed, deps.nowMs, TITLE_ALIGN_ATTEMPT_WINDOW_MS),
    events: [...titleEvents, ...restartEventsOf(executed, at, "restarted to align its claude.ai title")],
    findings: [],
  };
}

function unownedFindingOf(decision: { repo: string; number: number; url: string; reason: string }): WatchFinding {
  return {
    key: `${WatchFindingCode.PullRequestUnowned}:${decision.url}`,
    code: WatchFindingCode.PullRequestUnowned,
    severity: WATCH_FINDING_SEVERITY[WatchFindingCode.PullRequestUnowned],
    subject: `${decision.repo}#${decision.number}`,
    message: decision.reason,
  };
}

/**
 * An armer that seeds a slot for the pull request, registers it for recovery,
 * and starts its loop under the owner; it returns why it failed, or undefined once armed.
 */
export function createPullRequestArmer(
  slotsDir: string,
  runCommand: CommandRunner,
  launchServiceLoop: ServiceLoopLauncher,
  now: Date,
): PullRequestArmer {
  return (pr, ownerSessionId) => {
    const slotDir = seedPullRequestSlot(slotsDir, pr);
    if (slotDir === undefined) return "a slot of that name exists already; arm it from its owner";
    const baseBranch = readPullRequestBaseBranch(runCommand, pr.repo, pr.number);
    if (baseBranch === undefined) return "gh could not read its base branch";
    writeSlotRegistration(slotDir, WATCH_REGISTRATION_SOURCE_SERVICE, now);
    return launchServiceLoop(slotDir, pr, baseBranch, ownerSessionId) ? undefined : "its watch loop did not start";
  };
}

/**
 * Arm every open pull request the user authored that no slot watches, under
 * the session that opened or first mentions it. Owners are looked for only
 * for pull requests that would be armed, so a stopped or stale one costs no
 * transcript reads; one without an owner becomes a notice, never a guess.
 *
 * @param sessions - Every Claude session the tick can name, ended ones included.
 */
export function runArmPullRequestsPass(
  edges: CapabilityPassEdges,
  sessions: WorkSession[],
  watchedUrls: Set<string>,
  ownerRecords: Record<string, PullRequestOwnerRecord>,
): CapabilityPassOutcome<PullRequestArmReport, Record<string, PullRequestOwnerRecord>> {
  const { deps, at } = edges;
  const listed = listAuthoredOpenPullRequests(deps.runCommand);
  if (listed === null) return { report: { isListingAvailable: false, decisions: [] }, record: ownerRecords, events: [], findings: [] };
  const stoppedUrls = readStoppedSlotPullRequestUrls(deps.paths.slotsDir);
  const needingOwner = new Set(
    planPullRequestArms(listed, watchedUrls, stoppedUrls, new Map(), deps.nowMs)
      .filter((decision) => decision.action === PullRequestArmAction.NoOwner)
      .map((decision) => decision.url),
  );
  const owners = resolvePullRequestOwners(
    listed.filter((pr) => needingOwner.has(pr.url)),
    readClaudeJobSummaries(deps.paths.claudeJobsDir),
    sessions,
    ownerRecords,
    deps.nowMs,
    (sessionId, url, budget) => findFirstTranscriptMentionAtMs(deps.paths.claudeProjectsDir, sessionId, url, budget),
    { remainingBytes: OWNER_SEARCH_BYTE_BUDGET },
  );
  const planned = planPullRequestArms(listed, watchedUrls, stoppedUrls, owners.ownerByUrl, deps.nowMs);
  const executed = executePullRequestArms(
    planned,
    createPullRequestArmer(deps.paths.slotsDir, deps.runCommand, deps.launchServiceLoop, new Date(deps.nowMs)),
    at,
  );
  return {
    report: { isListingAvailable: true, decisions: executed.decisions },
    record: owners.records,
    events: executed.events,
    findings: executed.decisions.filter((decision) => decision.action === PullRequestArmAction.NoOwner).map(unownedFindingOf),
  };
}

function reapedEpisodesOf(projectsDir: string, sessions: WorkSession[]): Map<string, ReapedWorkEpisode> {
  const episodes = new Map<string, ReapedWorkEpisode>();
  for (const session of sessions) {
    const tail = readTranscriptTail(projectsDir, session.sessionId);
    if (tail === undefined) continue;
    const episode = findReapedWorkEpisode(tail);
    if (episode.unrestartedNotices.length > 0) episodes.set(session.sessionId, episode);
  }
  return episodes;
}

/**
 * Wake each session whose background work the low-memory reaper killed and
 * nothing restarted, once free memory is back, so it restarts that work.
 *
 * @param maxWakes - Wakes this pass may still make, after the tick's other resumes.
 */
export function runRestartReapedWorkPass(
  edges: CapabilityPassEdges,
  sessions: WorkSession[],
  attemptsBySession: Record<string, ReapedWorkWakeAttempt[]>,
  maxWakes: number,
): CapabilityPassOutcome<ReapedWorkReport, Record<string, ReapedWorkWakeAttempt[]>> {
  const { deps } = edges;
  const episodes = reapedEpisodesOf(deps.paths.claudeProjectsDir, sessions);
  const planned = planReapedWorkWakes(sessions, episodes, attemptsBySession, deps.nowMs, edges.freeMemoryBytes, maxWakes);
  const executed = executeReapedWorkWakes(planned, attemptsBySession, edges.resumeDeps);
  return {
    report: { freeMemoryBytes: edges.freeMemoryBytes, decisions: executed.decisions },
    record: executed.attemptsBySession,
    events: executed.events,
    findings: [],
  };
}

// Whether the session still stands exactly as the pass judged it; an unreadable listing counts as not.
function stillSlackingLookupOf(deps: WatchTickDeps, entries: SessionRegisterEntry[]): (sessionId: string) => boolean {
  return (sessionId) => {
    const entry = entries.find((candidate) => candidate.sessionId === sessionId);
    const session = readClaudeSessions(deps.runCommand, deps.paths.claudeSessionRegistryDir, true)?.find((candidate) => candidate.sessionId === sessionId);
    if (entry?.transcriptPath === undefined || session?.jobState !== ClaudeJobState.Working) return false;
    return (!hasLiveProcess(session) || isTurnOver(session)) && readLastTurnAtMs(entry.transcriptPath) === entry.lastTurnAtMs;
  };
}

/**
 * Nudge each session that stopped with work left, in place, within every cap on it.
 *
 * @param restartedSessionIds - Sessions another pass acted on this tick; they wait for the next one.
 */
export function runNudgeSessionsPass(
  edges: CapabilityPassEdges,
  entries: SessionRegisterEntry[],
  restartedSessionIds: ReadonlySet<string>,
  attemptsBySession: Record<string, NudgeAttempt[]>,
  context: Omit<NudgePlanContext, "isFolderPresent">,
): CapabilityPassOutcome<NudgeReport, Record<string, NudgeAttempt[]>> {
  const isFolderPresent = (sessionId: string): boolean => {
    const cwd = findClaudeSessionCwd(edges.deps.paths.claudeProjectsDir, sessionId);
    return cwd !== undefined && cwd !== null && isSessionWorkingFolderPresent(cwd);
  };
  const planned = planNudges(
    entries.filter((entry) => !restartedSessionIds.has(entry.sessionId)),
    attemptsBySession,
    { ...context, isFolderPresent: isFolderPresent },
  );
  const executed = executeNudges(planned, attemptsBySession, entries, edges.resumeDeps, stillSlackingLookupOf(edges.deps, entries));
  return { report: { decisions: executed.decisions }, record: executed.attemptsBySession, events: executed.events, findings: [] };
}

/**
 * Sample the local E2E slot: who holds it, whether anything runs, who waits.
 * Reads the run lock and stack ledger only, and judges a waiter's process by
 * the process table, so nothing here touches a lease or signals a process.
 */
export function runLocalE2eMonitorPass(
  edges: CapabilityPassEdges,
  sessions: WorkSession[],
  processTable: ProcessTableEntry[] | null,
  previous: LocalE2eLedgerState | undefined,
): CapabilityPassOutcome<LocalE2eSnapshot, LocalE2eLedgerState> {
  const { deps, at } = edges;
  const resolveSession = createParticipantSessionResolver(sessions, processTable, readClaudeJobSummaries(deps.paths.claudeJobsDir));
  const livePids = processTable === null ? undefined : new Set(processTable.map((entry) => entry.pid));
  // Without a process table no waiter can be judged gone, so each one counts.
  const snapshot = observeLocalE2e(readLocalE2eSources(deps.paths.muggleDataDir), deps.nowMs, resolveSession, (pid) => livePids?.has(pid) ?? true);
  const transitions = localE2eTransitions(previous, snapshot, at);
  return { report: snapshot, record: transitions.state, events: transitions.events, findings: localE2eFindings(snapshot, deps.nowMs) };
}
