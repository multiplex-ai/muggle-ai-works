import { readdirSync, statSync } from "../service-isolation/guarded-fs.js";
import { isAbsolute, join } from "path";
import {
  CODEX_ACTIVE_WINDOW_MS,
  CODEX_LISTED_WINDOW_MS,
  CODEX_ROLLOUT_DAY_DIRS_SCANNED,
  CODEX_ROLLOUT_PREFIX,
  CODEX_ROLLOUT_TAIL_BYTES,
  CODEX_TAIL_EVENT_PATTERN,
  CODEX_TURN_COMPLETE_EVENT,
  CODEX_TURN_STARTED_EVENT,
} from "./constants.js";
import { cwdFromSessionHead, optionalString, readFileHead, readFileTailLines } from "./field-parsers.js";
import { parseUsageWindows } from "./register/account-usage.js";
import type { UsageWindow } from "./register/types.js";
import { ClaudeTurnStatus, WorkSessionAgent, type CodexSessionRecord, type WorkSession } from "./types.js";

// A continued session\'s file is named for the session first and its own segment second.
const ROLLOUT_SESSION_ID = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:_[0-9a-f-]+)?\.jsonl$/i;

function sortedChildDirsDescending(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()
      .reverse();
  } catch {
    return [];
  }
}

function newestDayDirs(sessionsDir: string, limit: number): string[] {
  const dayDirs: string[] = [];
  for (const year of sortedChildDirsDescending(sessionsDir)) {
    for (const month of sortedChildDirsDescending(join(sessionsDir, year))) {
      for (const day of sortedChildDirsDescending(join(sessionsDir, year, month))) {
        dayDirs.push(join(sessionsDir, year, month, day));
        if (dayDirs.length >= limit) return dayDirs;
      }
    }
  }
  return dayDirs;
}

interface RolloutMeta {
  ownId?: string;
  sessionId?: string;
  cwd?: string;
  accountId?: string;
}

// A rollout's first line is its `session_meta`; a file without one still has its id in its name.
function readRolloutMeta(rolloutPath: string): RolloutMeta {
  const head = readFileHead(rolloutPath);
  if (head === undefined) return {};
  try {
    const { type, payload } = JSON.parse(head.split("\n", 1)[0]) as { type?: string; payload?: Record<string, unknown> };
    if (type !== "session_meta") return { cwd: cwdFromSessionHead(head) };
    return {
      ownId: optionalString(payload?.id),
      sessionId: optionalString(payload?.session_id),
      cwd: optionalString(payload?.cwd),
      accountId: optionalString(payload?.creator_account_id),
    };
  } catch {
    return { cwd: cwdFromSessionHead(head) };
  }
}

interface RolloutTail {
  turnStatus?: ClaudeTurnStatus;
  usageWindows?: UsageWindow[];
}

// Newest first: the turn the session is on, and the account usage it last recorded.
function readRolloutTail(rolloutPath: string): RolloutTail {
  const tail: RolloutTail = {};
  const lines = readFileTailLines(rolloutPath, CODEX_ROLLOUT_TAIL_BYTES) ?? [];
  for (let index = lines.length - 1; index >= 0 && (tail.turnStatus === undefined || tail.usageWindows === undefined); index--) {
    if (!CODEX_TAIL_EVENT_PATTERN.test(lines[index])) continue;
    try {
      const entry = JSON.parse(lines[index]) as { type?: unknown; payload?: { type?: unknown; rate_limits?: unknown } };
      if (entry.type !== "event_msg") continue;
      if (entry.payload?.type === CODEX_TURN_STARTED_EVENT) tail.turnStatus ??= ClaudeTurnStatus.Busy;
      if (entry.payload?.type === CODEX_TURN_COMPLETE_EVENT) tail.turnStatus ??= ClaudeTurnStatus.Idle;
      const usageWindows = parseUsageWindows(entry.payload?.rate_limits, "used_percent");
      if (usageWindows.length > 0) tail.usageWindows ??= usageWindows;
    } catch {
      continue;
    }
  }
  return tail;
}

/** Recheck the exact rollout just before dispatch: the PR lookup can take seconds. */
export function canWakeCodexOwner(record: CodexSessionRecord): boolean {
  if (!record.cwd || !isAbsolute(record.cwd) || record.turnStatus !== ClaudeTurnStatus.Idle) return false;
  const meta = readRolloutMeta(record.rolloutPath);
  if (meta.ownId !== record.sessionId || meta.cwd !== record.cwd) return false;
  if (meta.sessionId !== undefined && meta.sessionId !== record.sessionId) return false;
  try {
    const current = statSync(record.rolloutPath);
    return current.mtimeMs === record.lastActivityAtMs && current.size === record.rolloutBytes;
  } catch {
    return false;
  }
}

/**
 * Every Codex session written in the listed window, one entry each at its
 * newest rollout. A helper run Codex files under another session is left out.
 * An absent `~/.codex/sessions` yields none.
 */
export function listCodexSessions(sessionsDir: string, nowMs: number): CodexSessionRecord[] {
  const recordsById = new Map<string, CodexSessionRecord>();
  for (const dayDir of newestDayDirs(sessionsDir, CODEX_ROLLOUT_DAY_DIRS_SCANNED)) {
    let fileNames: string[];
    try {
      fileNames = readdirSync(dayDir).filter((fileName) => fileName.startsWith(CODEX_ROLLOUT_PREFIX));
    } catch {
      continue;
    }
    for (const fileName of fileNames) {
      const rolloutPath = join(dayDir, fileName);
      let lastActivityAtMs: number;
      let rolloutBytes: number;
      try {
        const rolloutStats = statSync(rolloutPath);
        lastActivityAtMs = rolloutStats.mtimeMs;
        rolloutBytes = rolloutStats.size;
      } catch {
        continue;
      }
      if (nowMs - lastActivityAtMs > CODEX_LISTED_WINDOW_MS) continue;
      const meta = readRolloutMeta(rolloutPath);
      if (meta.sessionId !== undefined && meta.ownId !== undefined && meta.sessionId !== meta.ownId) continue;
      const sessionId = meta.sessionId ?? meta.ownId ?? fileName.match(ROLLOUT_SESSION_ID)?.[1];
      if (!sessionId || (recordsById.get(sessionId)?.lastActivityAtMs ?? 0) >= lastActivityAtMs) continue;
      recordsById.set(sessionId, {
        agent: WorkSessionAgent.Codex,
        sessionId: sessionId,
        cwd: meta.cwd,
        accountId: meta.accountId,
        lastActivityAtMs: lastActivityAtMs,
        ...readRolloutTail(rolloutPath),
        rolloutPath: rolloutPath,
        rolloutBytes: rolloutBytes,
      });
    }
  }
  return [...recordsById.values()];
}

/**
 * The Codex sessions in use now: Codex keeps no session registry, so a
 * recently appended rollout is the liveness signal.
 */
export function activeCodexSessionsOf(records: CodexSessionRecord[], nowMs: number): WorkSession[] {
  return records
    .filter((record) => nowMs - record.lastActivityAtMs <= CODEX_ACTIVE_WINDOW_MS)
    .map((record) => ({ agent: record.agent, sessionId: record.sessionId, cwd: record.cwd, lastActivityAtMs: record.lastActivityAtMs }));
}
