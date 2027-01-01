/**
 * The fields of one PR's `last_seen.json` entry that decide whether the watch dispatches, floors, or holds.
 * Keys keep the on-disk snake_case spelling the skill prose writes.
 */
export interface LastSeenPrEntry {
  conflict_resolve_attempts?: Record<string, number>;
  conflict_escalated_keys?: string[];
  ci_fix_attempts?: Record<string, number>;
  ci_escalated_shas?: string[];
  ci_rerun_shas?: string[];
  catch_up_rebases?: number;
  rebase_budget_exhausted?: boolean;
  /** The handled watermark for body-only reviews: one at or below it was addressed. */
  lastBodyReviewId?: number;
  /** The handled watermark for conversation comments; absent on an entry that predates watching them. */
  lastConversationCommentId?: number;
  escalated_review_ids?: number[];
  escalated_conversation_comment_ids?: number[];
  blocked?: { fingerprint?: { ci_digest?: unknown } };
  /** A red head fix-ci left unrepaired on a temporary blocker, and when its repair is due again. */
  ci_wait?: CiRepairWait;
  /** Set from forward Stage 5.5 until the Stage 8 handoff: the PR is watched, but every cycle waits for that handoff. */
  forward_stages_in_flight?: boolean;
  /** Decisions posted on the PR as decision comments, by decision id. */
  decisions?: Record<string, LastSeenDecision>;
  /** Set by post-merge cleanup under `autoBuildAfterDesign=ask`: the merged PR stays watched for its build decisions. */
  build_decision_watch?: BuildDecisionWatch;
}

/**
 * The decision-only watch a merged design-spec PR keeps until its build decisions settle or the watch expires.
 *
 * Output shape: `{ decisions: ["build-after-design"], expires_at: "2027-01-07T09:00:00Z" }`.
 */
export interface BuildDecisionWatch {
  /** Ids of the build decisions cleanup has not settled yet. */
  decisions?: unknown;
  /** ISO-8601 instant the watch ends; null under an unbounded `watcherLifetime`. */
  expires_at?: unknown;
}

/** What a merged PR's watch does about its build decisions. */
export enum PostMergeWatchState {
  /** No build decision is watched: the PR is terminal and the watch ends, as for any merged PR. */
  None = "none",
  /** A build decision is open and the watch has not expired: keep polling for its answer only. */
  Polling = "polling",
  /** A watched build decision was answered or took its default: dispatch it to cleanup. */
  Settle = "settle",
  /** The watch outlived its `expires_at` with no answer: cleanup records the build not started. */
  Expired = "expired",
}

/** The post-merge watch state, with the decision to dispatch when it is `settle`. */
export interface PostMergeWatchVerdict {
  state: PostMergeWatchState;
  /** The settled decision's id; set only on `settle`. */
  decisionId?: string;
  /** The settled decision's 1-based choice, or `other` for a free-text answer; set only on `settle`. */
  choice?: string;
}

/** One decision as `last_seen.json` records it, narrowed to the fields the watch reads. */
export interface LastSeenDecision {
  state?: unknown;
  commentId?: unknown;
  /** Where the decision was asked; absent reads as the pull request. */
  channel?: unknown;
  /** The spec document's repo-relative path, for a decision asked there. */
  documentPath?: unknown;
  /** The 1-based option chosen, null for a free-text answer or while open. */
  choice?: unknown;
  /** Linear's id of the issue a ticket decision was asked on. */
  ticketIssueId?: unknown;
  /** Linear's id of the comment carrying a ticket decision. */
  ticketCommentId?: unknown;
}

/** A decision comment awaiting its answer, as the loop watches it. */
export interface OpenDecision {
  decisionId: string;
  commentId: number;
}

/** A decision asked in a spec document and awaiting its answer, as the loop watches it. */
export interface OpenDocumentDecision {
  decisionId: string;
  /** Repo-relative path of the spec document holding the decision's block. */
  documentPath: string;
}

/** A decision asked on a Linear issue and awaiting its answer, as the loop watches it. */
export interface OpenTicketDecision {
  decisionId: string;
  /** Linear's id of the issue holding the decision's comment. */
  ticketIssueId: string;
}

/**
 * A temporary blocker outside the repo — a provider outage or usage limit — that stopped fix-ci repairing a red head.
 * Fix-ci writes it; the watch dispatches fix-ci again once `retry_at` passes, whatever the head's escalation says.
 *
 * Output shape: `{ head_sha: "9f3c…", reason: "Anthropic usage limit", retry_at: "2026-11-16T09:00:00Z" }`.
 */
export interface CiRepairWait {
  head_sha?: unknown;
  reason?: unknown;
  /** ISO-8601 instant the blocker is expected to clear. */
  retry_at?: unknown;
}

/** The single PR a slot's `prs.json` tracks, narrowed to the fields the watch reads. */
export interface SlotPrRecord {
  repo?: string;
  number?: number;
  url?: string;
  head_sha?: string;
  state?: string;
}

/** A PR head's CI rollup, folded the way `_shared/vcs/common/ci-rollup.md` folds it. */
export enum CiRollupBucket {
  Red = "red",
  Pending = "pending",
  Green = "green",
}

/** What a watcher tick does once no review feedback is actionable: dispatch a cycle, hold on a durable block, or idle. */
export enum WatchTickVerdict {
  DispatchRebase = "dispatch-rebase",
  DispatchFixCi = "dispatch-fix-ci",
  BlockRebaseBudgetExhausted = "block-rebase-budget-exhausted",
  BlockConflictEscalated = "block-conflict-escalated",
  BlockCiEscalated = "block-ci-escalated",
  BlockReviewsEscalated = "block-reviews-escalated",
  /** The forward pipeline's Stages 6-7.5 still own the PR, so every cycle waits for the Stage 8 handoff's tick. */
  HoldForwardStages = "hold-forward-stages",
  Idle = "idle",
}

/** The branch and CI standing one tick read from the provider. */
export interface WatchTickObservation {
  headSha: string;
  rebaseKey: string;
  isRebaseDue: boolean;
  ciBucket: CiRollupBucket;
  /** The tick's clock, in epoch seconds, that a repair wait is judged against. */
  nowEpochSeconds: number;
}

/** The muggle preferences the watch acts on, resolved against the shipped defaults. */
export interface WatchPreferences {
  /** The `autoRebase` value, undefined when no preference or default could be read. */
  autoRebase?: string;
  /** The `maxCatchUpRebases` cap; null when unbounded (`never`) or unreadable. */
  maxCatchUpRebases: number | null;
  /** The `watcherLifetime` cap in seconds, 0 for `never`; undefined when unreadable, leaving the loop's own default. */
  watcherLifetimeSeconds?: number;
}

/** What the arm step needs to decide which outstanding work it may floor as already handled. */
export interface ArmFloorEvidence {
  isRebaseKeyAttempted: boolean;
  /** Fix-ci escalated the head or spent its attempts on it, so its red verdict is no longer news. */
  isCiHeadSettled: boolean;
  /** The PR spent its catch-up rebase budget, so the tick refuses any rebase and the watch holds rebase wakes. */
  isRebaseBudgetExhausted: boolean;
  /** The blocked fingerprint's CI digest, empty when the PR is not blocked or the digest could forge a watermark line. */
  blockedCiDigest: string;
  /** Epoch seconds at which a repair wait on the head ends, empty when no wait names it. */
  ciRetryAt: string;
  /** Review feedback outstanding at arm time that nothing recorded as handled. */
  unhandledFeedback: UnhandledFeedback;
  /** The forward stages still own the PR, so the watch raises no CI-red or rebase wake until the Stage 8 handoff. */
  isForwardHold: boolean;
  /** Open decisions whose id and comment id can travel in a watermark line, in decision-id order. */
  openDecisions: OpenDecision[];
  /** Open spec-document decisions whose id and path can travel in a watermark line, in decision-id order. */
  openDocumentDecisions: OpenDocumentDecision[];
  /** Open ticket decisions whose id and issue id can travel in a watermark line, in decision-id order. */
  openTicketDecisions: OpenTicketDecision[];
}

/** The newest comment of one unresolved thread muggle has not answered, with the review that owns it. */
export interface UnansweredThreadComment {
  commentId: number;
  /** Undefined when the provider named no owning review. */
  owningReviewId?: number;
}

/** The review feedback one arm-time read of the PR found, in the lists the state projection's last three fields carry. */
export interface ArmFeedbackObservation {
  bodyOnlyReviewIds: number[];
  conversationCommentIds: number[];
  unansweredThreadComments: UnansweredThreadComment[];
}

/**
 * Feedback the arm step found that `last_seen.json` does not record as handled or escalated, and the highest floor
 * each loop watermark may take without passing any of it.
 *
 * Output shape: `{ reviewIds: [41, 57], conversationCommentIds: [6809364360], reviewFloorCeiling: 40,
 * commentFloorCeiling: 112, conversationFloorCeiling: 6809364359 }`.
 */
export interface UnhandledFeedback {
  /** Owning review ids to dispatch: unhandled body-only reviews and the reviews owning unanswered threads, ascending. */
  reviewIds: number[];
  /** Unhandled conversation comment ids, ascending. */
  conversationCommentIds: number[];
  /** One below the lowest unhandled body-only review id; undefined when there is none. */
  reviewFloorCeiling?: number;
  /** One below the lowest unanswered thread's newest comment id; undefined when there is none. */
  commentFloorCeiling?: number;
  /** One below the lowest unhandled conversation comment id; undefined when there is none. */
  conversationFloorCeiling?: number;
}

/** The subcommands of `pr-watch-verdict.mjs`. */
export enum PrWatchVerdictCommand {
  /** Which outstanding work the arm step may floor, for `pr-watch-arm.sh`. */
  ArmFloors = "arm-floors",
  /** The tick's dispatch-or-hold verdict, for `contract.md` Steps 5-7. */
  Tick = "tick",
  /** Whether the forward stages still own the PR, for `pr-watch-loop.sh`'s per-poll read. */
  ForwardHold = "forward-hold",
  /** What a merged PR's watch does about its build decisions, for the arm, the loop and the tick. */
  PostMergeWatch = "post-merge-watch",
  /** The answers Linear holds for the open ticket decisions, for `pr-watch-loop.sh`'s periodic read. Reads only. */
  TicketAnswers = "ticket-answers",
}

/** The `--flag value` pairs a `pr-watch-verdict.mjs` invocation carries, by flag name without the dashes. */
export type PrWatchVerdictArguments = Record<string, string>;

/** What one `pr-watch-verdict.mjs` invocation prints and exits with. */
export interface PrWatchVerdictOutcome {
  stdout: string;
  stderr: string;
  exitCode: number;
}

/** The work a slot's watch last saw due on its PR, as `watch-due.env` records it. */
export interface WatchDueRecord {
  headSha: string;
  /** The `<head>..<base-tip>` key of a rebase found due, empty when the branch is current. */
  rebaseDueKey: string;
  /** The head whose checks settled red, empty when CI is green or still pending. */
  ciRedHeadSha: string;
  /** The arm read's feedback lists, recorded when it found any of them unhandled; empty lists otherwise. */
  feedback: ArmFeedbackObservation;
}
