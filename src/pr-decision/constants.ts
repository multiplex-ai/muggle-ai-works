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

/** How to answer, under a decision's copy in a review thread; the decision comment's link follows it. */
export const THREAD_COPY_ANSWER_HINT = "Reply `/muggle <n>` here, or answer on the decision: ";

/** How to answer, under a decision posted on a Linear issue, where nobody can tick another person's comment. */
export const TICKET_ANSWER_HINT = "Reply in this thread with `/muggle <n>` (or `/muggle other: <text>`).";

/** The last line of a decision posted on a Linear issue, naming the decision and its PR: ``Decision `fix-ci` on o/r#7``. */
export const TICKET_DECISION_LINE = /^Decision `([A-Za-z0-9._-]+)`(?: on \S+)?$/m;

/** A reply answering with an option number: `/muggle 2`. */
export const REPLY_OPTION_ANSWER = /^\/muggle\s+(\d+)(?:\s|$)/;

/** A reply answering in free text: `/muggle other: use staging instead`. */
export const REPLY_OTHER_ANSWER = /^\/muggle\s+other:\s*(\S[\s\S]*)$/;

/** A decision id a `/muggle <id> <n>` reply can name: a letter, then letters, digits, `.`, `_` or `-`. */
const REPLY_ADDRESSABLE_DECISION_ID_SOURCE = "[A-Za-z][A-Za-z0-9._-]*";

/** A whole decision id a `/muggle <id> <n>` reply can name; `muggle decision post` refuses any other. */
export const REPLY_ADDRESSABLE_DECISION_ID = new RegExp(`^${REPLY_ADDRESSABLE_DECISION_ID_SOURCE}$`);

/** A reply answering a named decision with an option number, in any channel: `/muggle fix-ci-ab12 2`. */
export const REPLY_ID_OPTION_ANSWER = new RegExp(
  `^/muggle\\s+(?<id>${REPLY_ADDRESSABLE_DECISION_ID_SOURCE})\\s+(?<option>[0-9]+)\\b`,
);

/** A reply answering a named decision in free text, in any channel: `/muggle fix-ci-ab12 other: use staging`. */
export const REPLY_ID_OTHER_ANSWER = new RegExp(
  `^/muggle\\s+(?<id>${REPLY_ADDRESSABLE_DECISION_ID_SOURCE})\\s+other:\\s*(?<text>.+)`,
  "s",
);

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

/** The `commentId` of a decision asked in the spec document, where no comment carries it. */
export const NO_DECISION_COMMENT_ID = 0;

/** The line naming what a decision blocks: `Blocks: e2e-decision`. */
export const DECISION_BLOCKS_LINE = /^Blocks: (.+)$/;

/** The line noting why a decision is asked away from the owner's channel: `_Asked here because <reason>._`. */
export const DECISION_FALLBACK_LINE = /^_Asked here because (.+)\._$/;

/** The first line under `DECISION-CHAT`: what the agent does with the question printed below it. */
export const CHAT_DECISION_INSTRUCTION =
  "Ask the owner now in this session with the question tool, then act on the answer; nothing is posted on the PR.";

/** The spec document's heading its decision blocks are written under. */
export const DOCUMENT_DECISIONS_HEADING = "## Open decisions";

/** How an open spec block's answer line starts. */
export const DOCUMENT_ANSWER_HINT_PREFIX = "Answer by ticking one box in this file";

/** How a settled spec block's answer line starts: `Decided: 2 — Waive the failure.`. */
export const DOCUMENT_DECIDED_PREFIX = "Decided: ";

/** A markdown heading of level 1 or 2, which ends the `## Open decisions` section. */
export const SECTION_HEADING_LINE = /^#{1,2}\s/;

/** A line opening or closing a fenced code block. */
export const CODE_FENCE_LINE = /^\s*(```|~~~)/;

/** Why a decision meant for chat is asked in the document. */
export const CHAT_UNREACHABLE_REASON = "no one can answer in chat during this run";

/** Why a decision meant for the spec document is asked on the pull request when the slot names none. */
export const NO_SPEC_DOCUMENT_REASON = "the slot records no spec document";

/** Why a decision meant for the ticket is asked on the pull request when the slot records none. */
export const NO_TICKET_REASON = "no ticket is recorded for this work";

/** Why a decision meant for the ticket is asked on the pull request when no Linear key is available. */
export const LINEAR_KEY_MISSING_REASON = "LINEAR_API_KEY is not set where this agent runs";

/** The closing-report label `muggle decision post` prints for a decision that fell back from the ticket to the pull request. */
export const DECISION_FALLBACK_REPORT_LABEL = "**Decision fallback:**";

/** What joins the chat fallback's reason to the document fallback's when both applied. */
export const FALLBACK_REASON_JOINER = ", and ";

/** The variable an unattended muggle run sets to `1`. */
export const UNATTENDED_ENVIRONMENT_VARIABLE = "MUGGLE_UNATTENDED";

/** The `MUGGLE_UNATTENDED` value marking a run unattended. */
export const UNATTENDED_FLAG_VALUE = "1";

/** The variable CI providers set. */
export const CI_ENVIRONMENT_VARIABLE = "CI";

/** `CI` values that say the run is not in CI. */
export const CI_UNSET_VALUES = ["", "0", "false"];

/** The slot `state.md` heading whose lines record the spec document and working tree. */
export const SLOT_PREFLIGHT_ANSWERS_HEADING = /^##\s+Pre-flight answers\s*$/;

/** The slot `state.md` line naming the spec document: `- Spec document: docs/specs/x.md` or `**Spec document:** \`x.md\``. */
export const SLOT_SPEC_DOCUMENT_LINE = /^\s*[-*]?\s*(?:\*\*)?Spec document(?:\*\*)?:\s*(?:\*\*)?\s*(.+?)\s*$/i;

/** The path at the start of a `Spec document:` value, backticked or up to the first space. */
export const SPEC_DOCUMENT_PATH_IN_VALUE = /^(?:`([^`]+)`|(\S+))/;

/**
 * Reads one file's text at a revision expression, `<commit sha>:<path>`; `object` is null when it is missing there,
 * and `isTruncated` is true when GitHub cut the text short.
 */
export const REPO_FILE_AT_REVISION_QUERY =
  "query($owner: String!, $name: String!, $expression: String!) { repository(owner: $owner, name: $name) { object(expression: $expression) { ... on Blob { text isTruncated } } } }";

/** The `gh api --jq` projection of a pull request's head: its branch and the commit it points at. */
export const PR_HEAD_PROJECTION = "{branch: .head.ref, commitSha: .head.sha}";

/** Why a decision meant for the spec document is asked on the pull request when its recorded path leaves the repo. */
export const SPEC_DOCUMENT_OUTSIDE_REPO_REASON = "the recorded spec document is not a path in the pull request's repo";

/** The `Spec document:` value recording that the change has none. */
export const NO_SPEC_DOCUMENT_VALUE = "none";

/** The slot `state.md` line naming the ticket the work came from: `- Ticket: ENG-123` or `**Ticket:** <Linear issue URL>`. */
export const SLOT_TICKET_LINE = /^\s*[-*]?\s*(?:\*\*)?Ticket(?:\*\*)?:\s*(?:\*\*)?\s*(.+?)\s*$/i;

/** A Linear issue identifier, a team key and a number: `ENG-123`. */
export const LINEAR_IDENTIFIER_PATTERN = /\b([A-Z][A-Z0-9]*-\d+)\b/;

/** Linear's GraphQL endpoint. */
export const LINEAR_API_URL = "https://api.linear.app/graphql";

/** The environment variable carrying the Linear API key. */
export const LINEAR_API_KEY_ENV = "LINEAR_API_KEY";

/** How long one Linear request may take before it is abandoned. */
export const LINEAR_REQUEST_TIMEOUT_MS = 15000;

/** How long the child process running a Linear request may live: the request's limit plus time to start and exit. */
export const LINEAR_CHILD_TIMEOUT_MS = LINEAR_REQUEST_TIMEOUT_MS + 5000;

/** Looks an issue up by identifier or id. */
export const LINEAR_ISSUE_QUERY = "query DecisionIssue($id: String!) { issue(id: $id) { id identifier url } }";

/** Creates a comment on an issue, or a reply under another comment. */
export const LINEAR_COMMENT_CREATE_MUTATION =
  "mutation DecisionComment($input: CommentCreateInput!) { commentCreate(input: $input) { success comment { id url } } }";

/** How many of an issue's comments one read lists. */
export const LINEAR_COMMENTS_PAGE_SIZE = 100;

/** Lists an issue's first `LINEAR_COMMENTS_PAGE_SIZE` comments with their authors and parents. */
export const LINEAR_COMMENTS_QUERY =
  `query DecisionComments($id: String!) { issue(id: $id) { comments(first: ${LINEAR_COMMENTS_PAGE_SIZE}) { nodes { id body createdAt parent { id } user { name } botActor { id } } } } }`;

/**
 * The script a child `node` process runs for one Linear request: it reads `{ query, variables }` from stdin, posts
 * them with the key from its environment, and prints `{ data, errorMessage }`.
 */
export const LINEAR_REQUEST_SCRIPT = `
const chunks = [];
process.stdin.on("data", (chunk) => chunks.push(chunk));
process.stdin.on("end", async () => {
  const print = (response) => process.stdout.write(JSON.stringify(response));
  try {
    const payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    const response = await fetch(${JSON.stringify(LINEAR_API_URL)}, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: process.env[${JSON.stringify(LINEAR_API_KEY_ENV)}] },
      body: JSON.stringify({ query: payload.query, variables: payload.variables }),
      signal: AbortSignal.timeout(${LINEAR_REQUEST_TIMEOUT_MS}),
    });
    if (!response.ok) return print({ data: null, errorMessage: "HTTP " + response.status });
    const body = await response.json();
    const firstError = Array.isArray(body.errors) && body.errors.length > 0 ? body.errors[0] : null;
    if (firstError) return print({ data: null, errorMessage: String(firstError.message || "GraphQL error") });
    return print({ data: body.data === undefined ? null : body.data, errorMessage: null });
  } catch (error) {
    return print({ data: null, errorMessage: String(error && error.message ? error.message : error) });
  }
});
`;
