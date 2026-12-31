/**
 * Shapes for chat capture: the persisted positions, the turns read from transcripts, the model call and what the
 * step depends on.
 */

import type { SpawnSyncOptionsWithStringEncoding } from "child_process";
import type { PreferenceValue } from "../../packages/mcps/src/shared/preferences-types.js";
import type {
  ITasteCustomDiscipline,
  TasteDisciplineId,
  TastePolarity,
  TasteSubject,
} from "../../packages/mcps/src/shared/taste-profile/types.js";

/**
 * When a state file was first written and last written. A file written before files carried them reads its opt-in
 * time, else its modification time.
 *
 * Output shape: `{ createdAt: "2026-12-01T09:00:00.000Z", updatedAt: "2026-12-16T08:00:00.000Z" }`
 */
export interface StateFileTimes {
  createdAt?: string;
  updatedAt?: string;
}

/** A batch whose model call has failed, named by the byte its first turn's line starts at. */
export interface FailedBatch {
  startOffset: number;
  failureCount: number;
}

/** Where reading of one transcript resumes. */
export interface TranscriptPosition {
  offsetBytes: number;
  /** Absent unless the last call on a batch of this transcript failed. */
  failedBatch?: FailedBatch;
  /** ISO-8601 time the read offset last moved. */
  updatedAt?: string;
}

/** What capture carries between ticks. Never holds message text. */
export interface CaptureState extends StateFileTimes {
  /** ISO-8601 time of the opt-in; nothing typed before it is captured. Absent while capture is off. */
  captureSince?: string;
  /** Positions keyed by transcript path. */
  transcripts: Record<string, TranscriptPosition>;
  /** ISO-8601 time signals were last written. */
  lastCaptureAt?: string;
}

/**
 * Model calls spent in one UTC day.
 *
 * Output shape: `{ modelCallDay: "2026-12-01", modelCallCount: 3 }`
 */
export interface ModelCallLedger extends StateFileTimes {
  modelCallDay: string;
  modelCallCount: number;
}

/** Files and directories capture owns under the Muggle home directory. */
export interface CapturePaths {
  statePath: string;
  lockPath: string;
  modelCallLedgerPath: string;
  /** Working directory of the model call. */
  runDir: string;
}

/** A transcript holding bytes not yet read. */
export interface TranscriptFile {
  transcriptPath: string;
  sizeBytes: number;
  modifiedAtMs: number;
}

/** One complete transcript line and the byte it starts at. */
export interface TranscriptLine {
  lineText: string;
  startOffset: number;
}

/** The complete lines read from one position, and where the next read starts. */
export interface TranscriptChunk {
  lines: TranscriptLine[];
  endOffset: number;
  bytesRead: number;
}

/** Something the user typed or picked, already screened. */
export interface ChatTurn {
  said: string;
  /** What the user was answering: the preceding agent text, or the question of a pick. */
  context: string;
  recordedAt: string;
  cwd?: string;
  /** Byte at which the transcript line holding the turn starts. */
  lineStartOffset: number;
}

/** The turns one read of a transcript found, and where that read ended. */
export interface PendingTurns {
  turns: ChatTurn[];
  endOffset: number;
  bytesRead: number;
}

/** The turns to send now, and the position to move to once they are handled. */
export interface TurnBatch {
  turns: ChatTurn[];
  nextOffset: number;
}

/** A choice the model returned, validated against its turn. */
export interface ExtractedChoice {
  turn: ChatTurn;
  quote: string;
  polarity: TastePolarity;
  subject: TasteSubject;
  discipline: TasteDisciplineId;
  decided: string;
  rejectedSample?: string;
}

/** One model call over a batch of turns. */
export interface ChoiceExtractionRequest {
  turns: ChatTurn[];
  runDir: string;
  timeoutMs: number;
  /** The user's custom disciplines, read when the batch is classified; none when omitted. */
  customDisciplines?: readonly ITasteCustomDiscipline[];
}

/** One image a question shows the small model, as base64. */
export interface SmallModelImage {
  /** `image/png`, `image/jpeg`, `image/webp` or `image/gif`. */
  mediaType: string;
  base64Data: string;
}

/** One tool-less question to the small model, answered as a list under `answerKey`. */
export interface SmallModelQuery {
  systemPrompt: string;
  outputSchema: object;
  answerKey: string;
  /** Sent as JSON on standard input. */
  input: unknown;
  /** Shown after the input, in order; none for a text-only question. */
  images?: readonly SmallModelImage[];
  runDir: string;
  timeoutMs: number;
}

/** The part of a `spawnSync` result the extraction reads. */
export interface ModelCommandOutcome {
  status: number | null;
  stdout: string;
  error?: Error;
}

/** Runs the model CLI to completion. */
export type ModelCommandRunner = (
  executable: string,
  args: string[],
  options: SpawnSyncOptionsWithStringEncoding,
) => ModelCommandOutcome;

/** Everything the capture step reads from the machine, so tests can supply it. */
export interface CaptureDeps {
  /** Muggle home directory. */
  dataDir: string;
  claudeProjectsDir: string;
  readCapturePreference: () => PreferenceValue;
  isUsageNearLimit: (nowMs: number) => boolean;
  /** Returns the model's raw choices, or undefined when the call failed. */
  extractChoices: (request: ChoiceExtractionRequest) => unknown[] | undefined;
  resolveProjectId: (cwd: string) => string | undefined;
  nowMs: () => number;
}
