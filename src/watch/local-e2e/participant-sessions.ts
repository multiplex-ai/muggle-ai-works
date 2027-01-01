import { MAX_ANCESTOR_HOPS } from "../constants.js";
import type { ClaudeJobSummary, ProcessTableEntry, WorkSession } from "../types.js";
import type { LocalE2eParticipant, ParticipantSessionResolver } from "./types.js";

function normalizedDir(dir: string): string {
  return dir.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
}

/**
 * Names the session behind a slot holder or waiter, from evidence in this
 * order: the Claude process its MCP server runs under, a session working in
 * its checkout, then a background job recorded as working in that worktree.
 *
 * Output shape: `{ sessionId: "6f573971-…", sessionName: "csv export" }`
 */
export function createParticipantSessionResolver(
  sessions: WorkSession[],
  processTable: ProcessTableEntry[] | null,
  jobs: ClaudeJobSummary[],
): ParticipantSessionResolver {
  const parentPidByPid = new Map((processTable ?? []).map((entry) => [entry.pid, entry.parentPid]));
  const sessionByPid = new Map(sessions.flatMap((session) => (session.pid === undefined ? [] : [[session.pid, session] as [number, WorkSession]])));
  const sessionByCwd = new Map(sessions.flatMap((session) => (session.cwd ? [[normalizedDir(session.cwd), session] as [string, WorkSession]] : [])));
  const sessionById = new Map(sessions.map((session) => [session.sessionId, session]));

  const sessionAbove = (pid: number): WorkSession | undefined => {
    let current: number | undefined = pid;
    for (let hop = 0; current !== undefined && hop <= MAX_ANCESTOR_HOPS; hop++) {
      const session = sessionByPid.get(current);
      if (session) return session;
      current = parentPidByPid.get(current);
    }
    return undefined;
  };

  return (participant: LocalE2eParticipant) => {
    const byProcess = participant.pids.map(sessionAbove).find((session) => session !== undefined);
    const checkout = participant.checkoutDir ? normalizedDir(participant.checkoutDir) : undefined;
    const byCwd = checkout ? sessionByCwd.get(checkout) : undefined;
    const session = byProcess ?? byCwd;
    if (session) return { sessionId: session.sessionId, sessionName: session.name };
    const job = checkout ? jobs.find((candidate) => candidate.worktreePath && normalizedDir(candidate.worktreePath) === checkout) : undefined;
    if (!job) return {};
    const jobSession = job.sessionId ? sessionById.get(job.sessionId) : undefined;
    return { sessionId: job.sessionId, sessionName: jobSession?.name ?? job.name };
  };
}
