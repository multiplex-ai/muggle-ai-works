import { readdirSync, readFileSync, writeFileSync } from "../service-isolation/guarded-fs.js";
import { join } from "path";
import { CLAUDE_JOB_PULL_REQUEST_CHILD_KIND, CLAUDE_JOB_STATE_FILE_NAME, SESSION_NAME_FLAG } from "./constants.js";
import { enumValueOf, optionalString } from "./field-parsers.js";
import { ClaudeJobState, type ClaudeJobActivity, type ClaudeJobRecord, type ClaudeJobSummary } from "./types.js";

function jobStatePath(jobsDir: string, shortId: string): string {
  return join(jobsDir, shortId, CLAUDE_JOB_STATE_FILE_NAME);
}

function readJobState(statePath: string): Record<string, unknown> | undefined {
  try {
    const parsed = JSON.parse(readFileSync(statePath, "utf-8")) as unknown;
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

function respawnFlagsOf(state: Record<string, unknown>): string[] {
  return Array.isArray(state.respawnFlags) ? state.respawnFlags.filter((flag): flag is string => typeof flag === "string") : [];
}

/** The name a job's `respawnFlags` gives its session, or undefined when they give none. */
export function nameFlagOf(respawnFlags: string[]): string | undefined {
  const flagIndex = respawnFlags.lastIndexOf(SESSION_NAME_FLAG);
  return flagIndex === -1 ? undefined : optionalString(respawnFlags[flagIndex + 1]);
}

/**
 * Claude's record of the background job a session runs as, or undefined when
 * there is none or it cannot be read.
 *
 * Output shape: `{ respawnFlags: ["--agent", "claude", "--name", "deploy agent"], intent: "Deploy the …" }`
 */
export function readClaudeJob(jobsDir: string, shortId: string): ClaudeJobRecord | undefined {
  const state = readJobState(jobStatePath(jobsDir, shortId));
  if (state === undefined) return undefined;
  const intent = optionalString(state.intent);
  return { respawnFlags: respawnFlagsOf(state), ...(intent === undefined ? {} : { intent: intent }) };
}

/**
 * What a background session's job record says it is doing, or undefined when
 * there is no readable record.
 *
 * Output shape: `{ declaredState: "working", nextStep: "start the build", backgroundTaskCount: 1, isSelfWaking: false }`
 */
export function readClaudeJobActivity(jobsDir: string, shortId: string): ClaudeJobActivity | undefined {
  const state = readJobState(jobStatePath(jobsDir, shortId));
  if (state === undefined) return undefined;
  const runningTaskCount = (state.inFlight as { tasks?: unknown } | null | undefined)?.tasks;
  const declaredState = enumValueOf(ClaudeJobState, state.state);
  const activity: ClaudeJobActivity = {
    sessionId: optionalString(state.sessionId),
    name: optionalString(state.name),
    cwd: optionalString(state.cwd),
    branch: optionalString(state.worktreeBranch),
    accountId: optionalString(state.bridgeOwnerAccountUuid),
    // Claude's listing calls a working job blocked while its tempo says so.
    declaredState: declaredState === ClaudeJobState.Working && state.tempo === ClaudeJobState.Blocked ? ClaudeJobState.Blocked : declaredState,
    nextStep: optionalString(state.detail),
    backgroundTaskCount: typeof runningTaskCount === "number" ? runningTaskCount : undefined,
    isSelfWaking: typeof state.selfWake === "boolean" ? state.selfWake : undefined,
  };
  return activity;
}

/** The short ids Claude keeps a job record under. */
export function listClaudeJobIds(jobsDir: string): string[] {
  try {
    return readdirSync(jobsDir);
  } catch {
    return [];
  }
}

function childPullRequestUrlsOf(state: Record<string, unknown>): string[] {
  if (!Array.isArray(state.children)) return [];
  return state.children.flatMap((child: unknown) => {
    const record = child as { kind?: unknown; href?: unknown } | null;
    return record?.kind === CLAUDE_JOB_PULL_REQUEST_CHILD_KIND && typeof record.href === "string" ? [record.href] : [];
  });
}

/**
 * Every background job Claude has a record of, with what the watch needs to
 * tie a checkout or a pull request back to its session.
 *
 * Output shape: `[{ shortId: "723d7347", sessionId: "723d7347-…", name: "deploy agent", worktreePath: "C:\\…\\_wt-x", pullRequestUrls: ["https://github.com/o/r/pull/7"], createdAtMs: 1793… }]`
 */
export function readClaudeJobSummaries(jobsDir: string): ClaudeJobSummary[] {
  let shortIds: string[];
  try {
    shortIds = readdirSync(jobsDir);
  } catch {
    return [];
  }
  return shortIds.flatMap((shortId) => {
    const state = readJobState(jobStatePath(jobsDir, shortId));
    if (state === undefined) return [];
    const createdAtMs = typeof state.createdAt === "string" ? Date.parse(state.createdAt) : Number.NaN;
    const summary: ClaudeJobSummary = { shortId: shortId, pullRequestUrls: childPullRequestUrlsOf(state) };
    const sessionId = optionalString(state.sessionId);
    const name = optionalString(state.name);
    const worktreePath = optionalString(state.worktreePath);
    const cwd = optionalString(state.cwd);
    if (sessionId !== undefined) summary.sessionId = sessionId;
    if (name !== undefined) summary.name = name;
    if (worktreePath !== undefined) summary.worktreePath = worktreePath;
    if (cwd !== undefined) summary.cwd = cwd;
    if (!Number.isNaN(createdAtMs)) summary.createdAtMs = createdAtMs;
    return [summary];
  });
}

/**
 * Make `name` the one `--name` in a job's `respawnFlags`, leaving every other
 * field as Claude wrote it. A restart or resume rebuilds the session from those
 * flags, so the name holds across both; without one Claude names the session
 * after its short id or the prompt it is resumed on.
 *
 * @returns Whether the record now names the session `name`.
 */
export function pinClaudeJobName(jobsDir: string, shortId: string, name: string): boolean {
  const statePath = jobStatePath(jobsDir, shortId);
  const state = readJobState(statePath);
  if (state === undefined) return false;
  const respawnFlags = respawnFlagsOf(state);
  if (nameFlagOf(respawnFlags) === name) return true;
  const otherFlags = respawnFlags.filter((flag, index) => flag !== SESSION_NAME_FLAG && respawnFlags[index - 1] !== SESSION_NAME_FLAG);
  try {
    writeFileSync(statePath, JSON.stringify({ ...state, respawnFlags: [...otherFlags, SESSION_NAME_FLAG, name] }, null, 2));
    return true;
  } catch {
    return false;
  }
}
