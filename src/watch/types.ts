import type {
  CapabilityState,
  KeptDownSession,
  NudgeAttempt,
  NudgeReport,
  PullRequestArmReport,
  PullRequestOwnerRecord,
  ReapedWorkReport,
  ReapedWorkWakeAttempt,
  TitleAlignReport,
} from "./capabilities/types.js";
import type { LocalE2eLedgerState, LocalE2eSnapshot } from "./local-e2e/types.js";
import type { UsageWindow } from "./register/types.js";

import type { ProviderPrState } from "../guardrails/types.js";
import type { WatchQosHost } from "../watch-qos/types.js";

/** The coding agent a work session belongs to. */
export enum WorkSessionAgent {
  Claude = "claude",
  Codex = "codex",
}

/** How Claude hosts a session: a daemon-managed background job or a terminal the user drives. */
export enum ClaudeSessionKind {
  Background = "background",
  Interactive = "interactive",
}

/** Whether a Claude session has a turn in flight, as `claude agents --json` reports it. */
export enum ClaudeTurnStatus {
  Busy = "busy",
  Idle = "idle",
  Waiting = "waiting",
}

/**
 * What a Claude process is doing, as its `~/.claude/sessions/<pid>.json` entry
 * reports it. `claude agents --json` folds `shell` into `busy`; only here does a
 * finished turn with background commands still running read apart from a turn in flight.
 */
export enum ClaudeProcessStatus {
  Idle = "idle",
  Busy = "busy",
  Shell = "shell",
  Waiting = "waiting",
}

/** A background job's overall state, as `claude agents --json` reports it. */
export enum ClaudeJobState {
  Working = "working",
  Blocked = "blocked",
  Done = "done",
  /** The job was stopped with `claude stop`. */
  Stopped = "stopped",
  Failed = "failed",
}

/** One Claude or Codex session the watch can see. */
export interface WorkSession {
  agent: WorkSessionAgent;
  sessionId: string;
  /** The id `claude respawn` takes; Claude only. */
  shortId?: string;
  name?: string;
  cwd?: string;
  kind?: ClaudeSessionKind;
  turnStatus?: ClaudeTurnStatus;
  jobState?: ClaudeJobState;
  startedAtMs?: number;
  /** Codex only: when its rollout file was last written. */
  lastActivityAtMs?: number;
  /** Claude only: joined from the `~/.claude/sessions/<pid>.json` registry. */
  pid?: number;
  /** Claude only: the process's own status, from the same registry entry. */
  processStatus?: ClaudeProcessStatus;
  /** Claude only: when `processStatus` last changed. */
  processStatusSinceMs?: number;
  /** Claude only: the Remote Control session the process serves, from the same registry entry; unset while it serves none. */
  remoteControlSessionId?: string;
  /** When the session last loaded its plugins: its process start or its newest muggle MCP server start. */
  loadedAtMs?: number;
  /** The muggle works build that was installed at `loadedAtMs`. */
  loadedVersion?: string;
  /** Claude only: whether a muggle MCP server process runs under the session's process; unset when that process is not in the table. */
  hasMuggleMcpServer?: boolean;
}

/** One global muggle works install, as `postinstall.log` records it. */
export interface InstallRecord {
  atMs: number;
  version: string;
}

/** How many open PRs in one repo are heard, unheard, or unwatched. */
export interface RepoCoverage {
  repo: string;
  watched: number;
  deaf: number;
  dead: number;
}

/** The process kinds the watch reports on. */
export enum TrackedProcessKind {
  ClaudeCli = "claude-cli",
  CodexCli = "codex-cli",
  MuggleMcpServer = "muggle-mcp-server",
  PrWatchLoop = "pr-watch-loop",
}

/** One row of the OS process table, before classification. */
export interface ProcessTableEntry {
  pid: number;
  parentPid: number;
  /** Executable file name, lower-cased with any `.exe` stripped, e.g. `node` or `bash`. */
  executableName: string;
  /** Present only for executables whose command lines the lister keeps; empty otherwise. */
  commandLine: string;
  ageMs?: number;
  /** Physical memory the process holds, when the lister reports it. */
  memoryBytes?: number;
}

/** A process the watch tracks, with what its kind needs to be judged. */
export interface TrackedProcess {
  pid: number;
  parentPid: number;
  kind: TrackedProcessKind;
  ageMs?: number;
  /**
   * True when an ancestor died before the chain reached a Claude or Codex process.
   * Undefined for PR watch loops: Git Bash's exec breaks their Windows parent
   * chain even while the loop is healthy, so ancestry says nothing about them.
   */
  isOrphaned?: boolean;
  /** PR watch loops only: the slot dir name its `--slot` argument names. */
  watchSlotSlug?: string;
}

/** An open PR a PR-watch slot is responsible for. */
export interface SlotPr {
  repo: string;
  number: number;
  url: string;
  headSha?: string;
}

/** What a PR-watch slot's files say, for a slot that still owes a watch. */
export interface WatchSlotRecord {
  slug: string;
  slotDir: string;
  ownerSessionId?: string;
  ownerAgent?: WorkSessionAgent;
  heartbeatMtimeMs?: number;
  /** Whether the slot opted into out-of-session recovery via `watch-registration.json`. */
  isRegistered: boolean;
  openPrs: SlotPr[];
  /** The slot's `last_seen.json` text, empty when it is missing. */
  lastSeenJson: string;
  /** The slot's `followup.log` lines, oldest first. */
  followupLogLines: string[];
  /** Whether the leased loop was started by the watch, which then hears its exit, rather than by a session. */
  isHeardByService: boolean;
  /** What the last loop the watch started printed, until its report reaches the owner. */
  serviceLoopReport?: ServiceLoopReport;
  /** Reports set aside for the owner when a fresh loop took over the PR, until they reach the owner. */
  queuedWakeReport?: ServiceLoopReport;
}

/** Why a loop the watch started ended, read from its output. */
export enum ServiceLoopReportKind {
  /** It found new work on the PR: a review, a comment, red CI, a stale branch. */
  Event = "event",
  /** The PR merged or closed. */
  Terminal = "terminal",
  /** It reached its lifetime cap with nothing to report. */
  Expired = "expired",
  /** Arming or polling failed. */
  Failed = "failed",
  /** No reason printed: still running, or superseded by a newer arm. */
  Silent = "silent",
}

/** The output of the last loop the watch started for a slot. */
export interface ServiceLoopReport {
  kind: ServiceLoopReportKind;
  /** The lines that say why it ended, e.g. `EVENT pr=7 new submitted review id=42`. */
  reportLines: string[];
  writtenAtMs: number;
}

/** A report its owner session has not been woken for, with how long it has waited. */
export interface UndeliveredWake {
  report: ServiceLoopReport;
  ageMs?: number;
}

/** Another slot of the same owner whose report waits, named in a wake so the owner hears every one. */
export interface PendingWakeRef {
  slotSlug: string;
  prNumber: number;
  reportKind: ServiceLoopReportKind;
}

/** Work a PR's watcher gave up on and handed to its owner session. */
export enum OwnerEscalationKind {
  Ci = "ci",
  Conflict = "conflict",
  Reviews = "reviews",
}

/** What a PR's watcher escalated to its owner session on the PR's live head. */
export interface OwnerEscalation {
  kinds: OwnerEscalationKind[];
  /** The watcher's latest escalation line for the PR in `followup.log`, without its timestamp. */
  note?: string;
}

/** The contents of a slot's `watch-registration.json`. */
export interface WatchSlotRegistration {
  registered_at: string;
  registered_by: string;
}

/** GitHub's `mergeable` verdict for a PR. */
export enum PrMergeable {
  Mergeable = "MERGEABLE",
  Conflicting = "CONFLICTING",
  Unknown = "UNKNOWN",
}

/** GitHub's `mergeStateStatus` for a PR. */
export enum PrMergeStateStatus {
  Behind = "BEHIND",
  Blocked = "BLOCKED",
  Clean = "CLEAN",
  Dirty = "DIRTY",
  Draft = "DRAFT",
  HasHooks = "HAS_HOOKS",
  Unknown = "UNKNOWN",
  Unstable = "UNSTABLE",
}

/** GitHub's combined check state for a commit. */
export enum CiRollupState {
  Success = "SUCCESS",
  Failure = "FAILURE",
  Error = "ERROR",
  Pending = "PENDING",
  Expected = "EXPECTED",
}

/** A PR's live state as GitHub reports it. */
export interface PrLiveStatus {
  url: string;
  state: ProviderPrState;
  headSha?: string;
  mergeable?: PrMergeable;
  mergeStateStatus?: PrMergeStateStatus;
  ciRollup?: CiRollupState;
  unresolvedThreadCount: number;
  baseBranch?: string;
}

/** Whether a slot's watch loop is delivering events to a session. */
export enum WatcherLiveness {
  Polling = "polling",
  /** No loop right now, but the heartbeat is recent: a rollover hand-off in progress. */
  Rearming = "rearming",
  Deaf = "deaf",
  Dead = "dead",
}

/** One open PR's slot, judged: who watches it, whether that watch is heard, and what GitHub says. */
export interface WatchSlotAssessment {
  slug: string;
  slotDir: string;
  pr: SlotPr;
  isRegistered: boolean;
  watcher: WatcherLiveness;
  loopPid?: number;
  loopAgeMs?: number;
  heartbeatAgeMs?: number;
  ownerSessionId?: string;
  ownerAgent?: WorkSessionAgent;
  /** Undefined when the owner is unknown or the session listing could not be read. */
  isOwnerSessionActive?: boolean;
  /**
   * True when the owner is running but has held no background command since
   * before the loop started, so the loop it armed is no longer its own — as when
   * a restarted session does not adopt it.
   */
  isLoopDroppedByOwner?: boolean;
  live?: PrLiveStatus;
  /** Undefined when the watcher escalated nothing on the live head. */
  ownerEscalation?: OwnerEscalation;
  isHeardByService: boolean;
  serviceLoopReport?: ServiceLoopReport;
  serviceLoopReportAgeMs?: number;
  queuedWakeReport?: ServiceLoopReport;
  queuedWakeReportAgeMs?: number;
}

/** How loudly a finding is surfaced: alerts notify, warnings and notices only land in the ledger. */
export enum WatchFindingSeverity {
  Alert = "alert",
  Warning = "warning",
  Notice = "notice",
}

/** Every condition the watch reports. */
export enum WatchFindingCode {
  WatcherDead = "WATCHER_DEAD",
  WatcherDeaf = "WATCHER_DEAF",
  CiFailing = "CI_FAILING",
  AwaitingOwner = "AWAITING_OWNER",
  BaseConflict = "BASE_CONFLICT",
  BehindBase = "BEHIND_BASE",
  ReviewThreadsUnresolved = "REVIEW_THREADS_UNRESOLVED",
  PrStatusUnavailable = "PR_STATUS_UNAVAILABLE",
  OrphanedMcpServer = "ORPHANED_MCP_SERVER",
  SlotTerminalUnfinalized = "SLOT_TERMINAL_UNFINALIZED",
  OwnerWakePending = "OWNER_WAKE_PENDING",
  /** A session holds the local E2E slot past the product's idle window with no run in flight. */
  LocalE2eOccupiedIdle = "LOCAL_E2E_OCCUPIED_IDLE",
  /** An open pull request the user authored has no watch and no session to own one. */
  PullRequestUnowned = "PULL_REQUEST_UNOWNED",
  /** A session still has work left after every nudge it gets in a day. */
  SessionStalled = "SESSION_STALLED",
}

/** One condition the watch found this tick. `key` is stable for as long as the condition is the same one. */
export interface WatchFinding {
  key: string;
  code: WatchFindingCode;
  severity: WatchFindingSeverity;
  /** What the finding is about, e.g. `multiplex-ai/muggle-ai-works#547` or `pid 4120`. */
  subject: string;
  message: string;
}

/** Where waking one owner session for its PR's report stands this tick. */
export enum WatcherRecoveryOutcome {
  /** A Codex turn was launched. The owner acknowledges the report by draining and rearming. */
  WakeStarted = "wake-started",
  /** Planned and not yet run; the executor turns it into one of the outcomes below. */
  ResumeDue = "resume-due",
  Resumed = "resumed",
  ResumeFailed = "resume-failed",
  CoolingDown = "cooling-down",
  AttemptsExhausted = "attempts-exhausted",
  DeferredByTickCap = "deferred-by-tick-cap",
  TranscriptMissing = "transcript-missing",
  /** The owner is still running and Claude would not resume it in its workspace, so it was left running. */
  RestartRefused = "restart-refused",
  /** Claude still ran the owner and started a copy of it instead of continuing it; the copy was stopped and removed. */
  ResumeForked = "resume-forked",
  /** The account is at a usage limit that has not reset yet, so a resume would only land on it; held without counting an attempt. */
  AwaitingUsageLimitReset = "awaiting-usage-limit-reset",
}

/** Why a slot's owner session cannot hear what its loop reported. */
export enum OwnerOfflineReason {
  Ended = "ended",
  UsageLimited = "usage-limited",
}

/**
 * An owner session the watch could not wake for a report, and the PR to tell.
 *
 * Output shape: `{ slotSlug: "csv-export", slotDir: "…", pr: { repo: "o/r", number: 7, url: "…" }, reason: "usage-limited", untilMs: 1764622800000 }`
 */
export interface OwnerOfflineNotice {
  slotSlug: string;
  slotDir: string;
  pr: SlotPr;
  reason: OwnerOfflineReason;
  /** When the usage limit lifts; set only for `usage-limited` when the cache names a reset. */
  untilMs?: number;
}

/** One owner session woken for one PR its loop reported on, and how the wake went. */
export interface WatcherRecovery {
  ownerSessionId: string;
  ownerAgent?: WorkSessionAgent;
  slotSlug: string;
  slotDir: string;
  prNumber: number;
  reportKind: ServiceLoopReportKind;
  outcome: WatcherRecoveryOutcome;
  cwd?: string;
  /** Set when the owner is still running, idle between turns: the id `claude stop` takes before the resume. */
  ownerShortId?: string;
  /** Set when the owner's job continued under a newer session id than `ownerSessionId`: the id its exit is awaited by. */
  ownerRunningSessionId?: string;
  /** The owner's other slots whose reports also wait, named in the same wake. */
  otherPendingWakes?: PendingWakeRef[];
}

/** A session to resume in the background, from the project dir its transcript names. */
/** The parts of Claude's record of a background job that decide its name. */
export interface ClaudeJobRecord {
  /** The flags a restart or resume rebuilds the session with. */
  respawnFlags: string[];
  /** The prompt the session was started on. */
  intent?: string;
}

/** What a background session's job record says it is doing; a field is unset where the record lacks it. */
export interface ClaudeJobActivity {
  sessionId?: string;
  name?: string;
  cwd?: string;
  branch?: string;
  /** The claude.ai account the session's Remote Control link belongs to. */
  accountId?: string;
  declaredState?: ClaudeJobState;
  nextStep?: string;
  backgroundTaskCount?: number;
  isSelfWaking?: boolean;
}

/** One Codex session, from its newest rollout. */
export interface CodexSessionRecord extends WorkSession {
  rolloutPath: string;
  rolloutBytes: number;
  lastActivityAtMs: number;
  accountId?: string;
  /** The account's usage as the session last recorded it. */
  usageWindows?: UsageWindow[];
}

/** What the watch reads of one background job record. */
export interface ClaudeJobSummary {
  shortId: string;
  sessionId?: string;
  name?: string;
  /** The worktree the job works in, when Claude records one. */
  worktreePath?: string;
  cwd?: string;
  /** Pull requests the job opened, from its `children`. */
  pullRequestUrls: string[];
  createdAtMs?: number;
}

/** Writes a session's own name into the job `shortId` runs as, right before `claude respawn` or `claude --resume` rebuilds it. */
export type SessionNamePinner = (sessionId: string, shortId: string) => void;

/** Everything a session's own name is recovered from; none of it is made up. */
export interface SessionNameSources {
  shortId: string;
  /** The latest name the user gave it with `/rename`, from its transcript. */
  customTitle?: string;
  job?: ClaudeJobRecord;
  /** The name the running session shows now. */
  registeredName?: string;
}

export interface SessionResumeTarget {
  sessionId: string;
  cwd: string;
  /** The one prompt the resumed session starts on. */
  prompt: string;
  /** Set when the session is still running: the id `claude stop` takes before the resume. */
  runningShortId?: string;
  /** Set when the running job lists under a newer session id than `sessionId`: the id its exit is awaited by. */
  runningSessionId?: string;
}

/** What became of one resume. */
export enum SessionResumeOutcome {
  /** Claude continued the session under its own id. */
  Continued = "continued",
  /** Claude still ran the session and started a copy under a new id. */
  Copied = "copied",
  /** The session still runs, so nothing was resumed. */
  StillRunning = "still-running",
  Failed = "failed",
}

/** One resume's outcome, with the copy it left when Claude started one. */
export interface SessionResumeResult {
  outcome: SessionResumeOutcome;
  /** The id `claude --bg` printed for the copy. */
  copyShortId?: string;
  /** Whether the copy was stopped and removed from the agent view. */
  isCopyRemoved?: boolean;
}

/** Where starting a loop for one slot stands this tick. */
export enum ServiceArmOutcome {
  Armed = "armed",
  ArmFailed = "arm-failed",
  DeferredByTickCap = "deferred-by-tick-cap",
  /** The last loop's undelivered report could not be set aside yet, since that loop still holds its output open. */
  DeferredByReportInUse = "deferred-by-report-in-use",
}

/** One slot whose loop the watch started, out of every session. */
export interface ServiceArm {
  slug: string;
  prUrl: string;
  outcome: ServiceArmOutcome;
}

/**
 * Starts one slot's loop detached from every session, its output written to the
 * slot and the slot claimed for `ownerSessionId`; false when it could not start.
 */
export type ServiceLoopLauncher = (slotDir: string, pr: SlotPr, baseBranch: string, ownerSessionId: string) => boolean;

/** The edges `executeWatcherRecoveries` acts through. */
export interface RecoveryExecutionDeps {
  runCommand: CommandRunner;
  platform?: NodeJS.Platform;
  codexOwners?: ReadonlyMap<string, CodexSessionRecord>;
  claudeProjectsDir: string;
  nowMs: number;
  /** Whether Claude will bring a stopped session back in `cwd`. */
  canRestartIn: (cwd: string) => boolean;
  /** Whether a stopped session's process has exited. */
  waitForExit: (sessionId: string) => boolean;
  /** Whether Claude still runs a process for the session, by its listing or its own registry. */
  isSessionRunning: (sessionId: string) => boolean;
  /** Pins the session's own name into its job record, so the restart about to happen keeps it. */
  pinSessionName: SessionNamePinner;
}

/** Recoveries carried out, the resume attempts to record, and the events to log. */
export interface ExecutedRecoveries {
  recoveries: WatcherRecovery[];
  attemptsByOwner: Record<string, string[]>;
  events: WatchEvent[];
}

/** What the reload fan-out does with one session. */
export enum ReloadAction {
  Respawn = "respawn",
  Defer = "defer",
  NotifyManual = "notify-manual",
  Skip = "skip",
}

/** The fan-out's decision for one Claude session, with the reason shown to the user. */
export interface ReloadDecision {
  sessionId: string;
  shortId?: string;
  name?: string;
  cwd?: string;
  action: ReloadAction;
  reason: string;
}

/** What one reload pass decided and did. */
export interface ReloadReport {
  decisions: ReloadDecision[];
  respawnedSessionIds: string[];
  failedSessionIds: string[];
  /** Sessions left running because their workspace refused a background restart. */
  untrustedSessionIds: string[];
}

/** The reload the fan-out is working through: every session loaded before `changedAtMs` is behind. */
export interface PendingReload {
  changedAtMs: number;
  respawnedSessionIds: string[];
  notifiedSessionIds: string[];
  /** Sessions the fan-out will not touch again for this reload, such as ones in an untrusted workspace. */
  skippedSessionIds: string[];
}

/** A finding that was active at the end of the last tick. */
export interface ActiveFindingRecord {
  code: WatchFindingCode;
  severity: WatchFindingSeverity;
  subject: string;
  message: string;
  firstSeenAt: string;
}

/** A PR GitHub last reported merged or closed, so later ticks can skip asking until a recheck is due. */
export interface TerminalPrRecord {
  state: ProviderPrState;
  checkedAt: string;
}

/** How the active findings moved between the last tick and this one. */
export interface FindingTransitions {
  activeFindings: Record<string, ActiveFindingRecord>;
  raised: WatchFinding[];
  cleared: Array<{ key: string; record: ActiveFindingRecord }>;
}

/** What the watch carries from one tick to the next. */
export interface WatchLedgerState {
  activeFindings: Record<string, ActiveFindingRecord>;
  /** ISO timestamps of resume attempts, per owner session id. */
  recoveryAttemptsByOwner: Record<string, string[]>;
  /** PRs GitHub reported terminal while their slot still lists them open, keyed by PR url. */
  terminalPrsByUrl: Record<string, TerminalPrRecord>;
  /** Kept per target build, so a session handled once for it is never retried or re-notified. */
  pendingReload?: PendingReload;
  /** The Claude login last seen, which decides whose Remote Control a session's link belongs to. */
  claudeLogin?: ClaudeLoginRecord;
  /** ISO timestamps of restarts made to put a session back on Remote Control, per session id. */
  remoteControlRestartsBySession?: Record<string, string[]>;
  /** Continues of sessions a usage limit cut off, per session id. */
  limitResumeAttemptsBySession?: Record<string, LimitResumeAttempt[]>;
  /** ISO timestamps of restarts made to bring a session's Muggle MCP server back, per session id. */
  mcpRecoverRestartsBySession?: Record<string, string[]>;
  /** When each live session was first seen without its Muggle MCP server, per session id; dropped once it has one again. */
  mcpMissingSinceBySession?: Record<string, string>;
  /** ISO timestamps of restores of offline sessions, per session id. */
  restoreRestartsBySession?: Record<string, string[]>;
  /** ISO timestamps of restarts made to align a session's claude.ai title, per session id. */
  titleAlignAttemptsBySession?: Record<string, string[]>;
  /** Wakes of sessions whose background work the low-memory reaper killed, per session id. */
  reapedWorkWakesBySession?: Record<string, ReapedWorkWakeAttempt[]>;
  nudgesBySession?: Record<string, NudgeAttempt[]>;
  /** Where each open pull request's owner was last looked for, keyed by PR url. */
  pullRequestOwnersByUrl?: Record<string, PullRequestOwnerRecord>;
  /** The local E2E slot as the last tick saw it, so the next one logs only changes. */
  localE2e?: LocalE2eLedgerState;
}

/** The turn a usage limit ended: the synthetic notice Claude wrote in its place. */
export interface LimitStop {
  /** The notice entry's `uuid`, which a continue is recorded against. */
  noticeUuid: string;
  noticedAtMs: number;
  /** When the limit that stopped the turn resets, from the notice; unknown on an older notice shape. */
  resetsAtMs?: number;
}

/** One continue of a limit-stopped session. */
export interface LimitResumeAttempt {
  noticeUuid: string;
  at: string;
  /** Whether Claude continued the session; a failed continue counts toward the cap but leaves the notice open. */
  isContinued: boolean;
}

/** What the usage-limit pass does with one limit-stopped session this tick. */
export enum LimitResumeAction {
  Continue = "continue",
  /** The limit has not reset, or the tick's cap is spent: tried again on a later tick. */
  Wait = "wait",
  Skip = "skip",
}

/** The usage-limit pass's decision for one limit-stopped session, with the reason shown to the user. */
export interface LimitResumeDecision {
  sessionId: string;
  shortId?: string;
  name?: string;
  action: LimitResumeAction;
  reason: string;
  noticeUuid: string;
  /** Set when the session runs between turns: the id `claude stop` takes before the continue. */
  runningShortId?: string;
  /** What the continue came to; set only on a `continue` decision once it ran. */
  outcome?: WatcherRecoveryOutcome;
}

/** The usage-limit pass's decisions for this tick. */
export interface LimitResumeReport {
  decisions: LimitResumeDecision[];
}

/** The kinds of line `events.jsonl` holds. */
export enum WatchEventKind {
  WakeStarted = "wake-started",
  Raised = "raised",
  Cleared = "cleared",
  Resumed = "resumed",
  ResumeFailed = "resume-failed",
  ResumeForked = "resume-forked",
  ReloadRequested = "reload-requested",
  Respawned = "respawned",
  RespawnFailed = "respawn-failed",
  RestartRefused = "restart-refused",
  ClosedOut = "closed-out",
  Armed = "armed",
  ArmFailed = "arm-failed",
  OwnerOfflineNoticed = "owner-offline-noticed",
  OwnerOfflineNoticeFailed = "owner-offline-notice-failed",
  /** The path guard refused a filesystem access outside the allowed roots. */
  GuardRefused = "guard-refused",
  /** The program guard refused to start a program outside the allowlist. */
  ExecutableRefused = "executable-refused",
  TitleAligned = "title-aligned",
  Nudged = "nudged",
  PullRequestArmed = "pull-request-armed",
  PullRequestArmFailed = "pull-request-arm-failed",
  SessionHeld = "session-held",
  SessionReleased = "session-released",
  CapabilitySwitched = "capability-switched",
  ServiceInstalled = "service-installed",
  ServiceRemoved = "service-removed",
  TickRequested = "tick-requested",
  RestartRequested = "restart-requested",
  LocalE2eAcquired = "local-e2e-acquired",
  LocalE2eReleased = "local-e2e-released",
  LocalE2eHolderChanged = "local-e2e-holder-changed",
  LocalE2eWaitersChanged = "local-e2e-waiters-changed",
}

/** Who caused a ledger event: the scheduled tick, a command, or the control plane. */
export enum WatchEventSource {
  Tick = "tick",
  Cli = "cli",
  Gui = "gui",
}

/** How many transcript bytes a search may still read; shared across one pass so a backlog spreads over ticks. */
export interface TranscriptReadBudget {
  remainingBytes: number;
}

/** One line of `events.jsonl`. */
export interface WatchEvent {
  at: string;
  kind: WatchEventKind;
  key?: string;
  code?: WatchFindingCode;
  subject?: string;
  message?: string;
  /** Absent on events the tick wrote before sources were recorded. */
  source?: WatchEventSource;
}

/** Everything one tick saw and did, as `status.json` stores it. */
export interface WatchSnapshot {
  takenAt: string;
  /** The muggle works build installed now, when the install log names one. */
  installedVersion?: string;
  sessions: WorkSession[];
  processes: TrackedProcess[];
  slots: WatchSlotAssessment[];
  coverage: RepoCoverage[];
  /** Slots this tick closed out because GitHub reported their PR merged or closed. */
  closedOutSlugs: string[];
  findings: WatchFinding[];
  recoveries: WatcherRecovery[];
  /** Absent from a snapshot an earlier release wrote. */
  serviceArms?: ServiceArm[];
  reload?: ReloadReport;
  /** Absent when the pass did not run: Remote Control at startup is off, the pass is switched off, or there is no claude.ai login. */
  remoteControl?: ReconnectReport;
  limitResumes?: LimitResumeReport;
  /** Absent when the pass did not run: it is switched off, or Claude's session listing could not be read. */
  mcpRecover?: ReconnectReport;
  /** Each capability's switch as this tick read it; absent from a snapshot an earlier release wrote. */
  capabilities?: CapabilityState[];
  /** Free memory when the tick ran, which gates every restart. */
  freeMemoryBytes?: number;
  /** Absent when the capability is off or the full session listing could not be read. */
  restoreSessions?: ReloadReport;
  alignTitles?: TitleAlignReport;
  armPullRequests?: PullRequestArmReport;
  reapedWork?: ReapedWorkReport;
  nudges?: NudgeReport;
  localE2e?: LocalE2eSnapshot;
  keptDownSessions?: KeptDownSession[];
}

/** Where the watch reads its sources and keeps its ledger. */
export interface WatchPaths {
  /** The Muggle data dir, where the local E2E run lock and stack ledger live. */
  muggleDataDir: string;
  watchDir: string;
  slotsDir: string;
  claudeSessionRegistryDir: string;
  claudeProjectsDir: string;
  claudeJobsDir: string;
  claudeInstalledPluginsFile: string;
  claudeGlobalConfigFile: string;
  claudeSettingsFile: string;
  claudeCredentialsFile: string;
  codexSessionsDir: string;
  muggleInstallLogFile: string;
  /** Where the watch quality-of-service ledger lives. */
  watchQosDir: string;
}

/** The Claude login as read from Claude's own files this tick. */
export interface ObservedClaudeLogin {
  /** `oauthAccount.accountUuid` in Claude's global config; unset without a claude.ai login. */
  accountUuid?: string;
  /** When Claude's credentials file was last written; unset where it keeps them elsewhere, such as the macOS Keychain. */
  credentialsWrittenAtMs?: number;
}

/** The login the watch last saw, and since when it has applied. */
export interface ClaudeLoginRecord {
  accountUuid: string;
  /**
   * When this login took effect. Unset for the login the watch found on its
   * first look, since nothing says when that one began.
   */
  effectiveAtMs?: number;
  /** The last tick that read this login. */
  observedAtMs: number;
}

/** What one pass that restarts sessions to reconnect them — to Remote Control or to the Muggle MCP server — found and did. */
export interface ReconnectReport extends ReloadReport {
  /** Live sessions already connected, needing nothing. */
  connectedSessionIds: string[];
}

/** What the Muggle MCP pass plans for this tick, before any restart runs. */
export interface McpRecoverPlan {
  /** Live sessions with a muggle MCP server under them. */
  connectedSessionIds: string[];
  decisions: ReloadDecision[];
  /** The record to keep: when each session still missing its server was first seen so. */
  missingSinceBySession: Record<string, string>;
}

/** A finished child process: its exit code and captured stdout. */
export interface CommandOutcome {
  exitCode: number;
  stdout: string;
  /** Present only when the call asked for stderr apart. */
  stderr?: string;
}

/** Where a spawned command runs. */
export interface CommandOptions {
  cwd?: string;
  /** Return when the process starts. Its caller handles acknowledgment separately. */
  detached?: boolean;
  /** Overrides the runner's default timeout. */
  timeoutMs?: number;
  /** Append stderr to the returned output, for a command whose failures only say why there. */
  isStderrCaptured?: boolean;
  /** Return stderr on its own, for a command whose stdout must stay parseable. */
  isStderrSeparated?: boolean;
  /** The child's whole environment; unset inherits this process's. */
  env?: NodeJS.ProcessEnv;
}

/** What one install, refresh or removal of the watch's scheduled task did. */
export enum WatchServiceInstallOutcome {
  Installed = "installed",
  Refreshed = "refreshed",
  Removed = "removed",
  /** The preference did not call for an install and none was registered to refresh. */
  NotRequested = "not-requested",
  /** The preference is `never`. */
  TurnedOff = "turned-off",
  /** This platform has no installer; the report carries the crontab line instead. */
  Unsupported = "unsupported",
  /** HOME is overridden away from the account's home, so the account's one scheduler entry is left alone. */
  ForeignHome = "foreign-home",
  Failed = "failed",
}

/** The outcome of a watch-service install, with the installer's output or the reason it did not run. */
export interface WatchServiceInstallReport {
  outcome: WatchServiceInstallOutcome;
  detail: string;
}

/** Edges a watch-service install needs. */
export interface WatchServiceInstallDeps {
  platform: NodeJS.Platform;
  runCommand: CommandRunner;
  /** The home this process resolves, which HOME or USERPROFILE can override. */
  homeDir: string;
  /** The OS account's own home, which no environment variable overrides. */
  accountHomeDir: string;
  /** The watch ledger dir; the launcher and its environment are staged in its `bin`. */
  watchDir: string;
  /** The installing shell's environment: its PATH is what the scheduled tick runs with. */
  env: NodeJS.ProcessEnv;
  /** The node binary the scheduled tick runs under. */
  nodePath: string;
  /** POSIX only: the user id launchd's per-user domain is named for. */
  uid?: number;
}

/** The OS scheduler a platform's watch service runs under. */
export enum WatchSchedulerKind {
  TaskScheduler = "task-scheduler",
  Launchd = "launchd",
  SystemdUser = "systemd-user",
  Cron = "cron",
}

/** Everything a POSIX scheduler entry names: the staged launcher and what it runs. */
export interface PosixTickJob {
  launcherPath: string;
  nodePath: string;
  muggleEntry: string;
  intervalSeconds: number;
  /** The service's writable roots; a systemd unit is confined to them, and without them it gets no confinement. */
  readWritePaths?: string[];
}

/** What one scheduler change did, with the line reported to the user. */
export interface SchedulerOutcome {
  isDone: boolean;
  detail: string;
}

/** Where the POSIX scheduler files of one user live. */
export interface PosixSchedulePaths {
  launchdPlistFile: string;
  systemdServiceFile: string;
  systemdTimerFile: string;
  /** Scratch file `crontab` installs the edited table from. */
  crontabStagingFile: string;
}

/** Runs an executable with no shell and no window; null when it could not start or timed out. */
export type CommandRunner = (
  executable: string,
  args: string[],
  options?: CommandOptions,
) => CommandOutcome | null;

/** Shows one desktop notification. Best-effort: the implementation swallows its own failures. */
export type DesktopNotifier = (title: string, lines: string[]) => void;

/** The side-effecting edges a tick runs through, injected so the logic is testable. */
export interface WatchTickDeps {
  nowMs: number;
  platform: NodeJS.Platform;
  paths: WatchPaths;
  runCommand: CommandRunner;
  notify: DesktopNotifier;
  isAutoReloadEnabled: boolean;
  isRecoveryEnabled: boolean;
  /** Whether the tick restarts sessions that are off Remote Control under the current login. */
  isRemoteControlKeptOn: boolean;
  /** Whether a background session a usage limit cut off is continued once the limit resets. */
  isLimitResumeEnabled: boolean;
  /** Whether the tick restarts sessions whose Muggle MCP server is gone. */
  isMcpRecoverEnabled: boolean;
  launchServiceLoop: ServiceLoopLauncher;
  /** Pause between listings while a restart waits for a stopped session to exit; blocks the thread when unset. */
  sleep?: (durationMs: number) => void;
  /** The capability switches from the saved preferences; unset runs none of them and leaves Remote Control to `isRemoteControlKeptOn`. */
  capabilities?: CapabilityState[];
  /** Free memory now, in bytes; the OS's own count when unset. */
  readFreeMemoryBytes?: () => number;
}

/** What one tick hands the watch quality-of-service detector. */
export interface WatchQosTickInput {
  /** Every slot PR judged this tick, terminal ones included, before any is closed out. */
  assessments: WatchSlotAssessment[];
  /** Each slot's `last_seen.json` text, by slot dir. */
  lastSeenJsonBySlotDir: Map<string, string>;
  transitions: FindingTransitions;
  /** The host of each live session, by session id. */
  hostBySessionId: Map<string, WatchQosHost>;
  nowMs: number;
  /** When the ledger first saw a head red, in epoch milliseconds. */
  ciRedObservedAtMs: (prReference: string, headSha: string) => number | undefined;
}
