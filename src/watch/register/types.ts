import type { KeptDownSession } from "../capabilities/types.js";
import type {
  ClaudeJobState,
  ClaudeLoginRecord,
  ClaudeTurnStatus,
  CodexSessionRecord,
  ProcessTableEntry,
  WatcherLiveness,
  WatchPaths,
  WatchSlotAssessment,
  WorkSession,
  WorkSessionAgent,
} from "../types.js";

/** What a session needs now. */
export enum SessionHealth {
  AtLimit = "at-limit",
  NeedsYou = "needs-you",
  Working = "working",
  Finished = "finished",
  /** Its remaining work is a pull request with a live watcher. */
  Watching = "watching",
  /** Work left, between turns, nothing running. */
  Slacking = "slacking",
  Unknown = "unknown",
}

/** One pull request a session owns, and whether its watcher is alive. */
export interface SessionWatcher {
  prUrl: string;
  liveness: WatcherLiveness;
  isHeardByService: boolean;
}

/** What is known of one session. A field is unset where its harness does not record the fact. */
export interface SessionFactsEntry {
  agent: WorkSessionAgent;
  sessionId: string;
  shortId?: string;
  name?: string;
  cwd?: string;
  branch?: string;
  accountId?: string;
  /** The last real turn; restarts and reconnects do not count. */
  lastTurnAtMs?: number;
  /** Whether a process runs the session; unset for Codex, which records none. */
  isInMemory?: boolean;
  /** What the session's process and everything under it hold. */
  memoryBytes?: number;
  turnStatus?: ClaudeTurnStatus;
  backgroundTaskCount?: number;
  /** Whether the session set itself a timer or schedule that will wake it. */
  isSelfWaking?: boolean;
  isRemoteControlLinked?: boolean;
  watchers: SessionWatcher[];
  transcriptPath?: string;
  transcriptBytes?: number;
  declaredState?: ClaudeJobState;
  /** The session's own one-line next step; it stays on this machine. */
  nextStep?: string;
  loadedVersion?: string;
  /** Kept down by the user with no process running. */
  isParked: boolean;
}

/** One session in the register: its facts and what they add up to. */
export interface SessionRegisterEntry extends SessionFactsEntry {
  health: SessionHealth;
  healthReason: string;
}

/** A session's health and the evidence behind it. */
export interface SessionHealthJudgment {
  health: SessionHealth;
  reason: string;
}

/** The register file's shape. */
export interface SessionRegister {
  entries: SessionRegisterEntry[];
  /** Dismissed sessions and the last turn each had then; a later turn brings one back. */
  dismissedAtTurnMs: Record<string, number>;
  accountUsage: AccountUsage[];
}

/** What a merge needs to know about the tick that observed the sessions. */
export interface RegisterMergeContext {
  isTranscriptPresent: (transcriptPath: string) => boolean;
  /** False when Claude could not list its sessions, so absence proves nothing. */
  isClaudeListed: boolean;
}

/** A session's chat history file. */
export interface TranscriptFacts {
  path: string;
  sizeBytes: number;
  lastTurnAtMs?: number;
}

/** Everything one tick saw that the register is built from. */
export interface RegisterObservation {
  paths: WatchPaths;
  /** Null when Claude could not list its sessions. */
  claudeSessions: WorkSession[] | null;
  codexRecords: CodexSessionRecord[];
  processTable: ProcessTableEntry[] | null;
  assessments: WatchSlotAssessment[];
  keptDownSessions: KeptDownSession[];
  previous: SessionRegister;
  nowMs: number;
}

/** One usage limit of an account: how much is used and when it resets. */
export interface UsageWindow {
  name: string;
  usedPercent: number;
  resetsAtMs: number;
}

/** How much of one account's limits is used. */
export interface AccountUsage {
  agent: WorkSessionAgent;
  accountId?: string;
  windows: UsageWindow[];
  readAtMs: number;
}

/** Where account usage is read from, and the last tick's readings. */
export interface AccountUsageSources {
  claudeUsageFile: string;
  claudeLogin: ClaudeLoginRecord | undefined;
  /** The running sessions, whose start times tell a reading of this login from an older one. */
  claudeSessions: WorkSession[];
  codexRecords: CodexSessionRecord[];
  previous: AccountUsage[];
  nowMs: number;
}

/** What installing or removing the usage tap did. */
export enum UsageTapOutcome {
  Installed = "installed",
  AlreadyInstalled = "already-installed",
  Removed = "removed",
  NotInstalled = "not-installed",
  /** Claude's settings are not in a shape the tap can edit safely; nothing was changed. */
  SettingsUnreadable = "settings-unreadable",
}
