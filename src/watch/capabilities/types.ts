import type { PreferenceKey, PreferenceValue } from "../../../packages/mcps/src/shared/preferences-types.js";
import type {
  ClaudeJobActivity,
  CommandRunner,
  RecoveryExecutionDeps,
  ReloadReport,
  SessionNamePinner,
  TranscriptReadBudget,
  WatcherRecoveryOutcome,
  WatchEvent,
  WatchEventSource,
  WatchFinding,
  WatchTickDeps,
  WorkSession,
} from "../types.js";

/** The standing service's switchable capabilities, each named after its preference. */
export enum WatchCapability {
  RestoreSessions = "restoreSessions",
  RelinkRemoteControl = "relinkRemoteControl",
  AlignTitles = "alignTitles",
  ArmOpenPullRequests = "armOpenPullRequests",
  RestartReapedWork = "restartReapedWork",
  NudgeSessions = "nudgeSessions",
  MonitorLocalE2e = "monitorLocalE2e",
}

/** One capability's switch as the saved preferences set it. */
export interface CapabilityState {
  capability: WatchCapability;
  preferenceKey: PreferenceKey;
  preferenceValue: PreferenceValue;
  isOn: boolean;
  label: string;
}

/** Which capabilities the tick runs. */
export type CapabilitySwitches = Record<WatchCapability, boolean>;

/** One session on the keep-down list: the service restarts it for no reason. */
export interface KeptDownSession {
  /** The id the user named: a full session id or a short id. */
  sessionRef: string;
  heldAt: string;
  heldBy: WatchEventSource;
  /** Set when parking put it here, so its next turn takes it off again. */
  isParked?: boolean;
}

/** The keep-down list file's shape. */
export interface KeepDownFile {
  sessions: KeptDownSession[];
}

/** A title the align pass judged, for status and the control plane. */
export interface SessionTitleObservation {
  sessionId: string;
  localName?: string;
  /** The last `custom-title` or `ai-title` entry in the transcript's tail. */
  claudeAiTitle?: string;
  isMatching: boolean;
}

/** The align pass's report: its restart decisions and every title it read. */
export interface TitleAlignReport extends ReloadReport {
  titles: SessionTitleObservation[];
  /** Sessions whose transcript got a `custom-title` entry this pass. */
  titledSessionIds: string[];
}

/** What the arm pass did with one open pull request. */
export enum PullRequestArmAction {
  Armed = "armed",
  ArmFailed = "arm-failed",
  Stopped = "stopped",
  Stale = "stale",
  NoOwner = "no-owner",
  Deferred = "deferred",
}

/** One open pull request the signed-in user authored with no watch, and what the arm pass did with it. */
export interface PullRequestArmDecision {
  repo: string;
  number: number;
  url: string;
  action: PullRequestArmAction;
  reason: string;
  ownerSessionId?: string;
  updatedAt?: string;
}

/** The arm pass's report; `isListingAvailable` is false when `gh` could not list the user's pull requests. */
export interface PullRequestArmReport {
  isListingAvailable: boolean;
  decisions: PullRequestArmDecision[];
}

/** One open pull request `gh search prs --author @me` returned. */
export interface AuthoredPullRequest {
  repo: string;
  number: number;
  url: string;
  updatedAt?: string;
}

/** Where a pull request's owner was last looked for, kept so transcripts are not rescanned every tick. */
export interface PullRequestOwnerRecord {
  ownerSessionId?: string;
  resolvedAt: string;
}

/** What the reaped-work pass does with one session. */
export enum ReapedWorkWakeAction {
  Wake = "wake",
  WaitForMemory = "wait-for-memory",
  Defer = "defer",
  Skip = "skip",
}

/** The reaped-work pass's decision for one session whose background work the reaper killed. */
export interface ReapedWorkWakeDecision {
  sessionId: string;
  shortId?: string;
  name?: string;
  action: ReapedWorkWakeAction;
  reason: string;
  /** The reaped task ids joined, so one episode is woken for once. */
  noticeKey: string;
  /** Set when the session runs between turns: the id `claude stop` takes before the wake. */
  runningShortId?: string;
  outcome?: WatcherRecoveryOutcome;
}

/** One wake of a session for its reaped work. */
export interface ReapedWorkWakeAttempt {
  noticeKey: string;
  at: string;
  isWoken: boolean;
}

/** The reaped-work pass's report. */
export interface ReapedWorkReport {
  freeMemoryBytes: number;
  decisions: ReapedWorkWakeDecision[];
}

/** The edges parking acts through. */
export interface ParkDeps {
  watchDir: string;
  nowMs: number;
  /** Claude's listing, read just before parking. */
  sessions: WorkSession[];
  readActivity: (shortId: string) => ClaudeJobActivity | undefined;
  runCommand: CommandRunner;
  /** Whether a stopped session's process has exited. */
  waitForExit: (sessionId: string) => boolean;
  /** Judge and measure only; stop nothing. */
  isDryRun: boolean;
  /** Set when a rule picked the sessions: each must still be finished, with no turn since the last pass. */
  isFinishedRequired: boolean;
  readLastTurnAtMs: (transcriptPath: string | undefined) => number | undefined;
}

/** What became of one session named for parking. */
export interface ParkResult {
  sessionRef: string;
  name?: string;
  isParked: boolean;
  reason: string;
}

/** What one park command did, or on a dry run would do. */
export interface ParkReport {
  results: ParkResult[];
  freedMemoryBytes: number;
}

/** What the nudge pass does with one slacking session. */
export enum NudgeAction {
  Nudge = "nudge",
  Wait = "wait",
  Skip = "skip",
}

/** The nudge pass's decision for one slacking session. */
export interface NudgeDecision {
  sessionId: string;
  shortId?: string;
  name?: string;
  action: NudgeAction;
  reason: string;
  nextStep?: string;
  /** The heads of the session's open pull requests, joined; unset when it has none. */
  headSha?: string;
  /** Set when the session's process is still up between turns: the id `claude stop` takes before the nudge. */
  runningShortId?: string;
  outcome?: WatcherRecoveryOutcome;
}

/** One nudge of a session, with where its work stood at the time. */
export interface NudgeAttempt {
  at: string;
  nextStep?: string;
  headSha?: string;
  isSent: boolean;
}

/** What the nudge plan weighs beside each session's register entry. */
export interface NudgePlanContext {
  nowMs: number;
  /** Claude's full listing, ended background sessions included. */
  sessions: WorkSession[];
  keptDownSessions: KeptDownSession[];
  freeMemoryBytes: number;
  signedInAccountId?: string;
  isUsageLimitInForce: boolean;
  headShaBySessionId: ReadonlyMap<string, string>;
  /** Nudges this pass may still make, after the tick's other resumes. */
  maxNudges: number;
  /** Whether the folder the session works in, where it has to be resumed, still exists. */
  isFolderPresent: (sessionId: string) => boolean;
}

/** The nudge pass's report. */
export interface NudgeReport {
  decisions: NudgeDecision[];
}

/** Reads the title claude.ai shows for a session; undefined when its transcript names none. */
export type SessionTitleReader = (sessionId: string) => string | undefined;

/** When a session's transcript first mentions a url, in epoch ms; undefined when it never does. */
export type FirstMentionFinder = (sessionId: string, url: string, budget: TranscriptReadBudget) => number | undefined;

/** Arms one pull request's watch under its owner; returns why it failed, or undefined once armed. */
export type PullRequestArmer = (pr: AuthoredPullRequest, ownerSessionId: string) => string | undefined;

/** The tick's edges a capability pass acts through. */
export interface CapabilityPassEdges {
  deps: WatchTickDeps;
  at: string;
  freeMemoryBytes: number;
  canRestartIn: (cwd: string) => boolean;
  pinSessionName: SessionNamePinner;
  resumeDeps: RecoveryExecutionDeps;
}

/** What one capability pass did: its report, the record to keep, its events and any findings. */
export interface CapabilityPassOutcome<TReport, TRecord> {
  report: TReport;
  record: TRecord;
  events: WatchEvent[];
  findings: WatchFinding[];
}
