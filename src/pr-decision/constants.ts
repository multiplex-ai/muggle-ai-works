/** The hidden first line of a decision comment, naming the decision and its slot. */
export const DECISION_MARKER_PATTERN = /^<!-- muggle-decision:v1 id=(\S+) slot=(\S+) -->$/;

/** The prefix every decision marker starts with; a comment carrying it is never an answer. */
export const DECISION_MARKER_PREFIX = "<!-- muggle-decision:";

/** The visible heading of a decision comment. */
export const DECISION_HEADING = "### Muggle AI needs a decision";

/** The question line: the bold text right under the heading. */
export const DECISION_QUESTION_LINE = /^\*\*(.+)\*\*$/;

/** One option's checkbox line, ticked or not: `- [ ] 2. Waive the failure`. */
export const DECISION_OPTION_LINE = /^- \[( |x|X)\] (\d+)\. (.*)$/;

/** The default line's automatic deadline: `(taken automatically after 2026-12-02T18:00:00.000Z)`. */
export const DECISION_DEFAULT_DEADLINE = /\(taken automatically after (\S+)\)/;

/** The default line's numbered default: `Default: 2 — Waive the failure ...`. */
export const DECISION_DEFAULT_OPTION = /^Default: (\d+) — /;

/** The default line's suffix when the decision waits for its answer. */
export const NO_AUTOMATIC_DEFAULT_TEXT = "(no automatic default — this waits for you)";

/** How to answer, the last line of a decision comment. */
export const DECISION_ANSWER_HINT = "Answer by ticking one box, or reply `/muggle <n>` (or `/muggle other: <text>`).";

/** A reply answering with an option number: `/muggle 2`. */
export const REPLY_OPTION_ANSWER = /^\/muggle\s+(\d+)(?:\s|$)/;

/** A reply answering in free text: `/muggle other: use staging instead`. */
export const REPLY_OTHER_ANSWER = /^\/muggle\s+other:\s*(\S[\s\S]*)$/;

/** The `author_association` values that carry write access to the repo. */
export const WRITER_AUTHOR_ASSOCIATIONS = ["OWNER", "MEMBER", "COLLABORATOR"] as const;

/** GitHub's `user.type` for an app or bot account. */
export const BOT_USER_TYPE = "Bot";

/** The login suffix GitHub gives app accounts. */
export const BOT_LOGIN_SUFFIX = "[bot]";

/** The signature line's opening, as `plugin/scripts/sign-body.sh` writes it. */
export const POST_SIGNATURE_PREFIX = "🤖 _Posted by ";

/** The repository the signature links to, as `plugin/scripts/sign-body.sh` writes it. */
export const POST_SIGNATURE_REPOSITORY_URL = "https://github.com/multiplex-ai/muggle-ai-works";

/** The skill whose posts decision comments and receipts are, named in their signature. */
export const DECISION_POSTING_COMMAND = "/muggle-do";

/** A duration flag such as `24h`, `90m`, `2d`, `30s`. */
export const DURATION_PATTERN = /^(\d+)\s*([smhd])$/;

/** Seconds per duration unit. */
export const SECONDS_PER_DURATION_UNIT: Record<string, number> = {
  s: 1,
  m: 60,
  h: 60 * 60,
  d: 24 * 60 * 60,
};

/** The `choice=` value, and the receipt's label, of a free-text answer; and the `choice=` value of a decision with none yet. */
export const OTHER_CHOICE_LABEL = "other";
export const NO_CHOICE_LABEL = "none";

/** A `--repo` value: `<owner>/<repo>`. */
export const REPO_SLUG_PATTERN = /^[\w.-]+\/[\w.-]+$/;
