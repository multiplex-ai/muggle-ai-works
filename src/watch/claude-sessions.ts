import { readdirSync, readFileSync } from "../service-isolation/guarded-fs.js";
import { join } from "path";
import { blockFor } from "./command-runner.js";
import { SESSION_EXIT_POLL_MS, SESSION_EXIT_WAIT_MS } from "./constants.js";
import { enumValueOf, optionalString } from "./field-parsers.js";
import { hasLiveProcess } from "./session-liveness.js";
import {
  ClaudeJobState,
  ClaudeProcessStatus,
  ClaudeSessionKind,
  ClaudeTurnStatus,
  WorkSessionAgent,
  type CommandRunner,
  type WorkSession,
} from "./types.js";

interface ClaudeAgentListing {
  id?: unknown;
  sessionId?: unknown;
  cwd?: unknown;
  kind?: unknown;
  name?: unknown;
  status?: unknown;
  state?: unknown;
  startedAt?: unknown;
  pid?: unknown;
}

interface ClaudeRegistryEntry {
  pid: number;
  processStatus?: ClaudeProcessStatus;
  processStatusSinceMs?: number;
  remoteControlSessionId?: string;
}

// One file per running Claude process, named `<pid>.json`. It backs up the pid
// older `claude agents` releases leave out, and is the only record of the
// process's own status and of the Remote Control session it serves.
function readRegistryBySessionId(registryDir: string): Map<string, ClaudeRegistryEntry> {
  const entriesBySessionId = new Map<string, ClaudeRegistryEntry>();
  let fileNames: string[];
  try {
    fileNames = readdirSync(registryDir).filter((fileName) => fileName.endsWith(".json"));
  } catch {
    return entriesBySessionId;
  }
  for (const fileName of fileNames) {
    try {
      const entry = JSON.parse(readFileSync(join(registryDir, fileName), "utf-8")) as {
        pid?: unknown;
        sessionId?: unknown;
        status?: unknown;
        statusUpdatedAt?: unknown;
        bridgeSessionId?: unknown;
      };
      if (typeof entry.pid === "number" && typeof entry.sessionId === "string") {
        entriesBySessionId.set(entry.sessionId, {
          pid: entry.pid,
          processStatus: enumValueOf(ClaudeProcessStatus, entry.status),
          processStatusSinceMs: typeof entry.statusUpdatedAt === "number" ? entry.statusUpdatedAt : undefined,
          remoteControlSessionId: optionalString(entry.bridgeSessionId),
        });
      }
    } catch {
      continue;
    }
  }
  return entriesBySessionId;
}

/** Whether a process runs under pid: signal 0 probes without touching it, and EPERM means it exists under another user. */
export function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * Whether Claude still runs a process for the session, by its listing or by its
 * own registry: the listing can leave out a session whose process still runs,
 * and resuming that session starts a copy of it under a new id.
 *
 * @returns null when the listing cannot be read and the registry shows no live process.
 */
export function isSessionRunning(runCommand: CommandRunner, registryDir: string, sessionId: string): boolean | null {
  const registryEntry = readRegistryBySessionId(registryDir).get(sessionId);
  if (registryEntry !== undefined && isPidAlive(registryEntry.pid)) return true;
  const sessions = readClaudeSessions(runCommand, registryDir);
  if (sessions === null) return null;
  const session = sessions.find((listed) => listed.sessionId === sessionId);
  return session !== undefined && hasLiveProcess(session);
}

/**
 * Wait until the session has no process behind it, polling the listing and the registry.
 *
 * @returns Whether it exited within `SESSION_EXIT_WAIT_MS`; false also when the listing cannot be read.
 */
export function waitForSessionExit(
  runCommand: CommandRunner,
  registryDir: string,
  sessionId: string,
  sleep: (durationMs: number) => void = blockFor,
): boolean {
  for (let waitedMs = 0; ; waitedMs += SESSION_EXIT_POLL_MS) {
    if (isSessionRunning(runCommand, registryDir, sessionId) === false) return true;
    if (waitedMs >= SESSION_EXIT_WAIT_MS) return false;
    sleep(SESSION_EXIT_POLL_MS);
  }
}

/**
 * Every Claude session `claude agents --json` reports as active, interactive and
 * background alike; null when the listing could not be read, so a caller can
 * tell "no sessions" from "unknown".
 *
 * @param isAllListed - Also list the background sessions that have ended, as `--all` does.
 */
export function readClaudeSessions(runCommand: CommandRunner, registryDir: string, isAllListed: boolean = false): WorkSession[] | null {
  const outcome = runCommand("claude", isAllListed ? ["agents", "--json", "--all"] : ["agents", "--json"]);
  if (!outcome || outcome.exitCode !== 0) return null;
  let listings: ClaudeAgentListing[];
  try {
    const parsed = JSON.parse(outcome.stdout) as unknown;
    if (!Array.isArray(parsed)) return null;
    listings = parsed as ClaudeAgentListing[];
  } catch {
    return null;
  }
  const registryBySessionId = readRegistryBySessionId(registryDir);
  const sessions: WorkSession[] = [];
  for (const listing of listings) {
    const sessionId = optionalString(listing.sessionId);
    if (!sessionId) continue;
    const registryEntry = registryBySessionId.get(sessionId);
    sessions.push({
      agent: WorkSessionAgent.Claude,
      sessionId: sessionId,
      shortId: optionalString(listing.id),
      name: optionalString(listing.name),
      cwd: optionalString(listing.cwd),
      kind: enumValueOf(ClaudeSessionKind, listing.kind),
      turnStatus: enumValueOf(ClaudeTurnStatus, listing.status),
      jobState: enumValueOf(ClaudeJobState, listing.state),
      startedAtMs: typeof listing.startedAt === "number" ? listing.startedAt : undefined,
      pid: typeof listing.pid === "number" ? listing.pid : registryEntry?.pid,
      processStatus: registryEntry?.processStatus,
      processStatusSinceMs: registryEntry?.processStatusSinceMs,
      remoteControlSessionId: registryEntry?.remoteControlSessionId,
    });
  }
  return sessions;
}
