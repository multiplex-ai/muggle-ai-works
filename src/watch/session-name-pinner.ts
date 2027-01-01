import { pinClaudeJobName, readClaudeJob } from "./claude-jobs.js";
import { readCustomTitle } from "./claude-transcripts.js";
import { resolveSessionName } from "./session-names.js";
import type { SessionNamePinner, WatchPaths, WorkSession } from "./types.js";

/** A pinner that writes each session's own name into its job record before a restart, so the restart keeps it. */
export function createSessionNamePinner(paths: WatchPaths, claudeSessions: WorkSession[] | null): SessionNamePinner {
  return (sessionId, shortId) => {
    const name = resolveSessionName({
      shortId: shortId,
      customTitle: readCustomTitle(paths.claudeProjectsDir, sessionId),
      job: readClaudeJob(paths.claudeJobsDir, shortId),
      registeredName: claudeSessions?.find((session) => session.sessionId === sessionId)?.name,
    });
    if (name !== undefined) pinClaudeJobName(paths.claudeJobsDir, shortId, name);
  };
}
