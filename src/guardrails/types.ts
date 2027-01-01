import type { LeakDeps } from "../brain/leak/types.js";
import type { DeclaredSkip, SkipProbes } from "../e2e-skip/types.js";

/** A heredoc whose body is still to be read: the line that ends it, and the command it feeds. */
export interface ShellHeredoc {
  delimiter: string;
  /** Opened by `<<-`, so its closing line may be indented with tabs. */
  isIndented: boolean;
  readerWords: string[];
}

/**
 * One simple command of a shell script, placed in it.
 *
 * Output shape: `{ words: ["ls", "a b"], operator: "&&", startIndex: 9 }`
 */
export interface ShellStep {
  /** The command's words with quotes removed; a heredoc that feeds a shell is one word holding its body. */
  words: string[];
  /** Every separator between the command before and this one: `&&`, `;`, a newline, a subshell's bracket. */
  operator: string;
  /** Where the command's first word starts in the script. */
  startIndex: number;
  /** Present when a heredoc is the command's input. */
  isFedByHeredoc?: true;
}

/** Whether a path is an existing directory. */
export type DirectoryProbe = (path: string) => boolean;

/**
 * One change a PR or a skip belongs to: a repo, keyed provider-neutrally, and a branch in it.
 *
 * Output shape: `{ repo: "github.com/acme/web", branch: "users/me/fix-login" }`
 */
export interface ChangeIdentity {
  repo: string;
  branch: string;
}

/**
 * One repo of a multi-repo wave, as its slot's `state.md` records it; `prNumber` is absent until its PR is open.
 *
 * Output shape: `{ repo: "acme/web", branch: "users/me/fix-login", prNumber: 12 }`
 */
export interface WaveMember {
  repo: string;
  branch: string;
  prNumber?: number;
}

/** The lookups resolving a working tree's change needs: its git files first, git itself for what they leave open. */
export type TreeChangeProbes = Pick<SkipProbes, "readTextFile" | "runGit">;

/**
 * The upgrade the session upkeep found, both versions on the installed build's release lane.
 *
 * Output shape: `{ installedVersion: "5.32.0", latestVersion: "5.33.0" }`
 */
export interface AvailableUpgrade {
  installedVersion: string;
  latestVersion: string;
}

/** One hook firing for a skill: the skill, the tool that announced it, and the skill the session last recorded. */
export interface SkillAnnouncement {
  skillName: string;
  toolName: string | undefined;
  previousSkillName: string | undefined;
}

export interface GuardrailState {
  sessionId: string;
  generation?: number;
  /** Every PR the session opened, whosever work it is. */
  prsHandled: string[];
  /** The handled PRs that are Muggle's. Absent in a session from before ownership was recorded. */
  mugglePrs?: string[];
  /** A unit-test pass the E2E gate covers; a pass on work it does not cover is never recorded. */
  unitTestsGreen?: boolean;
  e2eRun?: boolean;
  e2eSkipped?: boolean;
  e2eSkipCycleScoped?: boolean;
  /**
   * The latest accepted environment skip, kept so the PRs of the change it was
   * verified for carry it: one opened later for the same change is settled
   * with it, and the walkthrough gate holds the turn until each covered PR's
   * comment shows it.
   */
  e2eSkipDeclaration?: DeclaredSkip;
  /** The change `e2eSkipDeclaration` was verified for: its working tree's repo and checked-out branch. */
  e2eSkipVerifiedChange?: ChangeIdentity;
  /** Every PR a skip has been applied to this session; a skip marker on one of these settles it. */
  e2eSkipCoveredPrs?: string[];
  /** The change behind each PR this session opened, recorded only when its head branch was known. */
  prChanges?: Record<string, ChangeIdentity>;
  /** The changes an acceptance run tested this session, recorded only when known. */
  e2eTestedChanges?: ChangeIdentity[];
  /** Every PR in play was last seen carrying the skip's record; a PR opened since clears it. */
  e2eSkipSettledOnPrs?: boolean;
  e2eBlockCount?: number;
  /** The build router has spoken for this session, or the user chose muggle-do before it could. */
  buildIntentRouted?: boolean;
  /** Muggle's build cycle was entered and no background run took it over, so its PR is owed. */
  muggleBuildEntered?: boolean;
  terminalPending?: number[];
  terminalHandled?: number[];
  terminalBlockCount?: number;
  watchSkipped?: boolean;
  watchBlockCount?: number;
  watchFollowThroughBlockCount?: number;
  watchHeldPrNumbers?: number[];
  buildSkipped?: boolean;
  buildBlockCount?: number;
  walkthroughPostedAt?: number;
  walkthroughPostedPrUrls?: string[];
  walkthroughsVerified?: boolean;
  walkthroughSkipped?: boolean;
  e2eDelegations?: E2eDelegation[];
  walkthroughBlockCount?: number;
  lastInvokedSkillName?: string;
  mandatoryStages?: string[];
  stagesRead?: string[];
  stageSkipped?: boolean;
  stageBlockCount?: number;
  classifiedTestCaseIds?: string[];
  classificationSkipped?: boolean;
  failedRuns?: string[];
  debuggedRuns?: string[];
  debugSkipped?: boolean;
  debugBlockCount?: number;
  commentReplySkipped?: boolean;
  commentReplyBlockCount?: number;
  capabilityClaimNudged?: boolean;
  e2eReleased?: boolean;
  terminalReleased?: boolean;
  watchReleased?: boolean;
  walkthroughReleased?: boolean;
  commentReplyReleased?: boolean;
  stageReleased?: boolean;
  debugReleased?: boolean;
  /** Consecutive turn ends the question gate blocked; back to 0 once a turn ends without a question. */
  questionGateBlockCount?: number;
  /** Consecutive turn ends the reaped-work gate blocked; back to 0 once the stopped work is restarted or held. */
  reapedWorkBlockCount?: number;
  /** Consecutive turn ends the build-after-design gate blocked; back to 0 once every owed build started or is held. */
  buildAfterDesignBlockCount?: number;
  /** PR numbers whose design builds the user held with their own `HOLD BUILD #<n>`. */
  buildHeldPrNumbers?: number[];
}

/** A background acceptance-tester or do-runner that drives E2E, and the PRs it owns. */
export interface E2eDelegation {
  dispatchedAt: number;
  prUrls: string[];
  /** Branch prefixes of a background do-runner's cycle; its PRs do not exist yet when it is dispatched. */
  branchPrefixes?: string[];
  /** How long the delegation counts as in flight; absent means the acceptance-tester window. */
  windowMs?: number;
}

/** Outcome of the mandatory-stage Stop gate for a turn end. */
export enum StageGateAction {
  Block = "block",
  Release = "release",
  None = "none",
}

/** A mandatory-stage gate decision: the action, the running block count, and the declared stage files still unread. */
export interface StageGateDecision {
  action: StageGateAction;
  blockCount: number;
  unread: string[];
}

/** Whether the pre-execution-classification gate lets an execution through, and the test case it judged. */
export interface ClassificationGateDecision {
  deny: boolean;
  testCaseId?: string;
}

/** Outcome of the debug-path Stop gate for a turn end. */
export enum DebugGateAction {
  Block = "block",
  Release = "release",
  None = "none",
}

/** A debug-path gate decision: the action, the running block count, and the failed runs with no debug evidence. */
export interface DebugGateDecision {
  action: DebugGateAction;
  blockCount: number;
  undebugged: string[];
}

/** Outcome of the walkthrough-post Stop gate for a turn end. */
export enum WalkthroughGateAction {
  Block = "block",
  Release = "release",
  None = "none",
}

/** A walkthrough gate decision: the action, the running block count, and the PR urls still missing a walkthrough. */
export interface WalkthroughGateDecision {
  action: WalkthroughGateAction;
  blockCount: number;
  owed: string[];
}

/** Which of the PRs in play a walkthrough scan checks, decided by whose work each one is. */
export interface WalkthroughScope {
  isPrInScope: (prUrl: string) => boolean;
  /** Whether the working branch's PR belongs to the change that was tested or skipped. */
  isBranchPrInScope: boolean;
}

/** A walkthrough scan finished off the hook path, with the session's handled PRs it was run for and when it began. */
export interface CachedWalkthroughScan {
  prsHandled: string[];
  owed: string[];
  verified: string[];
  startedAt?: number;
}

/** Work a hook hands to a detached run of the guardrails CLI, because it waits on the network or on a contended lock. */
export enum GuardrailBackgroundJob {
  ScanWalkthroughs = "scan-walkthroughs",
  ReserveWalkthroughComment = "reserve-walkthrough-comment",
  SettleWalkthroughSkipped = "settle-walkthrough-skipped",
  SettleBranchWalkthroughSkipped = "settle-branch-walkthrough-skipped",
  SettleWalkthroughNoAppLogicChange = "settle-walkthrough-no-app-logic-change",
  NoteWalkthroughRerun = "note-walkthrough-rerun",
  NoteWalkthroughProgress = "note-walkthrough-progress",
  ScanWatchPrStates = "scan-watch-pr-states",
  CommitDeferredState = "commit-deferred-state",
}

/** A test run one tool call stands for, as the E2E gate folds it into session state. */
export interface RecordedRun {
  unitTestPassed?: boolean;
  e2eRan?: boolean;
  e2eSkipped?: boolean;
  e2eSkipCycleScoped?: boolean;
}

/** Which recorded change a {@link StateMutation} carries. */
export enum StateMutationKind {
  ToolOutcome = "tool-outcome",
  SkillInvocation = "skill-invocation",
  PrOpened = "pr-opened",
  PrTerminal = "pr-terminal",
  PrReopened = "pr-reopened",
  NextOptionsOffered = "next-options-offered",
  E2eDelegation = "e2e-delegation",
  WatchFollowThrough = "watch-follow-through",
  StageReads = "stage-reads",
  MugglePrs = "muggle-prs",
  StageSignals = "stage-signals",
  Fields = "fields",
}

/**
 * What one observed tool call records: its test run, an accepted E2E skip and the change it was verified
 * for, the skip markers it carried, a posted walkthrough and when, a failed Muggle run.
 */
export interface ToolOutcomeMutation {
  kind: StateMutationKind.ToolOutcome;
  run: RecordedRun;
  acceptedSkip: DeclaredSkip | null;
  /** Set only for an environment skip declared from a working tree whose change could be resolved. */
  skipVerifiedChange?: ChangeIdentity;
  isWatchSkip: boolean;
  isBuildSkip: boolean;
  isWalkthroughPosted: boolean;
  walkthroughPostedAt: number;
  walkthroughPostTargets: string[];
  isWalkthroughSkip: boolean;
  failedRunId?: string;
  /** The change an acceptance run tested, when its working tree's could be resolved. */
  testedChange?: ChangeIdentity;
}

/** A PR the session just opened, and the change it belongs to when its head branch is known. */
export interface PrOpenedMutation {
  kind: StateMutationKind.PrOpened;
  prUrl: string;
  prChange?: ChangeIdentity;
  /** The handled PRs now known to be Muggle's, this one included when it is. Absent in a mutation an earlier release deferred. */
  mugglePrUrls?: string[];
}

/** Handled PRs that became Muggle's after they were opened, as asking for a watch makes them. */
export interface MugglePrsMutation {
  kind: StateMutationKind.MugglePrs;
  prUrls: string[];
}

/** A PR that went terminal (merged or closed), arming the post-merge handoff for it. */
export interface PrTerminalMutation {
  kind: StateMutationKind.PrTerminal;
  prNumber: number;
}

/** A terminal PR reopened, retracting its post-merge handoff. */
export interface PrReopenedMutation {
  kind: StateMutationKind.PrReopened;
  prNumber: number;
}

/** The next-options offer that ends the post-merge handoff of every pending terminal PR. */
export interface NextOptionsOfferedMutation {
  kind: StateMutationKind.NextOptionsOffered;
}

/** An acceptance run handed to a background agent. */
export interface E2eDelegationMutation {
  kind: StateMutationKind.E2eDelegation;
  delegation: E2eDelegation;
}

/** The PRs the user held from watcher follow-through, and the gate's block count for this turn end. */
export interface WatchFollowThroughMutation {
  kind: StateMutationKind.WatchFollowThrough;
  heldPrNumbers: number[];
  blockCount: number;
}

/** A skill the session invoked, the mandatory stage files it declares, and the run its emit stands for. */
export interface SkillInvocationMutation {
  kind: StateMutationKind.SkillInvocation;
  skillName: string;
  stagePaths: string[];
  emittedRun: RecordedRun;
  /** The change a muggle-test emit stands for, when its working tree's could be resolved. */
  testedChange?: ChangeIdentity;
  /** The skill is muggle-do, invoked with a task to build. */
  isBuildEntry: boolean;
}

/** The skills-tree files one tool call opened. */
export interface StageReadsMutation {
  kind: StateMutationKind.StageReads;
  readPaths: string[];
  /** The plugin skills root a read route entry file must sit under to declare its stages; absent, no route declares any. */
  skillsRootDir?: string;
  /** The reads open muggle-do's forward pipeline. */
  isBuildEntry: boolean;
}

/** The stage, classification and debug-path signals one tool call carried. */
export interface StageSignalsMutation {
  kind: StateMutationKind.StageSignals;
  isStageSkip: boolean;
  isClassificationSkip: boolean;
  /** The command, kept only when it declares a debug skip: the runs it names are matched against the committed state. */
  debugSkipCommand?: string;
  classifiedTestCaseId?: string;
  debugEvidenceRunIds: string[];
}

/** Top-level fields set to fixed values, such as a gate's release stamp or its block count. */
export interface FieldsMutation {
  kind: StateMutationKind.Fields;
  fields: Partial<GuardrailState>;
}

/**
 * A session-state change as data rather than a closure, so a write that cannot take the session's
 * lock within a hook's wait can be persisted and committed later instead of being lost.
 */
export type StateMutation =
  | ToolOutcomeMutation
  | SkillInvocationMutation
  | PrOpenedMutation
  | PrTerminalMutation
  | PrReopenedMutation
  | NextOptionsOfferedMutation
  | E2eDelegationMutation
  | WatchFollowThroughMutation
  | StageReadsMutation
  | MugglePrsMutation
  | StageSignalsMutation
  | FieldsMutation;

/** Outcome of the watcher-arm Stop gate for a turn end. */
export enum WatchGateAction {
  Block = "block",
  Release = "release",
  None = "none",
}

export enum BuildFollowthroughAction {
  Block = "block",
  Release = "release",
  None = "none",
}

export interface BuildFollowthroughDecision {
  action: BuildFollowthroughAction;
  blockCount: number;
}

/** A watcher-arm gate decision: the action, the running block count, and the opened PR urls that still owe a live watch. */
export interface WatchGateDecision {
  action: WatchGateAction;
  blockCount: number;
  unwatched: string[];
}

/** The watcher dispatch a slot's due work calls for. */
export enum OwedWatchWorkKind {
  Rebase = "rebase",
  FixCi = "fix-ci",
  /** A muggle watch service report on the PR never reached this session. */
  PendingWake = "pending-wake",
  /** Review feedback the arm found that `last_seen.json` still records neither handled nor escalated. */
  ReviewFeedback = "review-feedback",
}

/** One piece of work a watch this session owns found due and nothing ever attempted. */
export interface OwedWatchWork {
  kind: OwedWatchWorkKind;
  slug: string;
  prUrl: string;
  prNumber: number;
  /** The `<head>..<base-tip>` key a rebase is due on, the head whose CI is red, the undelivered report's line, or the unhandled feedback (`reviews=[41] conversation=[9]`). */
  dueOn: string;
}

/** Outcome of the watcher follow-through Stop gate. It has no release: only an attempt, a new head, or the user's hold clears it. */
export enum WatchFollowThroughAction {
  Block = "block",
  None = "none",
}

/** A follow-through gate decision: the action, the running block count, and the owed work not under a user hold. */
export interface WatchFollowThroughDecision {
  action: WatchFollowThroughAction;
  blockCount: number;
  owed: OwedWatchWork[];
}

/**
 * One spec's build as a chat-ledger record lists it.
 *
 * Output shape: `{ spec: "docs/designs/local-mode-charging.md", buildSlug: "local-mode-charging", startedAt: null, decision: null }`
 */
export interface LedgerDesignBuild {
  spec?: string;
  buildSlug?: string;
  /** ISO-8601, written when cleanup started the build; null until then. */
  startedAt?: string | null;
  /** The decision id posted under `autoBuildAfterDesign=ask`. */
  decision?: string | null;
  /** Why the build was settled without starting, under `ask`; null until then. */
  notStarted?: BuildNotStartedReason | null;
}

/** Why a build decision under `autoBuildAfterDesign=ask` ended without a build. */
export enum BuildNotStartedReason {
  /** The owner answered with something other than starting the build. */
  Declined = "declined",
  /** The merged PR's build decision watch reached its `expires_at` unanswered. */
  Expired = "expired",
}

/** The fields of a chat-ledger terminal record the build-after-design gate reads. */
export interface LedgerDesignRecord {
  pr?: unknown;
  prUrl?: unknown;
  state?: unknown;
  title?: unknown;
  designSpec?: unknown;
  designBuilds?: unknown;
}

/** One build a merged design spec owes: the PR it merged in, and the dispatch that starts it. */
export interface OwedDesignBuild {
  prUrl: string;
  prNumber: number;
  /** The spec's repo-relative path; absent when the record lists no builds. */
  spec?: string;
  buildSlug?: string;
  /** The `muggle-do` arguments that start the build. */
  dispatchArguments: string;
}

/** Outcome of the build-after-design Stop gate. No release: only the build itself, a hold, or the preference clears it. */
export enum BuildAfterDesignAction {
  Block = "block",
  None = "none",
}

/** A build-after-design decision: the action, the running block count, and the builds owed outside a user hold. */
export interface BuildAfterDesignDecision {
  action: BuildAfterDesignAction;
  blockCount: number;
  owed: OwedDesignBuild[];
}

/** What one muggle-do session slot says about the watch on its PR. */
export enum WatchSlotStatus {
  Live = "live",
  Terminal = "terminal",
  Stopped = "stopped",
  Stale = "stale",
}

/** The on-disk facts the watcher-arm gate reads from one session slot. */
export interface WatchSlotEvidence {
  isStopped: boolean;
  isFinalized: boolean;
  recordedPrState?: string;
  heartbeatMtimeMs?: number;
}

/** A PR's state as the provider reports it, or that the lookup could not reach the provider. */
export enum ProviderPrState {
  Open = "OPEN",
  Merged = "MERGED",
  Closed = "CLOSED",
  Unreachable = "UNREACHABLE",
}

/** The last provider lookup of a session's unwatched PRs, keyed by PR url. */
export interface CachedPrStateScan {
  states: Record<string, ProviderPrState>;
}

export enum PrTerminalVerdict {
  Merged = "merged",
  Closed = "closed",
}

export interface PrTerminalEvent {
  prNumber: number;
  verdict: PrTerminalVerdict;
  /** The `owner/repo` the forge's line names; older `gh` prints none. */
  repoPath?: string;
  /** Muggle's own watch printed the line. */
  isWatchReport?: boolean;
}

export enum PrTerminalGateAction {
  Block = "block",
  Release = "release",
  None = "none",
}

export interface PrTerminalGateDecision {
  action: PrTerminalGateAction;
  blockCount: number;
}

/** The forge whose review-thread resolve call a Bash command was about to make. */
export enum ReviewThreadProvider {
  GitHub = "github",
  GitLab = "gitlab",
}

/** Outcome of the comment-reply Stop gate for a turn end. */
export enum CommentReplyGateAction {
  Block = "block",
  Release = "release",
  None = "none",
}

/** A comment-reply gate decision: the action, the running block count, and the review comments still awaiting a threaded reply. */
export interface CommentReplyGateDecision {
  action: CommentReplyGateAction;
  blockCount: number;
  unanswered: string[];
}

export interface HookInput {
  session_id?: string;
  cwd?: string;
  tool_name?: string;
  tool_input?: ToolInput;
  // `content` is unknown because an MCP tool's result is structured — usually an
  // array of typed parts, not a string. Readers must narrow rather than assume.
  tool_response?: { stdout?: string; stderr?: string; output?: string; content?: unknown };
  prompt?: string;
  // The closing message of the turn a Stop hook judges. Codex always sends it;
  // Claude Code may omit it, so a gate that judges what the user was actually
  // told falls back to reading the turn out of the JSONL transcript.
  last_assistant_message?: string;
  transcript_path?: string;
  hook_event_name?: string;
  tool_use_id?: string;
  /** The subagent a call was made in; absent in the session's own thread. */
  agent_type?: string;
}

/** The subset of tool inputs the guardrails read. Indexed because the Skill tool's skill-name key differs by harness version (see SKILL_NAME_INPUT_KEYS). */
export interface ToolInput {
  command?: string;
  skill?: string;
  /** Skill: what the skill was invoked with. */
  args?: string;
  skillName?: string;
  name?: string;
  file_path?: string;
  eventType?: string;
  testCaseId?: string;
  runId?: string;
  testCase?: { id?: string; title?: string };
  testScript?: { testCaseId?: string; name?: string };
  // A local Muggle execution names the working tree it tests, which may not be the session's own.
  cwd?: string;
  subagent_type?: string;
  prompt?: string;
  /** Write: the file's whole new contents. */
  content?: string;
  /** Edit: the text replaced and its replacement. */
  old_string?: string;
  new_string?: string;
  replace_all?: boolean;
  /** MultiEdit: edits applied in order. */
  edits?: FileEditStep[];
}

/** One replacement of an Edit or MultiEdit call. */
export interface FileEditStep {
  old_string?: string;
  new_string?: string;
  replace_all?: boolean;
}

/** Reads a file's current text; null when it does not exist yet. */
export type CurrentTextReader = (filePath: string) => string | null;

/** Why a write to a prepare tracking file would defeat the stack lease. */
export enum LeaseBypassKind {
  /** Sets `external: true` on a service prepare launched. */
  ExternalOnLaunchedService = "external-on-launched-service",
  /** Moves a running service's `startedAt` later, restarting the lease's no-run window. */
  StartedAtMovedForward = "started-at-moved-forward",
  /** A shell command sets `external` true in the tracking directory. */
  ShellTrackingRewrite = "shell-tracking-rewrite",
}

/** A lease-bypass gate verdict: whether to deny the tool call, why, and the instruction handed back when denied. */
export interface LeaseBypassVerdict {
  deny: boolean;
  kind?: LeaseBypassKind;
  reason?: string;
}

/** Any one hook response a guardrail handler emits, parsed back so several can be merged into one. */
export interface GuardrailHookOutput {
  decision?: string;
  reason?: string;
  additional_context?: string;
  hookSpecificOutput?: {
    hookEventName?: string;
    additionalContext?: string;
    permissionDecision?: string;
    permissionDecisionReason?: string;
    decision?: { behavior?: string };
  };
}

/** What the e2e Stop gate's reason is worded from: the block it is, and the user's resolved preferences. */
export interface E2eOwedReasonInput {
  blockCount: number;
  maxBlocks: number;
  autoE2ETest: string | undefined;
  postPRVisualWalkthrough: string | undefined;
  /** Whether the user's own preferences file sets `autoE2ETest=always`, which only an explicit choice may make binding. */
  isE2eMandatedByUser: boolean;
  /** The acceptance-run skill as the firing host invokes it, e.g. `/muggle:muggle-test`. */
  muggleTestSkill: string;
  /** The walkthrough skill as the firing host invokes it, e.g. `/muggle:muggle-pr-visual-walkthrough`. */
  walkthroughSkill: string;
}

/** How the transcript says Claude Code ended a synchronous guardrail hook's run. */
export enum SyncHookOutcome {
  /** The run finished inside its timeout, so whatever it printed reached the model. */
  Delivered = "delivered",
  /** Claude Code killed the run at its timeout and discarded its output. */
  Cancelled = "cancelled",
  /** No outcome was recorded in time, or the event's transcript line could not be found. */
  Unrecorded = "unrecorded",
}

/** The hook output a synchronous guardrail run computed, saved beside the session state for its rewake companion. */
export interface SyncHookOutputRecord {
  /** Digest of the raw hook payload, which the companion receives byte for byte too. */
  payloadDigest: string;
  hookOutput: string;
}

/** A hook-run record Claude Code writes into the session transcript as an `attachment`. */
export interface TranscriptHookRecord {
  type: string;
  hookEvent?: string;
  /** Present on records of a command hook's run; absent on the context and block records that carry its output. */
  command?: string;
}

/** A guardrail recorder run Claude Code cancelled, rebuilt from the transcript so it can be replayed. */
export interface CancelledRecorderEvent {
  /** The uuid of the transcript line recording the cancellation, which the reconcile watermark stores. */
  recordUuid: string;
  /** The cancelled hooks.json command, naming the scripts whose recorders replay. */
  command: string;
  /** The PostToolUse payload Claude Code sent the cancelled run, rebuilt from the tool call and its result. */
  replayPayload: HookInput;
}

/** One block of a transcript message's content: a tool call, a tool result, or text. */
export interface TranscriptContentBlock {
  type?: string;
  id?: string;
  name?: string;
  input?: ToolInput;
  tool_use_id?: string;
  content?: unknown;
}

/** One parsed line of the Claude Code JSONL transcript, reduced to the fields the reconcile reads. */
export interface TranscriptLine {
  uuid?: string;
  cwd?: string;
  message?: { content?: unknown };
  /** The structured result Claude Code handed the tool's PostToolUse hook, kept beside the result block. */
  toolUseResult?: unknown;
  attachment?: TranscriptHookRecord & { toolUseID?: string };
}

/** A tool call as the transcript records it: the tool's name and the input it was called with. */
export interface TranscriptToolCall {
  name?: string;
  input?: ToolInput;
}

/** Outcome of the question Stop gate for a turn end. */
export enum QuestionGateAction {
  Block = "block",
  Release = "release",
  None = "none",
}

/** A question-gate decision: the action and the running block count it leaves. */
export interface QuestionGateDecision {
  action: QuestionGateAction;
  blockCount: number;
}

/**
 * A spec-document decision `muggle decision post` printed this turn.
 *
 * Output shape: `{ decisionId: "e2e-repair", documentPath: "docs/specs/fix login.md" }`
 */
export interface SpecDecisionPost {
  decisionId: string;
  documentPath: string;
}

/**
 * A Linear issue decision `muggle decision post` printed this turn.
 *
 * Output shape: `{ decisionId: "e2e-repair", issueIdentifier: "ENG-123" }`
 */
export interface TicketDecisionPost {
  decisionId: string;
  issueIdentifier: string;
}

/** What the question gate judges a turn end on. */
export interface QuestionGateEvidence {
  isSlotActive: boolean;
  /** The session is doing Muggle work and the user set `chatQuestions=never`. */
  isChatQuestionBarred: boolean;
  isQuestionEnding: boolean;
  isDecisionPostedThisTurn: boolean;
}

/** A background task Claude Code's low-memory reaper stopped, as its notification names it. */
export interface ReapedTaskNotice {
  taskId: string;
  /** The command or description the notice quotes, on one line. */
  killedWorkLabel: string;
}

/** The reap notices nothing restarted since the session last started background work, and whether the user held them. */
export interface ReapedWorkEpisode {
  unrestartedNotices: ReapedTaskNotice[];
  isHeldByUser: boolean;
}

/** Outcome of the reaped-work Stop gate. It has no release: only a background launch or the user's hold clears it. */
export enum ReapedWorkAction {
  Block = "block",
  None = "none",
}

/** What the reaped-work gate does at a turn end, its running block count, and the work still stopped. */
export interface ReapedWorkDecision {
  action: ReapedWorkAction;
  blockCount: number;
  unrestartedNotices: ReapedTaskNotice[];
}

/** A command that runs before another one. */
export type EarlierStep = Pick<ShellStep, "words" | "isFedByHeredoc">;

/** A simple command found in a shell call, and where it runs. */
export interface LocatedCommand {
  words: string[];
  /** Undefined when a move before it cannot be followed. */
  directory?: string;
  /** What the same call runs before it, around a nested shell included. */
  earlierSteps: EarlierStep[];
}

/** The edges the brain gate acts through. */
export interface BrainLeakGateDeps extends LeakDeps {
  sessionsPath?: string;
}
