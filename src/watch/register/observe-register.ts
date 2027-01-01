import { statSync } from "../../service-isolation/guarded-fs.js";
import { isKeptDown } from "../capabilities/keep-down-list.js";
import { listClaudeJobIds, readClaudeJobActivity } from "../claude-jobs.js";
import { findTranscriptPath, readLastTurnAtMs, readLimitStop } from "../claude-transcripts.js";
import { shortSessionId } from "../format.js";
import {
  ClaudeJobState,
  ClaudeSessionKind,
  WorkSessionAgent,
  type ClaudeJobActivity,
  type WatchSlotAssessment,
  type WorkSession,
} from "../types.js";
import { mergeRegister } from "./register-store.js";
import { deriveSessionHealth } from "./session-health.js";
import { buildSessionEntry, processTreeMemoryBytes } from "./session-facts.js";
import type { RegisterObservation, SessionFactsEntry, SessionRegister, SessionRegisterEntry, SessionWatcher, TranscriptFacts } from "./types.js";

// A refused path counts as absent: one stored under a config dir the user has since moved must not fail the tick.
function fileSizeOf(filePath: string): number | undefined {
  try {
    return statSync(filePath).size;
  } catch {
    return undefined;
  }
}

// The stored path is tried first: finding a transcript afresh probes every project dir.
function readTranscriptFacts(projectsDir: string, sessionId: string, knownPath: string | undefined): TranscriptFacts | undefined {
  const transcriptPath = knownPath !== undefined && fileSizeOf(knownPath) !== undefined ? knownPath : findTranscriptPath(projectsDir, sessionId);
  const sizeBytes = transcriptPath === undefined ? undefined : fileSizeOf(transcriptPath);
  if (transcriptPath === undefined || sizeBytes === undefined) return undefined;
  return { path: transcriptPath, sizeBytes: sizeBytes, lastTurnAtMs: readLastTurnAtMs(transcriptPath) };
}

function watchersOf(session: WorkSession, assessments: WatchSlotAssessment[]): SessionWatcher[] {
  return assessments
    .filter(({ ownerSessionId }) => ownerSessionId !== undefined && (ownerSessionId === session.sessionId || shortSessionId(ownerSessionId) === session.shortId))
    .map((assessment) => ({ prUrl: assessment.pr.url, liveness: assessment.watcher, isHeardByService: assessment.isHeardByService }));
}

function offlineSessionsOf(activityByShortId: Map<string, ClaudeJobActivity>, listedSessions: WorkSession[]): WorkSession[] {
  const listedIds = new Set(listedSessions.flatMap((session) => [session.sessionId, session.shortId]));
  return [...activityByShortId].flatMap(([shortId, activity]) =>
    activity.sessionId === undefined || listedIds.has(shortId) || listedIds.has(activity.sessionId)
      ? []
      : [{ agent: WorkSessionAgent.Claude, sessionId: activity.sessionId, shortId: shortId, kind: ClaudeSessionKind.Background }],
  );
}

/** This tick's register: every Claude session running or on record, every recent Codex session, and the stored ones not seen this time. */
export function observeRegister(observation: RegisterObservation): SessionRegister {
  const { paths, claudeSessions, codexRecords, processTable, assessments, keptDownSessions, previous, nowMs } = observation;
  const activityByShortId = new Map<string, ClaudeJobActivity>();
  for (const shortId of listClaudeJobIds(paths.claudeJobsDir)) {
    const activity = readClaudeJobActivity(paths.claudeJobsDir, shortId);
    if (activity !== undefined) activityByShortId.set(shortId, activity);
  }
  const knownPathById = new Map(previous.entries.map((entry) => [entry.sessionId, entry.transcriptPath]));
  const listedSessions = claudeSessions === null ? [] : [...claudeSessions, ...offlineSessionsOf(activityByShortId, claudeSessions)];
  const claudeFacts = listedSessions.map((session) =>
    buildSessionEntry(session, {
      activity: session.shortId === undefined ? undefined : activityByShortId.get(session.shortId),
      transcript: readTranscriptFacts(paths.claudeProjectsDir, session.sessionId, knownPathById.get(session.sessionId)),
      watchers: watchersOf(session, assessments),
      memoryBytes: session.pid === undefined || processTable === null ? undefined : processTreeMemoryBytes(processTable, session.pid),
      isHeldAsParked: isKeptDown(
        keptDownSessions.filter((held) => held.isParked === true),
        session,
      ),
    }),
  );
  const codexFacts = codexRecords.map((record) =>
    buildSessionEntry(record, {
      transcript: { path: record.rolloutPath, sizeBytes: record.rolloutBytes, lastTurnAtMs: record.lastActivityAtMs },
      accountId: record.accountId,
      watchers: watchersOf(record, assessments),
      isHeldAsParked: false,
    }),
  );
  const judge = (entry: SessionFactsEntry): SessionRegisterEntry => {
    const usage = previous.accountUsage.find((account) => account.agent === entry.agent && account.accountId === entry.accountId);
    const limitStop = entry.declaredState === ClaudeJobState.Working ? readLimitStop(paths.claudeProjectsDir, entry.sessionId) : undefined;
    const { health, reason } = deriveSessionHealth(entry, usage, limitStop, nowMs);
    return { ...entry, health: health, healthReason: reason };
  };
  const merged = mergeRegister(previous, [...claudeFacts, ...codexFacts].map(judge), {
    isTranscriptPresent: (transcriptPath) => fileSizeOf(transcriptPath) !== undefined,
    isClaudeListed: claudeSessions !== null,
  });
  const observedIds = new Set([...claudeFacts, ...codexFacts].map((entry) => entry.sessionId));
  return { ...merged, entries: merged.entries.map((entry) => (observedIds.has(entry.sessionId) ? entry : judge(entry))) };
}
