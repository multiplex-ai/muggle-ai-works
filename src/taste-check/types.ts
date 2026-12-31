/**
 * Shapes for the artifact check: what an agent made, the findings judged against its taste, and the check's state.
 */

import type { SpawnSyncOptionsWithStringEncoding } from "child_process";
import type { HostId } from "../../packages/mcps/src/shared/hosts/types.js";
import type {
  TasteApplicationOutcome,
  TasteKeptViolationReason,
} from "../../packages/mcps/src/shared/taste-profile/effect/types.js";
import type {
  ITasteCustomDiscipline,
  ITastePreferenceExamples,
  TasteDiscipline,
  TasteDisciplineId,
  TasteSubject,
} from "../../packages/mcps/src/shared/taste-profile/types.js";
import type { SmallModelImage } from "../taste-capture/types.js";

/**
 * One session's check files.
 *
 * Output shape: `{ eventsPath: "/home/u/.muggle-ai/taste-check/s1.events.jsonl", ledgerPath: "…/s1.ledger.json", … }`
 */
export interface ITasteCheckSessionPaths {
  eventsPath: string;
  ledgerPath: string;
  pendingPath: string;
  quietDuePath: string;
  undeliveredPath: string;
  holdingPath: string;
  lockPath: string;
  requestPath: string;
  touchedDir: string;
}

/** How an agent made an artifact. */
export enum TasteArtifactKind {
  /** A file it created or changed through a file tool or a command. */
  File = "File",
  /** Text it published through a code-host command: a pull request description, a comment, release notes. */
  PublishedText = "PublishedText",
  /** The screens a local acceptance run captured. */
  RunScreens = "RunScreens",
}

/** What the judge is shown of an artifact. */
export enum TasteArtifactMedium {
  Text = "Text",
  Image = "Image",
  Video = "Video",
  Screens = "Screens",
}

/** Where a recorded touch of an artifact came from. */
export enum TasteArtifactSource {
  /** The agent's file tools: Write, Edit, MultiEdit, NotebookEdit. */
  FileTool = "FileTool",
  /** A path a shell command named as its output. */
  Command = "Command",
  /** Text a code-host command published. */
  Published = "Published",
  /** A local acceptance run. */
  LocalRun = "LocalRun",
  /** A file the turn's change set found changed, for a host that reports no edit events. */
  ChangeSet = "ChangeSet",
  /** An artifact named to the on-demand check tool. */
  OnDemand = "OnDemand",
}

/** What started a check. */
export enum TasteCheckTrigger {
  /** The agent's turn ended. */
  TurnEnd = "TurnEnd",
  /** An artifact went untouched for the quiet period inside a long turn. */
  QuietPeriod = "QuietPeriod",
  /** The agent ran the check itself, through the tool. */
  OnDemand = "OnDemand",
}

/**
 * What an artifact's kind gives it, with no model call.
 *
 * Output shape: `{ kind: TasteArtifactKind.File, medium: TasteArtifactMedium.Text, disciplineId: TasteDiscipline.Writing }`
 */
export interface ITasteArtifactKindResolution {
  kind: TasteArtifactKind;
  medium: TasteArtifactMedium;
  disciplineId: TasteDiscipline;
}

/** One artifact a touch names, before the ledger merges it. */
export interface ITasteArtifactTouch extends ITasteArtifactKindResolution {
  artifactRef: string;
  source: TasteArtifactSource;
  publishedText?: string;
  runId?: string;
  /** Unix seconds of the touch. */
  at: number;
}

/** One touch of an artifact as the hooks journal it, before the check folds it into the ledger. */
export interface ITasteArtifactEvent {
  source: TasteArtifactSource;
  /** Absolute or working-directory-relative path of a file. */
  path?: string;
  /** Where a published text lives: the pull request, issue or comment URL the command printed. */
  ref?: string;
  /** The published text itself. */
  text?: string;
  /** Run id of a local acceptance run. */
  runId?: string;
  /** The shell command that ran, JSON-decoded; its outputs and published text are read from it when the check folds it in. */
  command?: string;
  /** The first published URL the command printed. */
  url?: string;
  /** The tool call's id; one call journaled twice is folded in once. */
  toolUseId?: string;
  /** The discipline a deliverable check names for what it hands the tool, over the one its kind gives. */
  disciplineId?: TasteDiscipline;
  /** The working directory the event happened in. */
  cwd?: string;
  /** Unix seconds of the event. */
  at: number;
}

/** One artifact the session touched, as the ledger keeps it. */
export interface ITasteArtifactRecord {
  /** Absolute file path, published text's URL or key, or `run:<runId>`. */
  artifactRef: string;
  kind: TasteArtifactKind;
  medium: TasteArtifactMedium;
  /** Discipline the artifact's kind gives it, with no model call. */
  disciplineId: TasteDisciplineId;
  source: TasteArtifactSource;
  /** ISO-8601 time the session first touched it. */
  firstTouchedAt: string;
  /** ISO-8601 time the session last touched it. */
  lastTouchedAt: string;
  /** The text a command published; files are read when judged. */
  publishedText?: string;
  /** Run id of a local acceptance run. */
  runId?: string;
  /** Content hash of the version last judged; absent until judged. */
  checkedContentHash?: string;
  /** Text of the version last judged, up to the per-artifact bound, so the next check sees what changed. */
  checkedText?: string;
  /** ISO-8601 time it was last judged. */
  checkedAt?: string;
}

/** Why an artifact is not judged this time. */
export enum TasteArtifactReadSkip {
  /** Its content is what was last judged. */
  Unchanged = "Unchanged",
  /** It no longer exists; deleting is not making. */
  Gone = "Gone",
  /** Nothing in it can be shown yet, such as a run whose screens are not saved. */
  NotReady = "NotReady",
  /** Its frames could not be sampled. */
  FramesUnavailable = "FramesUnavailable",
}

/** One preference judged against one artifact. */
export interface ITasteCheckFinding {
  /** `tf_` plus 8 lowercase hex characters; the agent names it to keep a violation. */
  findingId: string;
  artifactRef: string;
  preferenceId: string;
  /** Discipline the artifact was judged as. */
  disciplineId: TasteDisciplineId;
  outcome: TasteApplicationOutcome;
  /** What the artifact shows, in the judge's words. */
  shows: string;
  /** The preference's rule, for the agent. */
  statement: string;
  /** Content hash of the version judged. */
  contentHash: string;
  /** A run's screens show more than the change, so their findings never hold the turn. */
  isAdvisory: boolean;
  /** ISO-8601 time of the judgment; the application recorded for it carries the same time. */
  judgedAt: string;
}

/** A violation the agent kept, with why. */
export interface ITasteKeptViolation {
  findingId: string;
  reason: TasteKeptViolationReason;
  note: string;
}

/** The artifact check's state for one session. Muggle's own state: never an artifact itself. */
export interface ITasteCheckLedger {
  sessionId: string;
  /** Working directory the session's first event named. */
  cwd?: string;
  createdAt: string;
  updatedAt: string;
  /** Artifacts by `artifactRef`. */
  artifacts: Record<string, ITasteArtifactRecord>;
  /** Violations not yet fixed or kept. */
  openFindings: ITasteCheckFinding[];
  /** Holds placed on the open violations; the hold releases after the budget. */
  blockCount: number;
  /** Bytes of the event journal already folded in. */
  eventsOffset: number;
  /** Violations the current holds were placed on; a new one starts a new batch and a new block budget. */
  heldFindingIds: string[];
  /** ISO-8601 time the last turn ended, where the next turn's change set starts. */
  lastTurnEndAt?: string;
  /** ISO-8601 time of the last check. */
  lastCheckedAt?: string;
}

/** One row the judge holds an artifact to: a preference's rule and scope. */
export interface ITasteCheckRow {
  preferenceId: string;
  disciplineId: TasteDisciplineId;
  subject?: TasteSubject;
  statement: string;
  appliesWhen: string;
  /** The context entry's prose, for confirming a violation. */
  context?: string;
  examples?: ITastePreferenceExamples;
}

/** An artifact as the judge receives it. */
export interface ITasteJudgedArtifact {
  record: ITasteArtifactRecord;
  contentHash: string;
  /** The whole text, or its changes with the lines around them, within the per-artifact bound. */
  text?: string;
  /** Whether `text` is the changed part only. */
  isChangedPartOnly: boolean;
  images: SmallModelImage[];
}

/** One discipline's artifacts and the rows that judge them. */
export interface ITasteCheckBatch {
  disciplineId: TasteDisciplineId;
  artifacts: ITasteJudgedArtifact[];
  rows: ITasteCheckRow[];
  customDisciplines: ITasteCustomDiscipline[];
}

/** How a confirmation settles a reported violation. */
export enum TasteConfirmVerdict {
  Violated = "Violated",
  Held = "Held",
  /** The rule does not reach the artifact, so nothing is recorded for it. */
  NotApplicable = "NotApplicable",
}

/** Subcommands of the check's command-line entry. */
export enum TasteCheckCommand {
  /** Run one check from a request file. */
  Check = "check",
  /** Codex's turn-end gate: journal the turn's change set and answer the Stop hook. */
  Gate = "gate",
  /** A background check of artifacts quiet for the quiet period, started by a tool call's hook. */
  Quiet = "quiet",
  /** A file tool's touch: deliver its discipline's rows on the first one, and findings waiting to be shown. */
  Touch = "touch",
}

/** The artifacts one judging call carries, within the per-call bounds, and those left for the next check. */
export interface ITasteJudgeCallPlan {
  artifacts: ITasteJudgedArtifact[];
  deferredArtifacts: ITasteJudgedArtifact[];
}

/** A question for the judge with the images it refers to, in order. */
export interface ITasteJudgeCallInput {
  input: unknown;
  images: SmallModelImage[];
}

/** One finding as the judge returned it, before it is confirmed and recorded. */
export interface ITasteJudgeFinding {
  artifactRef: string;
  disciplineId: TasteDisciplineId;
  preferenceId: string;
  outcome: TasteApplicationOutcome;
  shows: string;
}

/**
 * What a check ended with.
 *
 * Output shape: `{ isHolding: true, holdText: "…", standingViolations: [...], advisoryFindings: [...], judgedArtifactCount: 2, fixedCount: 1, keptCount: 0, uncheckedNotes: [], blockCount: 1 }`
 */
export interface ITasteCheckOutcome {
  /** Whether the agent is held to fix or keep what stands. */
  isHolding: boolean;
  /** What the agent is told; empty when there is nothing to say. */
  holdText: string;
  standingViolations: ITasteCheckFinding[];
  advisoryFindings: ITasteCheckFinding[];
  judgedArtifactCount: number;
  /** Violations a re-check found fixed. */
  fixedCount: number;
  keptCount: number;
  uncheckedNotes: string[];
  blockCount: number;
}

/** What a check's text to the agent is made of. */
export interface ITasteCheckTextParts {
  standingViolations: readonly ITasteCheckFinding[];
  advisoryFindings: readonly ITasteCheckFinding[];
  uncheckedNotes: readonly string[];
  /** Holds placed on the standing violations, this one included; 0 when they do not hold. */
  blockCount: number;
  fixedCount: number;
  keptCount: number;
  judgedArtifactCount: number;
  /** The session's working directory, which paths are shown relative to. */
  cwd?: string;
  customDisciplines: readonly ITasteCustomDiscipline[];
  /** Whether to say so when nothing stands, as the tool does. */
  isSummaryWanted: boolean;
}

/** Runs a command to completion; tests supply their own. */
export type TasteCheckCommandRunner = (
  executable: string,
  args: string[],
  options: SpawnSyncOptionsWithStringEncoding,
) => { status: number | null; stdout: string; error?: Error };

/** Everything a check reads from the machine, so tests can supply it. */
export interface ITasteCheckDeps {
  /** Muggle home directory. */
  dataDir: string;
  nowMs: () => number;
  isUsageNearLimit: (nowMs: number) => boolean;
  /** Ask the small model; undefined when the call failed or timed out. */
  askJudge: (query: ITasteJudgeQuery) => unknown[] | undefined;
  resolveProjectId: (cwd: string) => string | undefined;
  runCommand: TasteCheckCommandRunner;
}

/** One tool-less question to the judge model. */
export interface ITasteJudgeQuery {
  systemPrompt: string;
  outputSchema: object;
  answerKey: string;
  input: unknown;
  images: SmallModelImage[];
  runDir: string;
  timeoutMs: number;
}

/** What starts one check. */
export interface ITasteCheckRequest {
  sessionId: string;
  trigger: TasteCheckTrigger;
  /** The session's working directory. */
  cwd?: string;
  /** The session transcript, for the turn's start and the agent's kept violations. */
  transcriptPath?: string;
  /** The agent's closing message, when the host sends it. */
  lastAssistantMessage?: string;
  /** Violations the agent kept through the tool. */
  keptViolations?: ITasteKeptViolation[];
  /** Artifacts named to the on-demand tool. */
  namedEvents?: ITasteArtifactEvent[];
  /** The host whose hooks fired, or the tool's caller. */
  host: HostId;
}

/** What a session start hands the rule renderer. */
export interface ITasteSessionRuleRequest {
  /** Muggle home directory. */
  dataDir: string;
  sessionId?: string;
  /** What started the session: `startup`, `clear` or `compact`. */
  source?: string;
  cwd?: string;
  host: HostId;
  resolveProjectId: (cwd: string) => string | undefined;
}

/** What a check the turn-end companion started ended with. */
export interface ITasteCheckTurnEndOutcome {
  isHolding: boolean;
  holdText: string;
}
