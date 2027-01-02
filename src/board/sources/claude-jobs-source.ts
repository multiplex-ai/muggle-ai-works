import { readdirSync, readFileSync } from "fs";
import { join } from "path";
import { CLAUDE_JOB_PULL_REQUEST_CHILD_KIND, CLAUDE_JOB_STATE_FILE_NAME } from "../../watch/constants.js";
import { CLAUDE_JOB_ACTIVE_TEMPO } from "../constants.js";
import { enumValueOf, optionalString } from "../../watch/field-parsers.js";
import { ClaudeJobState, WorkSessionAgent } from "../../watch/types.js";
import { clipText, latestIso } from "../text.js";
import { SessionActivity, type SessionEvidence, type TraceEvent } from "../types.js";

function activityOf(state: ClaudeJobState | undefined, tempo: string | undefined): SessionActivity {
  if (state === ClaudeJobState.Working) return tempo === CLAUDE_JOB_ACTIVE_TEMPO ? SessionActivity.Working : SessionActivity.Waiting;
  if (state === ClaudeJobState.Blocked) return SessionActivity.Blocked;
  if (state === ClaudeJobState.Done) return SessionActivity.Done;
  if (state === ClaudeJobState.Failed) return SessionActivity.Failed;
  return SessionActivity.Gone;
}

function pullRequestLinksOf(children: unknown): string[] {
  if (!Array.isArray(children)) return [];
  const links: string[] = [];
  for (const child of children as Array<Record<string, unknown> | null>) {
    const href = optionalString(child?.href);
    if (child?.kind === CLAUDE_JOB_PULL_REQUEST_CHILD_KIND && href !== undefined && !links.includes(href)) links.push(href);
  }
  return links;
}

function traceOf(state: Record<string, unknown>, createdAt: string | undefined, updatedAt: string): TraceEvent[] {
  const events: TraceEvent[] = [];
  if (createdAt !== undefined) events.push({ at: createdAt, text: "Session started" });
  const detail = optionalString(state.detail);
  if (detail !== undefined) events.push({ at: updatedAt, text: clipText(detail) });
  return events;
}

/**
 * Every background job Claude records under `~/.claude/jobs/<id>/state.json`:
 * its declared intent, state, account and the PRs it lists. An unreadable
 * record is skipped.
 *
 * Output shape: `[{ session: { sessionId: "bbd7…", agent: "claude", activity: "working", … }, goal: "Design the …", pullRequestLinks: ["https://github.com/o/r/pull/7"] }]`
 */
export function readClaudeJobSessions(jobsDir: string): SessionEvidence[] {
  let jobIds: string[];
  try {
    jobIds = readdirSync(jobsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch {
    return [];
  }
  const sessions: SessionEvidence[] = [];
  for (const jobId of jobIds) {
    const stateFile = join(jobsDir, jobId, CLAUDE_JOB_STATE_FILE_NAME);
    let state: Record<string, unknown>;
    try {
      const parsed = JSON.parse(readFileSync(stateFile, "utf-8")) as unknown;
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) continue;
      state = parsed as Record<string, unknown>;
    } catch {
      continue;
    }
    const name = optionalString(state.name);
    const intent = optionalString(state.intent);
    const createdAt = optionalString(state.createdAt);
    const updatedAt = latestIso([optionalString(state.updatedAt), createdAt]);
    const accountId = optionalString(state.bridgeOwnerAccountUuid);
    sessions.push({
      session: {
        sessionId: optionalString(state.sessionId) ?? jobId,
        agent: WorkSessionAgent.Claude,
        ...(accountId === undefined ? {} : { accountId: accountId }),
        name: clipText(name ?? intent ?? `Claude job ${jobId}`),
        activity: activityOf(enumValueOf(ClaudeJobState, state.state), optionalString(state.tempo)),
        updatedAt: updatedAt,
        link: stateFile,
        events: traceOf(state, createdAt, updatedAt),
      },
      goal: clipText(intent ?? name ?? `Claude job ${jobId}`),
      pullRequestLinks: pullRequestLinksOf(state.children),
    });
  }
  return sessions;
}
