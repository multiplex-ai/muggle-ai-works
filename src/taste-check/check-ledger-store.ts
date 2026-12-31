/**
 * The artifact check's per-session files: the journal of touches the hooks append, the ledger only a check writes, the
 * markers the hooks test in-shell, and the lock one check holds.
 */

import * as fs from "fs";
import * as path from "path";

import { TASTE_CHECK_LOCK_STALE_MS, TASTE_CHECK_NO_EXTENSION_MARKER, TASTE_CHECK_OUTCOME_SUFFIX } from "./constants.js";
import { getTasteCheckDir } from "./check-paths.js";
import type { ITasteArtifactEvent, ITasteCheckLedger, ITasteCheckRequest, ITasteCheckSessionPaths, ITasteCheckTurnEndOutcome } from "./types.js";

function isArtifactEvent(candidate: unknown): candidate is ITasteArtifactEvent {
  if (typeof candidate !== "object" || candidate === null) return false;
  const record = candidate as Record<string, unknown>;
  return typeof record.source === "string" && typeof record.at === "number";
}

function writeFileAtomically(filePath: string, fileText: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const stagingPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(stagingPath, fileText, "utf-8");
  fs.renameSync(stagingPath, filePath);
}

/**
 * A session's ledger, or a new one when it has none or it does not parse.
 * @param sessionPaths - The session's check files.
 * @param sessionId - The host's session id.
 * @param nowIso - ISO-8601 time a new ledger is created at.
 * @returns The ledger.
 */
export function readTasteCheckLedger(sessionPaths: ITasteCheckSessionPaths, sessionId: string, nowIso: string): ITasteCheckLedger {
  try {
    const storedLedger = JSON.parse(fs.readFileSync(sessionPaths.ledgerPath, "utf-8")) as Partial<ITasteCheckLedger>;
    return {
      sessionId: sessionId,
      ...(storedLedger.cwd === undefined ? {} : { cwd: storedLedger.cwd }),
      createdAt: storedLedger.createdAt ?? nowIso,
      updatedAt: storedLedger.updatedAt ?? nowIso,
      artifacts: storedLedger.artifacts ?? {},
      openFindings: storedLedger.openFindings ?? [],
      blockCount: storedLedger.blockCount ?? 0,
      eventsOffset: storedLedger.eventsOffset ?? 0,
      heldFindingIds: storedLedger.heldFindingIds ?? [],
      ...(storedLedger.lastCheckedAt === undefined ? {} : { lastCheckedAt: storedLedger.lastCheckedAt }),
      ...(storedLedger.lastTurnEndAt === undefined ? {} : { lastTurnEndAt: storedLedger.lastTurnEndAt }),
    };
  } catch {
    return {
      sessionId: sessionId,
      createdAt: nowIso,
      updatedAt: nowIso,
      artifacts: {},
      openFindings: [],
      blockCount: 0,
      eventsOffset: 0,
      heldFindingIds: [],
    };
  }
}

/**
 * Store a session's ledger, replacing the file whole.
 * @param sessionPaths - The session's check files.
 * @param ledger - The ledger to store.
 */
export function writeTasteCheckLedger(sessionPaths: ITasteCheckSessionPaths, ledger: ITasteCheckLedger): void {
  writeFileAtomically(sessionPaths.ledgerPath, `${JSON.stringify(ledger, null, 2)}\n`);
}

/**
 * Append touches to a session's journal, creating it on first use.
 * @param sessionPaths - The session's check files.
 * @param events - The touches, in order.
 */
export function appendTasteCheckEvents(sessionPaths: ITasteCheckSessionPaths, events: readonly ITasteArtifactEvent[]): void {
  if (events.length === 0) return;
  fs.mkdirSync(path.dirname(sessionPaths.eventsPath), { recursive: true });
  fs.appendFileSync(sessionPaths.eventsPath, events.map((event) => `${JSON.stringify(event)}\n`).join(""), "utf-8");
}

/**
 * The touches journaled after a byte offset; a line torn by an interrupted write is skipped.
 * @param sessionPaths - The session's check files.
 * @param fromOffset - Bytes already read.
 * @returns The touches and the offset after the last complete line.
 */
export function readTasteCheckEvents(
  sessionPaths: ITasteCheckSessionPaths,
  fromOffset: number,
): { events: ITasteArtifactEvent[]; endOffset: number } {
  let journalBytes: Buffer;
  try {
    journalBytes = fs.readFileSync(sessionPaths.eventsPath);
  } catch {
    return { events: [], endOffset: fromOffset };
  }
  const unreadBytes = journalBytes.subarray(Math.min(fromOffset, journalBytes.length));
  const lastNewlineIndex = unreadBytes.lastIndexOf(0x0a);
  if (lastNewlineIndex < 0) return { events: [], endOffset: fromOffset };
  const events = unreadBytes
    .subarray(0, lastNewlineIndex)
    .toString("utf-8")
    .split("\n")
    .flatMap((journalLine) => {
      try {
        const parsedLine: unknown = JSON.parse(journalLine);
        return isArtifactEvent(parsedLine) ? [parsedLine] : [];
      } catch {
        return [];
      }
    });
  return { events: events, endOffset: Math.min(fromOffset, journalBytes.length) + lastNewlineIndex + 1 };
}

/**
 * Create or remove a marker file the hooks test in-shell.
 * @param markerPath - The marker.
 * @param isSet - Whether it should exist.
 */
export function setTasteCheckMarker(markerPath: string, isSet: boolean): void {
  if (isSet) {
    fs.mkdirSync(path.dirname(markerPath), { recursive: true });
    fs.writeFileSync(markerPath, "", "utf-8");
  } else {
    fs.rmSync(markerPath, { force: true });
  }
}

/**
 * Whether a marker file exists.
 * @param markerPath - The marker.
 * @returns True when it exists.
 */
export function isTasteCheckMarkerSet(markerPath: string): boolean {
  return fs.existsSync(markerPath);
}

/**
 * Record that the session resolved the discipline of files with this extension, so the hook stops starting Node for
 * them.
 * @param sessionPaths - The session's check files.
 * @param extension - The extension without its dot; empty for none.
 */
export function markTasteCheckExtensionTouched(sessionPaths: ITasteCheckSessionPaths, extension: string): void {
  const markerName = extension.replace(/[^A-Za-z0-9]/g, "") || TASTE_CHECK_NO_EXTENSION_MARKER;
  setTasteCheckMarker(path.join(sessionPaths.touchedDir, markerName), true);
}

/**
 * Take the session's check lock; a lock older than the stale bound belongs to a check that died and is taken over.
 * @param sessionPaths - The session's check files.
 * @param nowMs - The current time.
 * @returns True when this process holds the lock.
 */
export function acquireTasteCheckLock(sessionPaths: ITasteCheckSessionPaths, nowMs: number): boolean {
  fs.mkdirSync(path.dirname(sessionPaths.lockPath), { recursive: true });
  try {
    fs.writeFileSync(sessionPaths.lockPath, String(process.pid), { flag: "wx" });
    return true;
  } catch {
    try {
      if (nowMs - fs.statSync(sessionPaths.lockPath).mtimeMs < TASTE_CHECK_LOCK_STALE_MS) return false;
      fs.writeFileSync(sessionPaths.lockPath, String(process.pid), "utf-8");
      return true;
    } catch {
      return false;
    }
  }
}

/**
 * Give up the session's check lock.
 * @param sessionPaths - The session's check files.
 */
export function releaseTasteCheckLock(sessionPaths: ITasteCheckSessionPaths): void {
  fs.rmSync(sessionPaths.lockPath, { force: true });
}

/**
 * The session whose ledger most recently changed for a working directory, for a check run without a session id.
 * @param dataDir - Muggle home directory.
 * @param cwd - The working directory.
 * @returns Its session id, or undefined when no ledger names that directory.
 */
export function findLatestTasteCheckSessionForCwd(dataDir: string, cwd: string): string | undefined {
  let entries: string[];
  try {
    entries = fs.readdirSync(getTasteCheckDir(dataDir));
  } catch {
    return undefined;
  }
  const resolvedCwd = path.resolve(cwd);
  let latest: { sessionId: string; updatedAtMs: number } | undefined;
  for (const entry of entries.filter((fileName) => fileName.endsWith(".ledger.json"))) {
    try {
      const storedLedger = JSON.parse(fs.readFileSync(path.join(getTasteCheckDir(dataDir), entry), "utf-8")) as Partial<ITasteCheckLedger>;
      const updatedAtMs = Date.parse(storedLedger.updatedAt ?? "");
      if (storedLedger.sessionId && storedLedger.cwd && path.resolve(storedLedger.cwd) === resolvedCwd && (!latest || updatedAtMs > latest.updatedAtMs)) {
        latest = { sessionId: storedLedger.sessionId, updatedAtMs: updatedAtMs };
      }
    } catch {
      // A ledger mid-write or torn is skipped; the next one may match.
    }
  }
  return latest?.sessionId;
}

/**
 * Hand a detached check its request.
 * @param sessionPaths - The session's check files.
 * @param request - What the check runs on.
 */
export function writeTasteCheckRequest(sessionPaths: ITasteCheckSessionPaths, request: ITasteCheckRequest): void {
  fs.rmSync(`${sessionPaths.requestPath}${TASTE_CHECK_OUTCOME_SUFFIX}`, { force: true });
  writeFileAtomically(sessionPaths.requestPath, JSON.stringify(request));
}

/**
 * Take a request handed over, removing it so it runs once.
 * @param requestPath - The request file.
 * @returns The request, or undefined when it is gone or does not parse.
 */
export function takeTasteCheckRequest(requestPath: string): ITasteCheckRequest | undefined {
  try {
    const request = JSON.parse(fs.readFileSync(requestPath, "utf-8")) as ITasteCheckRequest;
    fs.rmSync(requestPath, { force: true });
    return typeof request.sessionId === "string" ? request : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Store what a requested check ended with, beside its request.
 * @param requestPath - The request file.
 * @param outcome - Whether it holds the agent, and what to tell it.
 */
export function writeTasteCheckTurnEndOutcome(requestPath: string, outcome: ITasteCheckTurnEndOutcome): void {
  writeFileAtomically(`${requestPath}${TASTE_CHECK_OUTCOME_SUFFIX}`, JSON.stringify(outcome));
}

/**
 * Take the outcome a requested check stored, removing it.
 * @param requestPath - The request file.
 * @returns The outcome, or undefined while the check runs.
 */
export function takeTasteCheckTurnEndOutcome(requestPath: string): ITasteCheckTurnEndOutcome | undefined {
  const outcomePath = `${requestPath}${TASTE_CHECK_OUTCOME_SUFFIX}`;
  try {
    const outcome = JSON.parse(fs.readFileSync(outcomePath, "utf-8")) as ITasteCheckTurnEndOutcome;
    fs.rmSync(outcomePath, { force: true });
    return outcome;
  } catch {
    return undefined;
  }
}
