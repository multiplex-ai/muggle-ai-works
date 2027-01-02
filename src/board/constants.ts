import { WorkSessionAgent } from "../watch/types.js";
import { BoardErrorCode, DeliverableKind, DeliverableState, DeliverableTone, NotificationBehavior, TaskStatus, type Bucket, type BoardVocabulary } from "./types.js";

/** A task with no update for this long, or whose sessions are all gone, is stale. */
export const STALE_THRESHOLD_MS = 3 * 60 * 60 * 1000;

/** A finished task drops off the default view this long after it finished. */
export const FINISHED_DROP_OFF_MS = 24 * 60 * 60 * 1000;

/** An unfinished task idle this long drops off the default view too, so months-old slots do not flood it. */
export const IDLE_ARCHIVE_MS = 7 * 24 * 60 * 60 * 1000;

/** The tempo of a `working` Claude job that is mid-turn; any other tempo is idle between turns. */
export const CLAUDE_JOB_ACTIVE_TEMPO = "active";

/** Characters of an account id a label shows when the account has no known name. */
export const ACCOUNT_ID_LABEL_LENGTH = 8;

/** The provider each agent's accounts belong to, as a label names it. */
export const AGENT_PROVIDER_LABELS: Readonly<Record<WorkSessionAgent, string>> = {
  [WorkSessionAgent.Claude]: "Claude",
  [WorkSessionAgent.Codex]: "OpenAI",
};

/** A slot's requirements file, whose goal line stands in when `state.md` names no task. */
export const SLOT_REQUIREMENTS_FILE_NAME = "requirements.md";

/** The file a slot's watch loop touches each poll. */
export const SLOT_HEARTBEAT_FILE_NAME = "watch-heartbeat";

/** Lines of a slot's `state.md`, `requirements.md` and iteration logs the board reads. */
export const SLOT_LINE_PATTERNS = {
  task: /^- Task:\s*(.+)$/m,
  goal: /^\*\*Goal:\*\*\s*(.+)$/m,
  designPrFor: /^\*\*Design PR for:\*\*\s*(\S+)/m,
  designDoc: /^\*\*Design doc:\*\*\s*(\S+)/m,
  design: /^-?\s*Design:\s*(finalized|pending|rejected)\b(.*)$/m,
  url: /https?:\/\/\S+/,
  stageMarker: /^Stage [0-9.]+ done\b.*$/gm,
  e2eStage: /^Stage (?:6|7) done\b/,
  e2eFailingMark: /\[E2E FAILING\]/,
  e2eSkipped: /\bSKIPPED\b/,
  e2eFailed: /\bFAIL(?:ED|ING|S)?\b|\bfailing\b|\bred\b/i,
  e2ePassed: /\bPASS(?:ED|ES)?\b|\bpassed\b|\bgreen\b/i,
} as const;

/** The board's folder under the Muggle data dir. */
export const BOARD_DIR_NAME = "board";

/** The per-task ledgers' folder inside the board's folder: one `<taskId>.jsonl` each. */
export const LEDGER_DIR_NAME = "ledger";

/** The user's organizing state: buckets, placements and links. */
export const LAYOUT_FILE_NAME = "layout.json";

/** The running board's record, so `--stop` can reach it. */
export const BOARD_STATE_FILE_NAME = "board-server.json";

/** A ledger file's extension. */
export const LEDGER_FILE_EXTENSION = ".jsonl";

/** What a declared task id may look like: it names a file. */
export const TASK_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** Prefix of a generated declared-task id. */
export const DECLARED_TASK_ID_PREFIX = "t-";

/** Prefixes that say which source a task id came from. */
export const TASK_ID_PREFIXES = {
  declared: "task:",
  slot: "slot:",
  claude: "claude:",
  codex: "codex:",
} as const;

/** What a bucket color must look like before it reaches a page. */
export const BUCKET_COLOR_PATTERN = /^#[0-9a-f]{6}$/;

/** Longest bucket name kept. */
export const MAX_BUCKET_NAME_LENGTH = 60;

/** Longest goal, title or trace line kept from any source. */
export const MAX_TEXT_LENGTH = 200;

/** Trace lines kept per session, newest last. */
export const MAX_TRACE_EVENTS = 12;

/** The unsorted area's fixed id. */
export const UNSORTED_BUCKET_ID = "unsorted";

/** The unsorted area new tasks land in; its behavior takes the design's proposed default. */
export const UNSORTED_BUCKET: Bucket = {
  id: UNSORTED_BUCKET_ID,
  name: "Unsorted",
  color: "#7a7a80",
  behavior: NotificationBehavior.KeyMilestones,
  isUnsorted: true,
};

/** Colors offered to a new bucket, in turn. */
export const NEW_BUCKET_COLORS: readonly string[] = ["#d9542b", "#2b6fd9", "#2f9460", "#8b5cf6", "#d4a017", "#0e9aa7", "#c2185b"];

/** Prefix of a created bucket's id. */
export const NEW_BUCKET_ID_PREFIX = "b-";

/** A new bucket's notification behavior when the page names none. */
export const NEW_BUCKET_BEHAVIOR = NotificationBehavior.KeyMilestones;

/** Snapshots the server keeps to diff a page's last revision against. */
export const SNAPSHOT_HISTORY_LIMIT = 24;

/** Shortest gap between two reads of the sources; a page polling faster gets the cached snapshot. */
export const MIN_REFRESH_INTERVAL_MS = 2500;

/** Deliverable states that complete their deliverable. */
export const COMPLETE_DELIVERABLE_STATES: readonly DeliverableState[] = [DeliverableState.Approved, DeliverableState.Merged, DeliverableState.Done];

/** Deliverable states that fail their deliverable. */
export const FAILED_DELIVERABLE_STATES: readonly DeliverableState[] = [DeliverableState.E2eFailing, DeliverableState.Closed, DeliverableState.Failed];

/** The states each kind may be declared in. */
export const DELIVERABLE_STATES_BY_KIND: Readonly<Record<DeliverableKind, readonly DeliverableState[]>> = {
  [DeliverableKind.Spec]: [DeliverableState.Drafting, DeliverableState.InReview, DeliverableState.Approved],
  [DeliverableKind.PullRequest]: [DeliverableState.Open, DeliverableState.E2ePassing, DeliverableState.E2eFailing, DeliverableState.Merged, DeliverableState.Closed],
  [DeliverableKind.Milestone]: [DeliverableState.Pending, DeliverableState.Done, DeliverableState.Failed],
};

/** The labels the page renders, sent with every snapshot. */
export const BOARD_VOCABULARY: BoardVocabulary = {
  statuses: [
    { id: TaskStatus.NeedsYou, label: "Needs you", rank: 0, glyph: "!" },
    { id: TaskStatus.Failed, label: "Failed", rank: 1, glyph: "✕" },
    { id: TaskStatus.Working, label: "Working", rank: 2, glyph: "▶" },
    { id: TaskStatus.Waiting, label: "Waiting", rank: 3, glyph: "…" },
    { id: TaskStatus.Stale, label: "Stale", rank: 4, glyph: "z" },
    { id: TaskStatus.Done, label: "Done", rank: 5, glyph: "✓" },
  ],
  deliverableStates: [
    { id: DeliverableState.Drafting, label: "drafting", tone: DeliverableTone.Pending },
    { id: DeliverableState.InReview, label: "in review", tone: DeliverableTone.Progress },
    { id: DeliverableState.Approved, label: "approved", tone: DeliverableTone.Good },
    { id: DeliverableState.Open, label: "open", tone: DeliverableTone.Progress },
    { id: DeliverableState.E2ePassing, label: "E2E passing", tone: DeliverableTone.Good },
    { id: DeliverableState.E2eFailing, label: "E2E failing", tone: DeliverableTone.Bad },
    { id: DeliverableState.Merged, label: "merged", tone: DeliverableTone.Good },
    { id: DeliverableState.Closed, label: "closed", tone: DeliverableTone.Bad },
    { id: DeliverableState.Pending, label: "pending", tone: DeliverableTone.Pending },
    { id: DeliverableState.Done, label: "done", tone: DeliverableTone.Good },
    { id: DeliverableState.Failed, label: "failed", tone: DeliverableTone.Bad },
  ],
  kinds: [
    { id: DeliverableKind.Spec, label: "Spec" },
    { id: DeliverableKind.PullRequest, label: "PR" },
    { id: DeliverableKind.Milestone, label: "Milestone" },
  ],
  behaviors: [
    { id: NotificationBehavior.CloselyFollow, label: "Closely follow", hint: "any deliverable or status change" },
    { id: NotificationBehavior.KeyMilestones, label: "Only key milestones", hint: "a deliverable completes or fails, or the task needs you" },
    { id: NotificationBehavior.FullyCompleted, label: "Only fully completed", hint: "the task and all its sub-tasks are done" },
  ],
};

/** Terminal wording per refusal code; `{name}` is filled from the error's facts. */
export const BOARD_ERROR_MESSAGES: Readonly<Record<BoardErrorCode, string>> = {
  [BoardErrorCode.NameMissing]: "give it a name",
  [BoardErrorCode.NameTooLong]: "a name is at most {maxLength} characters",
  [BoardErrorCode.ColorInvalid]: "{color} is not a color like #2b6fd9",
  [BoardErrorCode.BucketExists]: "bucket {bucketId} exists already",
  [BoardErrorCode.BucketNotFound]: "there is no bucket {bucketId}",
  [BoardErrorCode.UnsortedNotDeletable]: "Unsorted cannot be deleted",
  [BoardErrorCode.PositionInvalid]: "a position is two numbers",
  [BoardErrorCode.OwnParent]: "a task cannot be its own parent",
  [BoardErrorCode.TaskNotFound]: "there is no task {taskId}",
  [BoardErrorCode.LinkCycle]: "linking {taskId} under {parentId} would make it its own ancestor",
  [BoardErrorCode.FieldMissing]: "the {field} is missing",
  [BoardErrorCode.FieldInvalid]: "{field} takes one of: {allowed}",
  [BoardErrorCode.TaskIdInvalid]: "a task id uses lowercase letters, digits and dashes, not {taskId}",
  [BoardErrorCode.DeliverableStateInvalid]: "a {deliverableKind} is one of: {allowed}",
  [BoardErrorCode.FixtureOnly]: "sample updates exist only on a --fixture board",
  [BoardErrorCode.RouteNotFound]: "there is nothing at {path}",
  [BoardErrorCode.MethodNotAllowed]: "{method} is not allowed here",
  [BoardErrorCode.TokenRequired]: "open the address muggle board printed",
  [BoardErrorCode.WrongHost]: "the board answers only on 127.0.0.1",
  [BoardErrorCode.WrongOrigin]: "the board answers only its own page",
  [BoardErrorCode.BodyNotJson]: "send the request body as JSON",
  [BoardErrorCode.BodyUnreadable]: "the request body is not valid JSON",
  [BoardErrorCode.Internal]: "the board hit an unexpected error; its terminal shows the details",
};
