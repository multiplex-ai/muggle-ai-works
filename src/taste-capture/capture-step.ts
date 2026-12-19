/**
 * One capture pass: read what is new, send settled turns to the model, journal the choices it finds.
 */

import { existsSync, mkdirSync } from "fs";
import { PreferenceValue } from "../../packages/mcps/src/shared/preferences-types.js";
import { appendTasteSignal } from "../../packages/mcps/src/shared/taste-profile/taste-signal-journal.js";
import { readTasteCustomDisciplineFile } from "../../packages/mcps/src/shared/taste-profile/taste-custom-discipline-store.js";
import { TasteSignalKind } from "../../packages/mcps/src/shared/taste-profile/types.js";
import { withFileLock } from "../guardrails/store/fileLock.js";
import { resolveCapturePaths } from "./capture-paths.js";
import { readCaptureState, stampTranscriptPosition, writeCaptureState } from "./capture-state.js";
import { validateExtractedChoices } from "./choice-validation.js";
import {
  CAPTURE_STEP_TIME_LIMIT_MS,
  CHAT_CAPTURE_SOURCE_REF,
  CONTEXT_LOOKBACK_BYTES,
  MAX_BATCH_FAILURES,
  MAX_MODEL_CALLS_PER_TICK,
  MODEL_CALL_MIN_TIME_MS,
  MODEL_CALL_TIMEOUT_MS,
  TRANSCRIPT_BYTES_PER_TICK,
  TRANSCRIPT_CHUNK_BYTES,
} from "./constants.js";
import { hasModelCallLeft, recordModelCall } from "./model-call-ceiling.js";
import { listUnreadTranscripts } from "./transcript-discovery.js";
import { readLookbackLines, readTranscriptChunk } from "./transcript-reader.js";
import { collectChatTurns } from "./transcript-turns.js";
import { selectDueBatch } from "./turn-batching.js";
import type { CaptureDeps, CapturePaths, CaptureState, ExtractedChoice, PendingTurns, TranscriptPosition, TurnBatch } from "./types.js";

function isCaptureOn(deps: CaptureDeps): boolean {
  return deps.readCapturePreference() === PreferenceValue.Always;
}

// A later opt-in must start from its own time, so turning capture off drops the earlier one and every position.
function forgetOptIn(paths: CapturePaths, nowMs: number): void {
  if (!existsSync(paths.statePath)) return;
  withFileLock(paths.lockPath, 0, () => {
    const { captureSince, transcripts, ...keptState } = readCaptureState(paths.statePath);
    if (captureSince === undefined && Object.keys(transcripts).length === 0) return;
    writeCaptureState(paths.statePath, { ...keptState, transcripts: {} }, new Date(nowMs).toISOString());
  });
}

// The preference writer deletes the state when capture is turned off, even if it is turned on again before this asks.
function isOptInStanding(paths: CapturePaths, captureState: CaptureState): boolean {
  return readCaptureState(paths.statePath).captureSince === captureState.captureSince;
}

// False once the opt-in this pass runs under is gone: writing the state back would revive it.
function saveIfOptInStands(paths: CapturePaths, captureState: CaptureState, writtenAt: string): boolean {
  if (!isOptInStanding(paths, captureState)) return false;
  writeCaptureState(paths.statePath, captureState, writtenAt);
  return true;
}

// The position stays put so the batch is retried, until it has failed often enough to be passed over.
function positionAfterFailedCall(position: TranscriptPosition, batch: TurnBatch): TranscriptPosition {
  const startOffset = batch.turns[0].lineStartOffset;
  const earlierFailures = position.failedBatch?.startOffset === startOffset ? position.failedBatch.failureCount : 0;
  const failureCount = earlierFailures + 1;
  if (failureCount >= MAX_BATCH_FAILURES) return { offsetBytes: batch.nextOffset };
  return { offsetBytes: position.offsetBytes, failedBatch: { startOffset: startOffset, failureCount: failureCount } };
}

function journalChoice(deps: CaptureDeps, choice: ExtractedChoice): void {
  const projectId = choice.turn.cwd === undefined ? undefined : deps.resolveProjectId(choice.turn.cwd);
  appendTasteSignal(
    {
      kind: TasteSignalKind.ChatChoice,
      text: choice.quote,
      polarity: choice.polarity,
      subject: choice.subject,
      decided: choice.decided,
      rejectedSample: choice.rejectedSample,
      discipline: choice.discipline,
      projectId: projectId,
      sourceRef: CHAT_CAPTURE_SOURCE_REF,
      recordedAt: choice.turn.recordedAt,
    },
    deps.dataDir,
  );
}

// Undefined for a transcript that cannot be read, so one never stops the others.
function readPendingTurns(transcriptPath: string, offsetBytes: number, captureSinceMs: number): PendingTurns | undefined {
  try {
    const chunk = readTranscriptChunk(transcriptPath, offsetBytes, TRANSCRIPT_CHUNK_BYTES);
    const turns = collectChatTurns({
      lines: chunk.lines,
      lookbackLines: readLookbackLines(transcriptPath, offsetBytes, CONTEXT_LOOKBACK_BYTES),
      captureSinceMs: captureSinceMs,
    });
    return { turns: turns, endOffset: chunk.endOffset, bytesRead: chunk.bytesRead };
  } catch {
    return undefined;
  }
}

function captureUnreadTurns(deps: CaptureDeps, paths: CapturePaths, captureState: CaptureState, captureSince: string): void {
  const deadlineMs = deps.nowMs() + CAPTURE_STEP_TIME_LIMIT_MS;
  const captureSinceMs = Date.parse(captureSince);
  let tickBytesRead = 0;
  let tickModelCalls = 0;

  const unreadTranscripts = listUnreadTranscripts(deps.claudeProjectsDir, paths.runDir, captureSinceMs, captureState.transcripts);
  for (const { transcriptPath } of unreadTranscripts) {
    if (tickBytesRead >= TRANSCRIPT_BYTES_PER_TICK || deps.nowMs() >= deadlineMs) break;

    const position = captureState.transcripts[transcriptPath] ?? { offsetBytes: 0 };
    const pending = readPendingTurns(transcriptPath, position.offsetBytes, captureSinceMs);
    if (!pending) continue;
    tickBytesRead += pending.bytesRead;
    const batch = selectDueBatch(pending.turns, pending.endOffset, deps.nowMs());
    let nextPosition: TranscriptPosition = { ...position, offsetBytes: batch.nextOffset };

    if (batch.turns.length > 0) {
      const timeLeftMs = deadlineMs - deps.nowMs();
      const isCallAllowed =
        tickModelCalls < MAX_MODEL_CALLS_PER_TICK &&
        hasModelCallLeft(paths.modelCallLedgerPath, deps.nowMs()) &&
        timeLeftMs >= MODEL_CALL_MIN_TIME_MS;
      if (!isCallAllowed) continue;

      tickModelCalls += 1;
      if (!isOptInStanding(paths, captureState)) return;
      recordModelCall(paths.modelCallLedgerPath, deps.nowMs());
      // Read at the moment of classifying, so a discipline defined mid-session classifies from its first signal.
      const customDisciplines = readTasteCustomDisciplineFile(deps.dataDir).customDisciplines;
      const rawChoices = deps.extractChoices({
        turns: batch.turns,
        runDir: paths.runDir,
        timeoutMs: Math.min(MODEL_CALL_TIMEOUT_MS, timeLeftMs),
        customDisciplines: customDisciplines,
      });
      // The user may have turned capture off while the model was reading.
      if (!isCaptureOn(deps) || !isOptInStanding(paths, captureState)) return;

      if (rawChoices === undefined) {
        nextPosition = positionAfterFailedCall(position, batch);
      } else {
        const choices = validateExtractedChoices(rawChoices, batch.turns, customDisciplines);
        for (const choice of choices) journalChoice(deps, choice);
        if (choices.length > 0) captureState.lastCaptureAt = new Date(deps.nowMs()).toISOString();
        nextPosition = { offsetBytes: batch.nextOffset };
      }
    }

    const readAt = new Date(deps.nowMs()).toISOString();
    captureState.transcripts[transcriptPath] = stampTranscriptPosition(nextPosition, position, readAt);
    if (!saveIfOptInStands(paths, captureState, readAt)) return;
  }
}

function captureUnderLock(deps: CaptureDeps, paths: CapturePaths): void {
  const captureState = readCaptureState(paths.statePath);
  const nowIso = new Date(deps.nowMs()).toISOString();
  if (captureState.captureSince === undefined) {
    writeCaptureState(paths.statePath, { ...captureState, captureSince: nowIso, transcripts: {} }, nowIso);
    return;
  }
  if (deps.isUsageNearLimit(deps.nowMs())) return;

  if (!hasModelCallLeft(paths.modelCallLedgerPath, deps.nowMs())) return;

  for (const transcriptPath of Object.keys(captureState.transcripts)) {
    if (!existsSync(transcriptPath)) delete captureState.transcripts[transcriptPath];
  }
  captureUnreadTurns(deps, paths, captureState, captureState.captureSince);
}

/**
 * Capture the user's choices from chat when `tasteChatCapture` is `always`; otherwise read nothing and
 * forget any earlier opt-in. The first pass after an opt-in only records its time.
 */
export function runCaptureStep(deps: CaptureDeps): void {
  const paths = resolveCapturePaths(deps.dataDir);
  if (!isCaptureOn(deps)) {
    forgetOptIn(paths, deps.nowMs());
    return;
  }
  mkdirSync(paths.runDir, { recursive: true });
  withFileLock(paths.lockPath, 0, () => captureUnderLock(deps, paths));
}
