import type { WorkSessionAgent } from "../watch/types.js";

/** Where a task stands, derived from its sessions and deliverables. */
export enum TaskStatus {
  NeedsYou = "needs-you",
  Failed = "failed",
  Working = "working",
  Waiting = "waiting",
  Stale = "stale",
  Done = "done",
}

/** The three kinds of outcome a task is measured in. */
export enum DeliverableKind {
  Spec = "spec",
  PullRequest = "pr",
  Milestone = "milestone",
}

/** The latest state of one deliverable; which states apply depends on its kind. */
export enum DeliverableState {
  Drafting = "drafting",
  InReview = "in-review",
  Approved = "approved",
  Open = "open",
  E2ePassing = "e2e-passing",
  E2eFailing = "e2e-failing",
  Merged = "merged",
  Closed = "closed",
  Pending = "pending",
  Done = "done",
  Failed = "failed",
}

/** How a deliverable state reads at a glance. */
export enum DeliverableTone {
  Pending = "pend",
  Progress = "prog",
  Good = "good",
  Bad = "bad",
}

/** When a bucket notifies about the tasks in it. */
export enum NotificationBehavior {
  CloselyFollow = "closely-follow",
  KeyMilestones = "key-milestones",
  FullyCompleted = "fully-completed",
}

/** What one session is doing, as far as its own record says. */
export enum SessionActivity {
  Working = "working",
  Waiting = "waiting",
  Blocked = "blocked",
  Done = "done",
  Failed = "failed",
  Gone = "gone",
}

/** What one line of a task's ledger declares. */
export enum LedgerEntryKind {
  Task = "task",
  Deliverable = "deliverable",
  Parent = "parent",
  Session = "session",
}

/** The board's single-purpose windows. */
export enum BoardComponent {
  List = "list",
  Graph = "graph",
  Buckets = "buckets",
  Card = "card",
}

/** The components whose sticky cards the user places freely, each keeping its own positions. */
export enum PlacedComponent {
  Graph = "graph",
  Buckets = "buckets",
}

/** Whether the board reads this machine or a seeded sample home. */
export enum BoardMode {
  Live = "live",
  Fixture = "fixture",
}

/** One outcome a task tracks, at its latest state only. */
export interface Deliverable {
  /** Stable within its task, e.g. `pr:multiplex-ai/muggle-ai-works#12` or `milestone:backfill-complete`. */
  id: string;
  kind: DeliverableKind;
  title: string;
  state: DeliverableState;
  /** The thing itself: a PR or spec URL, or a local file path. */
  link?: string;
  updatedAt: string;
}

/** One line of a session's trace. */
export interface TraceEvent {
  at: string;
  text: string;
}

/** One Claude or Codex login a session ran under. */
export interface BoardAccount {
  id: string;
  agent: WorkSessionAgent;
  label: string;
}

/** A session as evidence for a task: shown only when the task is expanded. */
export interface BoardSession {
  sessionId: string;
  agent: WorkSessionAgent;
  accountId?: string;
  name: string;
  activity: SessionActivity;
  updatedAt: string;
  /** The session's own record on disk. */
  link?: string;
  events: TraceEvent[];
}

/** One task on the board, with everything every component renders. */
export interface BoardTask {
  id: string;
  goal: string;
  status: TaskStatus;
  parentId?: string;
  childIds: string[];
  bucketId: string;
  accountIds: string[];
  sessions: BoardSession[];
  deliverables: Deliverable[];
  updatedAt: string;
  /** A sub-task at any depth needs the user. */
  hasSubTaskNeedingYou: boolean;
  /** Finished more than a day ago, or idle past the archive window: hidden until the user asks. */
  isArchived: boolean;
}

/** A named area the user sorts tasks into. */
export interface Bucket {
  id: string;
  name: string;
  /** `#rrggbb`. */
  color: string;
  behavior: NotificationBehavior;
  /** The area new tasks land in; it cannot be deleted. */
  isUnsorted: boolean;
}

/** Where the user left a sticky card, in its component's own coordinates. */
export interface Placement {
  x: number;
  y: number;
}

/** Everything the user organized: the only state the board writes. */
export interface BoardLayout {
  buckets: Bucket[];
  /** Task id → bucket id; a task not listed sits in the unsorted area. */
  taskBuckets: Record<string, string>;
  positions: Record<PlacedComponent, Record<string, Placement>>;
  /** Task id → the parent the user linked it to, or null for one the user unlinked. */
  parentLinks: Record<string, string | null>;
}

/** A display label for one enum value, so the page never restates the vocabulary. */
export interface VocabularyEntry {
  id: string;
  label: string;
}

/** The labels every component renders from. */
export interface BoardVocabulary {
  statuses: Array<VocabularyEntry & { rank: number; glyph: string }>;
  deliverableStates: Array<VocabularyEntry & { tone: DeliverableTone }>;
  kinds: VocabularyEntry[];
  behaviors: Array<VocabularyEntry & { hint: string }>;
}

/** The facts a task's status is derived from. */
export interface StatusInput {
  sessions: BoardSession[];
  deliverables: Deliverable[];
  hasOpenDecision: boolean;
  hasLiveWatcher: boolean;
  updatedAt: string;
}

/** The fields a new bucket is created with. */
export interface BucketDraft {
  name: string;
  color: string;
  behavior: NotificationBehavior;
}

/** What the page sends to create a bucket; an unset color or behavior takes the default. */
export interface NewBucketRequest {
  name: string;
  color?: string;
  behavior?: NotificationBehavior;
}

/** The fields one bucket edit changes; an unset field is kept. */
export interface BucketEdit {
  name?: string;
  color?: string;
  behavior?: NotificationBehavior;
}

/** Why the board refused a request: the one field a page or the CLI maps to its own wording. */
export enum BoardErrorCode {
  NameMissing = "name-missing",
  NameTooLong = "name-too-long",
  ColorInvalid = "color-invalid",
  BucketExists = "bucket-exists",
  BucketNotFound = "bucket-not-found",
  UnsortedNotDeletable = "unsorted-not-deletable",
  PositionInvalid = "position-invalid",
  OwnParent = "own-parent",
  TaskNotFound = "task-not-found",
  LinkCycle = "link-cycle",
  FieldMissing = "field-missing",
  FieldInvalid = "field-invalid",
  TaskIdInvalid = "task-id-invalid",
  DeliverableStateInvalid = "deliverable-state-invalid",
  FixtureOnly = "fixture-only",
  RouteNotFound = "route-not-found",
  MethodNotAllowed = "method-not-allowed",
  TokenRequired = "token-required",
  WrongHost = "wrong-host",
  WrongOrigin = "wrong-origin",
  BodyNotJson = "body-not-json",
  BodyUnreadable = "body-unreadable",
  Internal = "internal",
}

/**
 * Why a request was refused: a code plus the facts that explain it.
 * Output shape: `{ code: "bucket-not-found", facts: { bucketId: "b-1a2b" } }`
 */
export interface BoardError {
  code: BoardErrorCode;
  facts: Readonly<Record<string, string | number>>;
}

/** The JSON body every refused board request answers with. */
export interface BoardErrorBody {
  error: BoardError;
}

/** What a layout change answers: the new layout, or why it was refused. */
export type LayoutChange = { layout: BoardLayout; error?: undefined } | { layout?: undefined; error: BoardError };

/** A change a bucket's behavior says the user hears about. */
export interface BoardNotice {
  taskId: string;
  bucketId: string;
  title: string;
  detail: string;
}

/**
 * Everything one refresh of a component needs.
 *
 * Output shape: `{ revision: "9f2c…", mode: "live", tasks: [{ id: "slot:csv-export", status: "waiting", … }], buckets: [...], … }`
 */
export interface BoardSnapshot {
  revision: string;
  generatedAt: string;
  mode: BoardMode;
  tasks: BoardTask[];
  buckets: Bucket[];
  accounts: BoardAccount[];
  positions: Record<PlacedComponent, Record<string, Placement>>;
  vocabulary: BoardVocabulary;
}

/** What `GET /board` answers: the snapshot when it changed, and what the page should notify about since its last one. */
export interface BoardRefresh {
  isUnchanged: boolean;
  snapshot?: BoardSnapshot;
  notices: BoardNotice[];
}

/** A task as one source sees it, before the sources are merged. */
export interface TaskEvidence {
  id: string;
  goal: string;
  /** The parent a source links it to, e.g. a slot's watcher owner's task. */
  parentId?: string;
  sessions: BoardSession[];
  deliverables: Deliverable[];
  /** An unanswered decision or a blocked watch waits on the user. */
  hasOpenDecision: boolean;
  /** A PR watcher still polls for the task. */
  hasLiveWatcher: boolean;
  /** The session that owns the task's PR watch, the fallback link to a parent task. */
  ownerSessionId?: string;
  updatedAt: string;
}

/** A muggle-do slot as read from disk, before a design slot folds into the build slot it serves. */
export interface SlotRecord {
  slug: string;
  /** The build slot a design slot serves, from its `Design PR for:` line. */
  designFor?: string;
  evidence: TaskEvidence;
}

/** Reads every slot, re-reading one only when one of its files changed or aged past a threshold since the last call. */
export type SlotReader = (slotsDir: string, nowMs: number) => TaskEvidence[];

/** One session as its harness records it, before it is filed under a task. */
export interface SessionEvidence {
  session: BoardSession;
  /** The goal the session declares for itself: its intent, else its name. */
  goal: string;
  /** PRs the session's own record lists: the fallback link from a slot with no recorded watcher owner. */
  pullRequestLinks: string[];
}

/** One declaration in a task's ledger. */
export type LedgerEntry =
  | { kind: LedgerEntryKind.Task; at: string; goal: string }
  | { kind: LedgerEntryKind.Deliverable; at: string; deliverableKind: DeliverableKind; title: string; state: DeliverableState; link?: string }
  | { kind: LedgerEntryKind.Parent; at: string; parentId: string | null }
  | { kind: LedgerEntryKind.Session; at: string; sessionId: string };

/** A task's ledger folded to its latest declarations. */
export interface DeclaredTask {
  id: string;
  goal?: string;
  parentId?: string | null;
  sessionIds: string[];
  deliverables: Deliverable[];
  updatedAt: string;
}

/** The folders the board reads, under one home. */
export interface BoardPaths {
  claudeJobsDir: string;
  claudeGlobalConfigFile: string;
  codexSessionsDir: string;
  slotsDir: string;
  boardDir: string;
  ledgerDir: string;
  layoutFile: string;
}

/** What the assembler needs besides the sources: the clock and the user's layout. */
export interface AssembleInput {
  evidence: TaskEvidence[];
  sessions: SessionEvidence[];
  declared: DeclaredTask[];
  layout: BoardLayout;
  nowMs: number;
}

/** What the board service needs: where to read and write, which mode it serves, and its clock. */
export interface BoardServiceDeps {
  paths: BoardPaths;
  mode: BoardMode;
  now: () => number;
}

/** What a change the page asks for answers. */
export interface BoardActionResult {
  isDone: boolean;
  error?: BoardError;
  /** The id a created bucket got. */
  bucketId?: string;
}

/** The board's operations: reads for every component, and the organizing changes the user makes. */
export interface BoardService {
  refresh(sinceRevision: string | undefined): BoardRefresh;
  createBucket(request: NewBucketRequest): BoardActionResult;
  updateBucket(bucketId: string, edit: BucketEdit): BoardActionResult;
  deleteBucket(bucketId: string): BoardActionResult;
  moveTask(taskId: string, bucketId: string, placement: Placement | undefined): BoardActionResult;
  placeTask(component: PlacedComponent, taskId: string, placement: Placement): BoardActionResult;
  linkParent(taskId: string, parentId: string | null): BoardActionResult;
}

/** One declaration a session or the user asks to record in a task's ledger. */
export interface DeclarationRequest {
  kind: LedgerEntryKind;
  /** The ledger id; a new task gets a generated one when unset. */
  taskId?: string;
  goal?: string;
  deliverableKind?: DeliverableKind;
  title?: string;
  state?: string;
  link?: string;
  /** A parent task id, or null to unlink. */
  parentId?: string | null;
  sessionId?: string;
}

/** What a declaration answers: the task it landed on, or why it was refused. */
export type DeclarationOutcome = { taskId: string; error?: undefined } | { taskId?: undefined; error: BoardError };
