import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { dirname, join } from "path";
import { boardPathsFor } from "../../board/paths.js";
import {
  DeliverableKind,
  DeliverableState,
  SessionActivity,
  type BoardPaths,
  type BoardSession,
  type Deliverable,
  type TaskEvidence,
} from "../../board/types.js";
import { WorkSessionAgent } from "../../watch/types.js";

/** The fixed clock board tests run on. */
export const TEST_NOW_MS = Date.parse("2027-01-01T12:00:00.000Z");

/** An ISO time `minutes` before the test clock. */
export function minutesAgo(minutes: number): string {
  return new Date(TEST_NOW_MS - minutes * 60_000).toISOString();
}

/** A fresh temp home and the board paths under it, none of them created. */
export function makeBoardHome(): { root: string; paths: BoardPaths } {
  const root = mkdtempSync(join(tmpdir(), "board-home-"));
  return { root: root, paths: boardPathsFor({ env: {}, homeDir: root, muggleDataDir: join(root, ".muggle-ai") }) };
}

/** Write a file under `dir`, creating its folders, last written `ageMinutes` before the test clock. */
export function writeAged(filePath: string, content: string, ageMinutes: number = 0): void {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, content, "utf-8");
  const writtenAt = new Date(TEST_NOW_MS - ageMinutes * 60_000);
  utimesSync(filePath, writtenAt, writtenAt);
}

/** A session with the fields a test names. */
export function testSession(fields: { sessionId: string; activity?: SessionActivity; accountId?: string; minutesAgo?: number }): BoardSession {
  return {
    sessionId: fields.sessionId,
    agent: WorkSessionAgent.Claude,
    ...(fields.accountId === undefined ? {} : { accountId: fields.accountId }),
    name: `session ${fields.sessionId}`,
    activity: fields.activity ?? SessionActivity.Working,
    updatedAt: minutesAgo(fields.minutesAgo ?? 1),
    events: [],
  };
}

/** A deliverable of `kind` at `state`. */
export function testDeliverable(kind: DeliverableKind, state: DeliverableState, title: string = `${kind} ${state}`): Deliverable {
  return { id: `${kind}:${title}`, kind: kind, title: title, state: state, updatedAt: minutesAgo(1) };
}

/** Slot evidence with the fields a test names. */
export function testEvidence(fields: Partial<TaskEvidence> & { id: string }): TaskEvidence {
  return {
    goal: fields.id,
    sessions: [],
    deliverables: [],
    hasOpenDecision: false,
    hasLiveWatcher: false,
    updatedAt: minutesAgo(1),
    ...fields,
  };
}
