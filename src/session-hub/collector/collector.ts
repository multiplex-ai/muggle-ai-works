import { randomUUID } from "crypto";
import { existsSync, readFileSync } from "fs";
import { SYNC_PASS_TIME_LIMIT_MS } from "../constants.js";
import { sealJson } from "../crypto/envelope.js";
import { readHarnessSession } from "../neutral-form/read-session.js";
import {
  SyncOutcome,
  TurnRole,
  type CheckoutInventoryEntry,
  type CollectedSession,
  type GitProbe,
  type MachineSettings,
  type SessionHubDeps,
  type SourceSessionFile,
  type SourceSyncRecord,
  type SyncState,
} from "../types.js";
import { listSourceSessionFiles } from "./session-sources.js";
import { planSessionSync, prefixDigest } from "./sync-planner.js";

function withProjectFacts(collected: CollectedSession, git: GitProbe): CollectedSession {
  const project = collected.session.header.project;
  if (project.repositoryUrl !== null && project.lastCommit !== null) return collected;
  const facts = git.factsOf(project.cwd);
  const enrichedProject = {
    ...project,
    repositoryUrl: project.repositoryUrl ?? facts.repositoryUrl,
    branch: project.branch ?? facts.branch,
    lastCommit: project.lastCommit ?? facts.headCommit,
  };
  return { ...collected, session: { ...collected.session, header: { ...collected.session.header, project: enrichedProject } } };
}

function parentArchiveSessionIdOf(collected: CollectedSession, state: SyncState): string | null {
  const byNativeId = state.parentArchiveSessionIdByNativeId[collected.session.header.nativeSessionId];
  if (byNativeId !== undefined) return byNativeId;
  // A Briefed session is started by the user from the brief, so its first message is what names its origin.
  const firstUserText = collected.session.turns.find((turn) => turn.role === TurnRole.User)?.text ?? "";
  const briefPath = Object.keys(state.parentArchiveSessionIdByBriefPath).find((path) => firstUserText.includes(path));
  return briefPath === undefined ? null : state.parentArchiveSessionIdByBriefPath[briefPath]!;
}

function withLineage(collected: CollectedSession, state: SyncState): CollectedSession {
  const parentArchiveSessionId = parentArchiveSessionIdOf(collected, state);
  return { ...collected, session: { ...collected.session, header: { ...collected.session.header, parentArchiveSessionId: parentArchiveSessionId } } };
}

function isFileUnchanged(file: SourceSessionFile, record: SourceSyncRecord | undefined): boolean {
  return record !== undefined && record.fileSize === file.size && record.fileModifiedMs === file.modifiedMs;
}

async function syncOneSession(
  file: SourceSessionFile,
  previous: SourceSyncRecord | undefined,
  settings: MachineSettings,
  archivePublicKey: string,
  state: SyncState,
  deps: SessionHubDeps,
): Promise<{ outcome: SyncOutcome; record: SourceSyncRecord; collected: CollectedSession }> {
  const collected = withLineage(withProjectFacts(readHarnessSession(file.harness, file.path, readFileSync(file.path, "utf8")), deps.git), state);
  const plan = planSessionSync(previous, collected);
  const archiveSessionId = previous?.archiveSessionId ?? randomUUID();
  const firstSegmentIndex = plan.outcome === SyncOutcome.Appended ? previous!.uploadedSegmentCount : 0;
  for (const [offset, segment] of plan.segments.entries()) {
    await deps.archive.uploadSegment({
      archiveSessionId: archiveSessionId,
      machineId: settings.machineId,
      harness: file.harness,
      revision: plan.revision,
      segmentIndex: firstSegmentIndex + offset,
      sealedSegment: sealJson(segment, archivePublicKey),
    });
  }
  const { turns } = collected.session;
  return {
    outcome: plan.outcome,
    collected: collected,
    record: {
      archiveSessionId: archiveSessionId,
      revision: plan.revision,
      uploadedTurnCount: turns.length,
      uploadedNativeLineCount: collected.nativeLines.length,
      uploadedSegmentCount: firstSegmentIndex + plan.segments.length,
      turnsDigest: prefixDigest(turns, turns.length),
      nativeDigest: prefixDigest(collected.nativeLines, collected.nativeLines.length),
      fileSize: file.size,
      fileModifiedMs: file.modifiedMs,
    },
  };
}

/**
 * The checkouts this machine's own sessions worked in that still exist here, one entry per folder, which a handoff to
 * this machine can be prepared in.
 */
export function mergeCheckoutInventory(known: CheckoutInventoryEntry[], collectedSessions: CollectedSession[]): CheckoutInventoryEntry[] {
  const byCwd = new Map(known.map((entry) => [entry.cwd, entry]));
  for (const { session } of collectedSessions) {
    const { repositoryUrl, cwd } = session.header.project;
    if (repositoryUrl !== null && cwd !== "") byCwd.set(cwd, { repositoryUrl: repositoryUrl, cwd: cwd });
  }
  return [...byCwd.values()].filter((entry) => existsSync(entry.cwd));
}

/**
 * Seals and uploads what changed in this machine's sessions since the last pass. Runs only for an enabled machine;
 * every session is masked and sealed to the archive key before anything is sent. Stops at the pass time limit and
 * leaves the rest for the next pass.
 *
 * @returns Outcome counts and the updated state, its checkout inventory included.
 */
export async function runSyncPass(
  settings: MachineSettings,
  archivePublicKey: string,
  state: SyncState,
  deps: SessionHubDeps,
): Promise<{ outcomes: Record<SyncOutcome, number>; state: SyncState }> {
  const outcomes = Object.fromEntries(Object.values(SyncOutcome).map((outcome) => [outcome, 0])) as Record<SyncOutcome, number>;
  const sources = { ...state.sources };
  const collectedSessions: CollectedSession[] = [];
  const deadlineMs = deps.nowMs() + SYNC_PASS_TIME_LIMIT_MS;
  for (const file of listSourceSessionFiles(deps.paths)) {
    if (isFileUnchanged(file, sources[file.path])) {
      outcomes[SyncOutcome.Unchanged] += 1;
      continue;
    }
    if (deps.nowMs() > deadlineMs) break;
    try {
      const synced = await syncOneSession(file, sources[file.path], settings, archivePublicKey, state, deps);
      sources[file.path] = synced.record;
      collectedSessions.push(synced.collected);
      outcomes[synced.outcome] += 1;
    } catch {
      // The record stays as it was, so the next pass retries this file from what was last confirmed.
      outcomes[SyncOutcome.Failed] += 1;
    }
  }
  return { outcomes: outcomes, state: { ...state, sources: sources, checkouts: mergeCheckoutInventory(state.checkouts, collectedSessions) } };
}
