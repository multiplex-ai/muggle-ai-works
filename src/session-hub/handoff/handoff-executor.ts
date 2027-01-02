import { existsSync, mkdirSync, writeFileSync } from "fs";
import { join } from "path";
import {
  BRIEF_FILE_NAME,
  BRIEFED_START_PROMPT,
  CLAUDE_RESUME_COMMAND,
  CLAUDE_START_COMMAND,
  CODEX_RESUME_COMMAND,
  CODEX_START_COMMAND,
  TRANSCRIPT_FILE_NAME,
} from "../constants.js";
import { buildBrief, buildTranscript } from "../converter/brief-writer.js";
import { buildClaudeSession } from "../converter/claude-session-writer.js";
import { buildCodexRollout } from "../converter/codex-rollout-writer.js";
import { buildFullContinuation } from "../converter/full-continuation.js";
import { openJson, sealJson } from "../crypto/envelope.js";
import { fidelityOptionsFor } from "../fidelity/fidelity-options.js";
import { normalizeRepositoryUrl } from "../machine/git-probe.js";
import {
  FidelityLevel,
  HandoffFailureCode,
  HandoffStatus,
  HarnessKind,
  type ArchiveHandoff,
  type CheckoutInventoryEntry,
  type CheckoutMatch,
  type DestinationSessionFile,
  type HandoffRequest,
  type HandoffResult,
  type MachineSettings,
  type PreparedSession,
  type SessionHubDeps,
  type SyncState,
} from "../types.js";

/** A failure the executor reports back to the phone with its code. */
class HandoffFailure extends Error {
  constructor(readonly failureCode: HandoffFailureCode, message: string) {
    super(message);
  }
}

function locateCheckout(request: HandoffRequest, checkouts: CheckoutInventoryEntry[]): string {
  const { repositoryUrl, cwd } = request.header.project;
  if (repositoryUrl !== null) {
    const wantedUrl = normalizeRepositoryUrl(repositoryUrl);
    const knownCheckout = checkouts.find((entry) => normalizeRepositoryUrl(entry.repositoryUrl) === wantedUrl && existsSync(entry.cwd));
    if (knownCheckout !== undefined) return knownCheckout.cwd;
  }
  if (cwd !== "" && existsSync(cwd)) return cwd;
  throw new HandoffFailure(HandoffFailureCode.NoCheckout, `No checkout of ${repositoryUrl ?? cwd} on this machine.`);
}

function matchCheckout(cwd: string, request: HandoffRequest, deps: SessionHubDeps): CheckoutMatch {
  const { branch, lastCommit } = request.header.project;
  return {
    cwd: cwd,
    isOnBranch: branch !== null && deps.git.factsOf(cwd).branch === branch,
    hasCommit: lastCommit !== null && deps.git.hasCommit(cwd, lastCommit),
  };
}

function storeDirOf(harness: HarnessKind, deps: SessionHubDeps): string {
  return harness === HarnessKind.Codex ? deps.paths.codexSessionsDir : deps.paths.claudeProjectsDir;
}

function writeSessionFile(file: DestinationSessionFile, storeDir: string): string {
  const sessionPath = join(storeDir, ...file.relativePath);
  mkdirSync(join(sessionPath, ".."), { recursive: true });
  // `wx` refuses to overwrite: a prepared session never replaces one already in the store.
  writeFileSync(sessionPath, `${file.lines.join("\n")}\n`, { flag: "wx" });
  return sessionPath;
}

function convertedFile(request: HandoffRequest, cwd: string, nowMs: number): DestinationSessionFile {
  if (request.level === FidelityLevel.Full) {
    return buildFullContinuation({
      harness: request.destinationHarness,
      nativeLines: request.nativeLines,
      sourceSessionId: request.header.nativeSessionId,
      destinationCwd: cwd,
      nowMs: nowMs,
    });
  }
  return request.destinationHarness === HarnessKind.Codex
    ? buildCodexRollout(request.turns, cwd, nowMs)
    : buildClaudeSession(request.turns, cwd, nowMs, request.header.model);
}

function prepareSession(handoffId: string, request: HandoffRequest, cwd: string, state: SyncState, deps: SessionHubDeps): PreparedSession {
  if (request.level === FidelityLevel.Briefed) {
    const handoffDir = join(deps.paths.handoffsDir, handoffId);
    const briefPath = join(handoffDir, BRIEF_FILE_NAME);
    const transcriptPath = join(handoffDir, TRANSCRIPT_FILE_NAME);
    mkdirSync(handoffDir, { recursive: true });
    writeFileSync(transcriptPath, buildTranscript(request.header, request.turns));
    writeFileSync(briefPath, buildBrief(request.header, request.turns, transcriptPath));
    state.parentArchiveSessionIdByBriefPath[briefPath] = request.sourceArchiveSessionId;
    const startCommand = request.destinationHarness === HarnessKind.Codex ? CODEX_START_COMMAND : CLAUDE_START_COMMAND;
    return {
      level: request.level,
      harness: request.destinationHarness,
      nativeSessionId: null,
      sessionPath: briefPath,
      command: `${startCommand} "${BRIEFED_START_PROMPT} ${briefPath} and continue the work it describes."`,
    };
  }
  const file = convertedFile(request, cwd, deps.nowMs());
  const sessionPath = writeSessionFile(file, storeDirOf(request.destinationHarness, deps));
  state.parentArchiveSessionIdByNativeId[file.nativeSessionId] = request.sourceArchiveSessionId;
  const resumeCommand = request.destinationHarness === HarnessKind.Codex ? CODEX_RESUME_COMMAND : CLAUDE_RESUME_COMMAND;
  return { level: request.level, harness: request.destinationHarness, nativeSessionId: file.nativeSessionId, sessionPath: sessionPath, command: `${resumeCommand} ${file.nativeSessionId}` };
}

function assertLevelOffered(request: HandoffRequest): void {
  const input = {
    harness: request.header.harness,
    omitted: request.header.omitted,
    toolCallCount: request.turns.reduce((total, turn) => total + turn.toolCallCount, 0),
    hasNativeLines: request.nativeLines.length > 0,
  };
  const offeredLevels = fidelityOptionsFor(input, request.destinationHarness).map((option) => option.level);
  if (!offeredLevels.includes(request.level)) {
    throw new HandoffFailure(HandoffFailureCode.UnsupportedLevel, `${request.level} is not offered from ${request.header.harness} to ${request.destinationHarness}.`);
  }
}

function executeHandoff(handoff: ArchiveHandoff, settings: MachineSettings, state: SyncState, deps: SessionHubDeps): HandoffResult {
  let request: HandoffRequest;
  try {
    request = openJson<HandoffRequest>(handoff.sealedRequest, settings.machineKeyPair.privateKey);
  } catch {
    throw new HandoffFailure(HandoffFailureCode.UnreadableRequest, "The handoff is not sealed to this machine's key.");
  }
  assertLevelOffered(request);
  const cwd = locateCheckout(request, state.checkouts);
  const checkout = matchCheckout(cwd, request, deps);
  let prepared: PreparedSession;
  try {
    prepared = prepareSession(handoff.handoffId, request, cwd, state, deps);
  } catch (error) {
    throw new HandoffFailure(HandoffFailureCode.WriteFailed, error instanceof Error ? error.message : String(error));
  }
  return { status: HandoffStatus.Started, prepared: prepared, checkout: checkout, failureCode: null, message: `Ready: ${prepared.command}` };
}

/**
 * Prepares each handoff waiting for this machine: claims it so no other pass takes it, opens it with the machine's
 * key, finds a checkout of its repository, writes the session into the destination harness's store (or a brief), and
 * reports Started or Failed sealed to the archive key. It never touches working files and never starts a harness.
 *
 * @returns One line per handoff this pass claimed, and the state with the lineage of what it prepared.
 */
export async function runHandoffPass(
  settings: MachineSettings,
  archivePublicKey: string,
  state: SyncState,
  deps: SessionHubDeps,
): Promise<{ handoffs: { handoffId: string; status: HandoffStatus; message: string }[]; state: SyncState }> {
  const nextState: SyncState = {
    ...state,
    parentArchiveSessionIdByNativeId: { ...state.parentArchiveSessionIdByNativeId },
    parentArchiveSessionIdByBriefPath: { ...state.parentArchiveSessionIdByBriefPath },
  };
  const handoffs: { handoffId: string; status: HandoffStatus; message: string }[] = [];
  for (const handoff of await deps.archive.listWaitingHandoffs(settings.machineId)) {
    if (!(await deps.archive.claimHandoff(handoff.handoffId, settings.machineId))) continue;
    let handoffResult: HandoffResult;
    try {
      handoffResult = executeHandoff(handoff, settings, nextState, deps);
    } catch (error) {
      const failureCode = error instanceof HandoffFailure ? error.failureCode : HandoffFailureCode.WriteFailed;
      const message = error instanceof Error ? error.message : String(error);
      handoffResult = { status: HandoffStatus.Failed, prepared: null, checkout: null, failureCode: failureCode, message: message };
    }
    await deps.archive.reportHandoff({
      handoffId: handoff.handoffId,
      machineId: settings.machineId,
      status: handoffResult.status,
      sealedResult: sealJson(handoffResult, archivePublicKey),
    });
    handoffs.push({ handoffId: handoff.handoffId, status: handoffResult.status, message: handoffResult.message });
  }
  return { handoffs: handoffs, state: nextState };
}
