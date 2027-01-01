import { hasLiveProcess } from "../session-liveness.js";
import { ClaudeJobState, ClaudeProcessStatus, ClaudeTurnStatus, WorkSessionAgent, type ClaudeJobActivity, type ProcessTableEntry, type WorkSession } from "../types.js";
import type { SessionFactsEntry, SessionWatcher, TranscriptFacts } from "./types.js";

/**
 * Memory held by a process and everything under it.
 *
 * @returns Undefined when the process is not in the table or none of the tree was measured.
 */
export function processTreeMemoryBytes(table: ProcessTableEntry[], rootPid: number): number | undefined {
  const childrenByParent = new Map<number, ProcessTableEntry[]>();
  for (const entry of table) childrenByParent.set(entry.parentPid, [...(childrenByParent.get(entry.parentPid) ?? []), entry]);
  const pending = table.filter((entry) => entry.pid === rootPid);
  const visitedPids = new Set<number>();
  let totalBytes: number | undefined;
  for (let entry = pending.pop(); entry !== undefined; entry = pending.pop()) {
    if (visitedPids.has(entry.pid)) continue;
    visitedPids.add(entry.pid);
    if (entry.memoryBytes !== undefined) totalBytes = (totalBytes ?? 0) + entry.memoryBytes;
    pending.push(...(childrenByParent.get(entry.pid) ?? []));
  }
  return totalBytes;
}

/** One session's facts, joined from everything the tick knows about it. */
export function buildSessionEntry(
  session: WorkSession,
  facts: {
    activity?: ClaudeJobActivity;
    transcript?: TranscriptFacts;
    accountId?: string;
    watchers: SessionWatcher[];
    memoryBytes?: number;
    /** Whether parking, rather than the user, keeps it down. */
    isHeldAsParked: boolean;
  },
): SessionFactsEntry {
  const { activity, transcript } = facts;
  const isClaude = session.agent === WorkSessionAgent.Claude;
  // The listing calls a finished turn with a background command still running busy; only the registry tells them apart.
  const isTurnOverWithWorkRunning = session.processStatus === ClaudeProcessStatus.Shell;
  // The listing calls a job working until Claude has judged what it is doing; only its record shows that it has not.
  const isUnclassified = session.jobState === ClaudeJobState.Working && activity !== undefined && activity.declaredState === undefined;
  const isInMemory = isClaude ? hasLiveProcess(session) : undefined;
  return {
    agent: session.agent,
    sessionId: session.sessionId,
    shortId: session.shortId,
    name: session.name ?? activity?.name,
    cwd: session.cwd ?? activity?.cwd,
    branch: activity?.branch,
    accountId: facts.accountId ?? activity?.accountId,
    lastTurnAtMs: transcript?.lastTurnAtMs,
    isInMemory: isInMemory,
    memoryBytes: facts.memoryBytes,
    turnStatus: isTurnOverWithWorkRunning ? ClaudeTurnStatus.Idle : session.turnStatus,
    backgroundTaskCount: isTurnOverWithWorkRunning ? Math.max(1, activity?.backgroundTaskCount ?? 0) : activity?.backgroundTaskCount,
    isSelfWaking: activity?.isSelfWaking,
    isRemoteControlLinked: isClaude ? session.remoteControlSessionId !== undefined : undefined,
    watchers: facts.watchers,
    transcriptPath: transcript?.path,
    transcriptBytes: transcript?.sizeBytes,
    declaredState: isUnclassified ? undefined : (session.jobState ?? activity?.declaredState),
    nextStep: activity?.nextStep,
    loadedVersion: session.loadedVersion,
    isParked: facts.isHeldAsParked && isInMemory === false,
  };
}
