import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  CASE_DEFAULT_BASE_TIP,
  CASE_PR_AUTHOR,
  CASE_REVIEWER,
  RATE_LIMIT_ERROR_MESSAGE,
  RATE_LIMIT_RESET_DELAY_SECONDS,
  STUB_COMMENTS_FILE,
  STUB_COMPARE_FILE,
  STUB_CURRENT_POLL_FILE,
  STUB_GRAPHQL_FILE,
  STUB_RATE_LIMIT_FILE,
  STUB_RATE_LIMITED_FLAG_FILE,
  WATCH_LEASE_FILE,
} from "./constants.js";
import type { CasePoll, PollStateLine, PrCommentFixture } from "./types.js";

const SYNTHETIC_TIMESTAMP = "2026-12-01T00:00:00Z";
const PENDING_CHECK_RUN_ID_BASE = 1000;
const FAILED_CHECK_RUN_ID_BASE = 2000;
// A thread holding the latest review comment when the case lists no unresolved thread. Outdated, so it adds no unresolved id.
const LATEST_COMMENT_THREAD_ID = "PRRT_latest_comment";

/** Converts a native path to the forward-slash spelling Git Bash reads on every platform. */
export function toBashPath(nativePath: string): string {
  return nativePath.replace(/\\/g, "/");
}

function checkRunNodes(stateLine: PollStateLine): unknown[] {
  const pending = Array.from({ length: stateLine.pendingChecks }, (_, index) => ({
    __typename: "CheckRun",
    databaseId: PENDING_CHECK_RUN_ID_BASE + index,
    name: `pending-check-${index + 1}`,
    status: "IN_PROGRESS",
    conclusion: null,
  }));
  const namedRed = stateLine.redCheckRuns
    .split(",")
    .filter(Boolean)
    .map((redRun) => {
      const separatorIndex = redRun.lastIndexOf("#");
      return { name: redRun.slice(0, separatorIndex), runId: Number(redRun.slice(separatorIndex + 1)) };
    });
  const unnamedRedCount = Math.max(0, stateLine.failedChecks - namedRed.length);
  const failed = [
    ...namedRed,
    ...Array.from({ length: unnamedRedCount }, (_, index) => ({ name: `failed-check-${index + 1}`, runId: FAILED_CHECK_RUN_ID_BASE + index })),
  ].map((redRun) => ({ __typename: "CheckRun", databaseId: redRun.runId, name: redRun.name, status: "COMPLETED", conclusion: "FAILURE" }));
  return [...pending, ...failed];
}

function reviewThreadNodes(stateLine: PollStateLine): unknown[] {
  const threadIds = stateLine.unresolvedThreads.split(";").filter(Boolean);
  const threadComment = {
    databaseId: stateLine.latestComment,
    body: "A review comment.",
    pullRequestReview: { databaseId: stateLine.latestReview > 0 ? stateLine.latestReview : null, state: "SUBMITTED" },
  };
  const threads = threadIds.map((threadId) => ({ id: threadId, isResolved: false, isOutdated: false, comments: { nodes: [threadComment] } }));
  if (threads.length === 0 && stateLine.latestComment > 0) {
    threads.push({ id: LATEST_COMMENT_THREAD_ID, isResolved: false, isOutdated: true, comments: { nodes: [threadComment] } });
  }
  return threads;
}

function conversationNodeOf(comment: PrCommentFixture): unknown {
  return {
    databaseId: comment.id,
    body: comment.body,
    createdAt: comment.createdAt ?? SYNTHETIC_TIMESTAMP,
    lastEditedAt: comment.lastEditedAt ?? null,
    authorAssociation: comment.authorAssociation ?? "OWNER",
    author: { __typename: "User", login: comment.author ?? CASE_PR_AUTHOR },
  };
}

// The case's own comments, plus a reviewer's comment standing for the state line's latest conversation comment when none of them is it.
function conversationCommentsOf(poll: CasePoll): PrCommentFixture[] {
  const caseComments = [...poll.decisionComments, ...poll.conversationComments];
  const { latestConversation } = poll.stateLine;
  const isLatestServed = latestConversation === 0 || caseComments.some((comment) => comment.id === latestConversation);
  const latestStandIn = { id: latestConversation, body: "A reviewer comment.", author: CASE_REVIEWER, authorAssociation: "MEMBER" };
  return isLatestServed ? caseComments : [latestStandIn, ...caseComments];
}

/**
 * The GraphQL response the watch's state query would get for this poll, built so
 * the shipped projection reads the state line's fields back. The case's decision
 * and conversation comments are the PR's conversation comments.
 *
 * Output shape: `{ data: { repository: { pullRequest: { state: "OPEN", headRefOid: "abc", … } } } }`
 */
export function githubSnapshotOf(poll: CasePoll): unknown {
  const { stateLine } = poll;
  const reviews =
    stateLine.latestReview > 0 ? [{ databaseId: stateLine.latestReview, body: "", state: "COMMENTED", comments: { totalCount: 1 } }] : [];
  return {
    data: {
      repository: {
        pullRequest: {
          state: stateLine.state,
          headRefOid: stateLine.head,
          baseRef: { target: { oid: stateLine.baseTip ?? CASE_DEFAULT_BASE_TIP } },
          mergeable: stateLine.mergeable,
          author: { login: CASE_PR_AUTHOR },
          commits: { nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: checkRunNodes(stateLine) } } } }] },
          reviews: { nodes: reviews },
          reviewThreads: { nodes: reviewThreadNodes(stateLine) },
          comments: { nodes: conversationCommentsOf(poll).map(conversationNodeOf) },
        },
      },
    },
  };
}

/** A conversation comment as GitHub's REST issue-comment endpoints return it. */
function restCommentOf(comment: PrCommentFixture): unknown {
  return {
    id: comment.id,
    body: comment.body,
    user: { login: comment.author ?? CASE_PR_AUTHOR, type: "User" },
    author_association: comment.authorAssociation ?? "OWNER",
    created_at: comment.createdAt ?? SYNTHETIC_TIMESTAMP,
    updated_at: comment.lastEditedAt ?? comment.createdAt ?? SYNTHETIC_TIMESTAMP,
  };
}

function rateLimitResponseOf(poll: CasePoll, nowEpochSeconds: number): unknown {
  const quota = poll.rateLimited
    ? { limit: 5000, used: 5000, remaining: 0, reset: poll.rateLimitResetEpochSeconds ?? nowEpochSeconds + RATE_LIMIT_RESET_DELAY_SECONDS }
    : { limit: 5000, used: 0, remaining: 5000, reset: nowEpochSeconds + 3600 };
  return { resources: { core: quota, graphql: quota }, rate: quota };
}

// Applies the caller's `--jq` through the real jq, as gh would, so every reader's own filter runs on the fixture.
const STUB_SCRIPT_BODY = `
fixtures="$stub_dir/poll-$(cat "$stub_dir/${STUB_CURRENT_POLL_FILE}")"
if [ "\${1-}" = "auth" ]; then echo stub-token; exit 0; fi
[ "\${1-}" = "api" ] || { echo '{}'; exit 0; }
shift
jq_expr=""
endpoint=""
previous=""
for argument in "$@"; do
    if [ "$previous" = "--jq" ] || [ "$previous" = "-q" ]; then
        jq_expr="$argument"
    elif [ -z "$endpoint" ]; then
        case "$argument" in
            graphql|rate_limit|repos/*) endpoint="$argument" ;;
            /repos/*) endpoint="\${argument#/}" ;;
        esac
    fi
    previous="$argument"
done
emit() {
    if [ -n "$jq_expr" ]; then jq -r "$jq_expr" "$1"; else cat "$1"; fi
}
case "$endpoint" in
    graphql)
        echo 0 > "$slot_lease"
        if [ -f "$fixtures/${STUB_RATE_LIMITED_FLAG_FILE}" ]; then
            echo '${RATE_LIMIT_ERROR_MESSAGE}' >&2
            exit 1
        fi
        emit "$fixtures/${STUB_GRAPHQL_FILE}" ;;
    rate_limit) emit "$fixtures/${STUB_RATE_LIMIT_FILE}" ;;
    repos/*/compare/*) emit "$fixtures/${STUB_COMPARE_FILE}" ;;
    repos/*/issues/comments/*)
        comment_id="\${endpoint##*/}"
        comment_id="\${comment_id%%\\?*}"
        if [ ! -f "$fixtures/comment-\${comment_id}.json" ]; then
            echo 'gh: Not Found (HTTP 404)' >&2
            exit 1
        fi
        emit "$fixtures/comment-\${comment_id}.json" ;;
    repos/*/issues/*/comments*) emit "$fixtures/${STUB_COMMENTS_FILE}" ;;
    *)
        printf '{}\\n' > "$stub_dir/empty.json"
        emit "$stub_dir/empty.json" ;;
esac
`;

function writePollFixtures(pollDir: string, poll: CasePoll, nowEpochSeconds: number): void {
  mkdirSync(pollDir);
  const writeFixture = (fileName: string, contents: unknown): void => writeFileSync(join(pollDir, fileName), `${JSON.stringify(contents)}\n`);
  const restComments = conversationCommentsOf(poll).map(restCommentOf);
  writeFixture(STUB_GRAPHQL_FILE, githubSnapshotOf(poll));
  writeFixture(STUB_RATE_LIMIT_FILE, rateLimitResponseOf(poll, nowEpochSeconds));
  writeFixture(STUB_COMPARE_FILE, { behind_by: poll.stateLine.behindBy, ahead_by: 1, status: poll.stateLine.behindBy > 0 ? "diverged" : "ahead" });
  writeFixture(STUB_COMMENTS_FILE, restComments);
  for (const restComment of restComments) writeFixture(`comment-${(restComment as { id: number }).id}.json`, restComment);
  if (poll.rateLimited) writeFileSync(join(pollDir, STUB_RATE_LIMITED_FLAG_FILE), "");
}

/**
 * A directory holding a `gh` that answers the watch scripts from one of the
 * case's polls instead of GitHub: the one `selectStubPoll` last chose, the
 * first until then. Each state read hands `slotDir`'s lease away, so a loop
 * polls once and steps down at the top of its next iteration.
 *
 * @returns The directory to put first on PATH.
 */
export function writeStubGh(polls: CasePoll[], slotDir: string, nowEpochSeconds: number = Math.floor(Date.now() / 1000)): string {
  const stubDir = mkdtempSync(join(tmpdir(), "never-block-gh-"));
  polls.forEach((poll, pollIndex) => writePollFixtures(join(stubDir, `poll-${pollIndex}`), poll, nowEpochSeconds));
  selectStubPoll(stubDir, 0);
  const ghPath = join(stubDir, "gh");
  writeFileSync(
    ghPath,
    [
      "#!/usr/bin/env bash",
      `stub_dir="${toBashPath(stubDir)}"`,
      `slot_lease="${toBashPath(join(slotDir, WATCH_LEASE_FILE))}"`,
      STUB_SCRIPT_BODY,
    ].join("\n"),
  );
  chmodSync(ghPath, 0o755);
  return stubDir;
}

/** Make the stub answer from the case's `pollIndex`-th poll from now on. */
export function selectStubPoll(stubDir: string, pollIndex: number): void {
  writeFileSync(join(stubDir, STUB_CURRENT_POLL_FILE), `${pollIndex}\n`);
}
