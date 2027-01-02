import { listPrComments } from "../pr-walkthrough/gh.js";
import type { GhRunner, PrCoordinates } from "../pr-walkthrough/types.js";
import { PR_HEAD_PROJECTION, REPO_FILE_AT_REVISION_QUERY } from "./constants.js";
import {
  RepoFileReadStatus,
  type GithubIssueComment,
  type GithubReviewComment,
  type PostedDecisionComment,
  type PrHead,
  type RepoFileRead,
} from "./types.js";

/** The link to one conversation comment of a PR. */
export function issueCommentUrl(pr: PrCoordinates, commentId: number): string {
  return `https://github.com/${pr.repo}/pull/${pr.prNumber}#issuecomment-${commentId}`;
}

/** Posts a conversation comment on a PR; its id and link, or null when the post failed. */
export function postIssueComment(pr: PrCoordinates, body: string, runGh: GhRunner): PostedDecisionComment | null {
  const response = runGh(
    ["api", "--method", "POST", `repos/${pr.repo}/issues/${pr.prNumber}/comments`, "--input", "-"],
    JSON.stringify({ body: body }),
  );
  try {
    const created = JSON.parse(response ?? "null") as { id?: unknown; html_url?: unknown } | null;
    if (typeof created?.id !== "number") return null;
    const url = typeof created.html_url === "string" ? created.html_url : issueCommentUrl(pr, created.id);
    return { commentId: created.id, url: url };
  } catch {
    return null;
  }
}

/** Every conversation comment on a PR, oldest first, or null when the listing could not be read. */
export function listIssueComments(pr: PrCoordinates, runGh: GhRunner): GithubIssueComment[] | null {
  const comments = listPrComments(pr, runGh);
  if (comments === null) return null;
  return comments.filter(
    (comment): comment is GithubIssueComment => typeof comment?.id === "number" && typeof comment.body === "string",
  );
}

/** Replies under a PR review comment, in its thread; whether GitHub took the reply. */
export function postReviewCommentReply(pr: PrCoordinates, reviewCommentId: number, body: string, runGh: GhRunner): boolean {
  const response = runGh(
    ["api", "--method", "POST", `repos/${pr.repo}/pulls/${pr.prNumber}/comments/${reviewCommentId}/replies`, "--input", "-"],
    JSON.stringify({ body: body }),
  );
  try {
    const created = JSON.parse(response ?? "null") as { id?: unknown } | null;
    return typeof created?.id === "number";
  } catch {
    return false;
  }
}

/** Every review comment on a PR, thread roots and replies, oldest first, or null when the listing could not be read. */
export function listReviewComments(pr: PrCoordinates, runGh: GhRunner): GithubReviewComment[] | null {
  let response: string | null;
  try {
    response = runGh(["api", "--paginate", `repos/${pr.repo}/pulls/${pr.prNumber}/comments`]);
  } catch {
    return null;
  }
  try {
    const parsed = JSON.parse(response ?? "null") as unknown;
    if (!Array.isArray(parsed)) return null;
    return parsed.filter(
      (comment): comment is GithubReviewComment => typeof comment?.id === "number" && typeof comment.body === "string",
    );
  } catch {
    return null;
  }
}

/** The pull request's head branch and commit, or null when either could not be read. */
export function readPrHead(pr: PrCoordinates, runGh: GhRunner): PrHead | null {
  const response = runGh(["api", `repos/${pr.repo}/pulls/${pr.prNumber}`, "--jq", PR_HEAD_PROJECTION]);
  try {
    const head = JSON.parse(response ?? "null") as { branch?: unknown; commitSha?: unknown } | null;
    if (typeof head?.branch !== "string" || head.branch === "" || typeof head.commitSha !== "string" || head.commitSha === "") {
      return null;
    }
    return { branch: head.branch, commitSha: head.commitSha };
  } catch {
    return null;
  }
}

/**
 * One repo file's text at a revision, a commit sha or a branch. GraphQL's `object(expression:)` answers a missing file
 * with `null` in a successful response, where the contents API answers 404, which the gh runner cannot tell from a
 * failed call; so a missing file and an unreadable provider stay apart. Text GitHub cut short reads as unreadable, so
 * a partial block is never taken for the owner's answer.
 */
export function readRepoFileAtRevision(repo: string, filePath: string, revision: string, runGh: GhRunner): RepoFileRead {
  const unreadable = { status: RepoFileReadStatus.Unreadable, fileText: null };
  const [owner, name] = repo.split("/");
  const response = runGh([
    "api",
    "graphql",
    "-f",
    `query=${REPO_FILE_AT_REVISION_QUERY}`,
    "-f",
    `owner=${owner}`,
    "-f",
    `name=${name}`,
    "-f",
    `expression=${revision}:${filePath}`,
  ]);
  try {
    const parsed = JSON.parse(response ?? "null") as {
      data?: { repository?: { object?: { text?: unknown; isTruncated?: unknown } | null } | null };
    } | null;
    const repository = parsed?.data?.repository;
    if (repository === undefined || repository === null) return unreadable;
    if (repository.object?.isTruncated === true) return unreadable;
    const text = repository.object?.text;
    return typeof text === "string"
      ? { status: RepoFileReadStatus.Found, fileText: text }
      : { status: RepoFileReadStatus.Missing, fileText: null };
  } catch {
    return unreadable;
  }
}
