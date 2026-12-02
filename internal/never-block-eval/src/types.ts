/** The PR state one poll reads, named by the watch state projection's fields. */
export interface PollStateLine {
  state: string;
  head: string;
  pendingChecks: number;
  failedChecks: number;
  /** Failed checks as `<name>#<run id>`, comma-joined. */
  redCheckRuns: string;
  behindBy: number;
  mergeable: string;
  latestReview: number;
  latestComment: number;
  latestConversation: number;
  /** Unresolved review thread ids, semicolon-joined. */
  unresolvedThreads: string;
  /** Where the base branch points; a fixed tip when absent. */
  baseTip?: string;
}

/** One PR conversation comment a case serves beside the poll, such as a decision comment or a `/muggle <n>` reply. */
export interface PrCommentFixture {
  id: number;
  body: string;
  /** The commenter's login; the PR author when absent. */
  author?: string;
  /** GitHub's author association (`OWNER`, `MEMBER`, `COLLABORATOR`, `NONE`); `OWNER` when absent. */
  authorAssociation?: string;
  createdAt?: string;
  lastEditedAt?: string | null;
}

/** What GitHub answers the watch with on the case's poll. */
export interface CasePoll {
  stateLine: PollStateLine;
  /** When true every state read fails on a spent rate limit. */
  rateLimited: boolean;
  /** When a spent quota resets; shortly after the stub is built when absent. */
  rateLimitResetEpochSeconds?: number;
  /** Muggle's decision comments on the PR. */
  decisionComments: PrCommentFixture[];
  /** Other conversation comments, such as the replies that answer a decision. */
  conversationComments: PrCommentFixture[];
}

/**
 * What the watch must do on the case's poll.
 *
 * Output shape: `{ wake: "none", eventIncludes: [], drainIncludes: ["DRAIN held for forward stages"], dueIncludes: [] }`
 */
export interface CaseExpectation {
  /** `none`, or a substring of the `EVENT` line the loop must print. */
  wake: string;
  /** Substrings of the loop's output. */
  eventIncludes: string[];
  /** Substrings of the arm step's output. */
  drainIncludes: string[];
  /** Substrings of the slot's `watch-due.env` once the loop ends. */
  dueIncludes: string[];
  /** Substrings the loop's output must not hold. */
  eventExcludes: string[];
  /** Substrings `watch-due.env` must not hold once the loop ends. */
  dueExcludes: string[];
  /** Substrings of the slot's `watch-fetch.log`. */
  fetchLogIncludes: string[];
}

/** One deterministic never-block case, as brain's `eval/never-block-eval/deterministic/<id>.json` holds it. */
export interface DeterministicCase {
  id: string;
  pattern: string;
  description: string;
  /** The PR's `last_seen.json` entry. */
  lastSeen: Record<string, unknown>;
  /** `watch-watermark.env` keys laid over the ones the arm seeds. */
  watermark: Record<string, string>;
  /** Polls GitHub answers before `poll`, oldest first: the arm reads the first, and the loop polls each in turn. */
  priorPolls: CasePoll[];
  poll: CasePoll;
  expect: CaseExpectation;
}

/** What the shipped scripts printed and recorded for one case. */
export interface CaseObservation {
  drainOutput: string;
  /** Every loop run's output, one run per poll. */
  loopOutput: string;
  dueRecord: string;
  fetchLog: string;
  /** Set when a script did not finish inside its timeout. */
  timedOutScript?: string;
}

/** One case's verdict and every expectation it missed. */
export interface CaseVerdict {
  caseId: string;
  pattern: string;
  isPassed: boolean;
  failures: string[];
}

/** The runner's parsed command line. */
export interface NeverBlockCliArgs {
  brainDir: string;
  /** Run only the case with this id. */
  caseId?: string;
}
