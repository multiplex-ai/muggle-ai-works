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

/** The `commentId` of a decision asked in the spec document or in Slack, where no PR comment carries it. */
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

/** The slot `state.md` field whose nested lines record each area's Muggle Test project: `- Muggle Test projects:`. */
export const SLOT_PROJECTS_FIELD_LINE = /^\s*[-*]?\s*(?:\*\*)?Muggle Test projects(?:\*\*)?:\s*(?:\*\*)?\s*$/i;

/** One indented line under `Muggle Test projects:`: `  - <area> @ <ring> → <name> (<uuid>) [<url>] — <evidence>`. */
export const SLOT_PROJECT_RESOLUTION_LINE = /^\s+[-*]\s+\S/;

/** A resolution line for an area left unsettled: `  - <area> @ <ring> → open: <reason>`. */
export const OPEN_PROJECT_RESOLUTION = /→\s*open:/i;

/** The project a resolution line names: the first parenthesized UUID after its arrow. */
export const RESOLVED_PROJECT_ID_IN_LINE = /→.*?\(([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\)/i;

/** Why a decision meant for Slack is asked in the document when the slot resolves no single Muggle Test project. */
export const NO_RESOLVED_PROJECT_REASON = "no Muggle project is resolved for this change";

/** Why a decision meant for Slack is asked in the document when no Muggle login or API key is stored, or it expired. */
export const SLACK_NOT_SIGNED_IN_REASON = "you are not signed in to Muggle";

/** Why a decision meant for Slack is asked in the document when the project never connected Slack. */
export const SLACK_NOT_CONNECTED_REASON = "the project has no Slack connection";

/** Why a decision meant for Slack is asked in the document when the project's Slack connection names no channel. */
export const SLACK_CHANNEL_NOT_SET_REASON = "the project's Slack connection has no channel";

/** Why a decision meant for Slack is asked in the document when the caller may not view the project. */
export const SLACK_FORBIDDEN_REASON = "you cannot view the project's Slack connection";

/** What opens the reason a decision meant for Slack is asked in the document after any other failed post. */
export const SLACK_UNREACHABLE_REASON_PREFIX = "Slack could not be reached: ";

/** The failure a post reports when prompt-service answered without naming the Slack decision it holds. */
export const SLACK_POST_UNRECOGNIZED_ANSWER = "prompt-service answered without a Slack decision id";

/** Why a Slack decision read reports unreadable when prompt-service answered with no well-formed decision. */
export const SLACK_READ_UNRECOGNIZED_ANSWER = "prompt-service answered without a recognisable Slack decision";

/** The path segment, after a Slack decision's id, of the route that settles it from outside Slack. */
export const SLACK_DECISION_SETTLE_SEGMENT = "settle";

/** Why a settle reports failed when prompt-service said Slack answered first but sent no well-formed answer. */
export const SLACK_SETTLE_UNRECOGNIZED_ANSWER = "prompt-service said Slack answered first without a recognisable answer";

/** Why a decision meant for Slack is asked in the document when it has no default, which a Slack decision requires. */
export const SLACK_NEEDS_DEFAULT_REASON = "a Slack decision needs a default option";

/** Divides the epoch milliseconds of a parsed GitHub timestamp or a Slack answer into the record's epoch seconds. */
export const MILLISECONDS_PER_SECOND = 1000;
