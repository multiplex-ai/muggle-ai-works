import { listPrComments } from "../pr-walkthrough/gh.js";
import type { GhRunner, PrCoordinates } from "../pr-walkthrough/types.js";
import { REPO_FILE_AT_REF_QUERY } from "./constants.js";
import { RepoFileReadStatus, type GithubIssueComment, type PostedDecisionComment, type RepoFileRead } from "./types.js";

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

/** The pull request's head branch, or null when it could not be read. */
export function readPrHeadRef(pr: PrCoordinates, runGh: GhRunner): string | null {
  return runGh(["api", `repos/${pr.repo}/pulls/${pr.prNumber}`, "--jq", ".head.ref"])?.trim() || null;
}

/**
 * One repo file's text at a branch. GraphQL's `object(expression:)` answers a missing file with `null` in a successful
 * response, where the contents API answers 404, which the gh runner cannot tell from a failed call; so a missing file
 * and an unreadable provider stay apart.
 */
export function readRepoFileAtRef(repo: string, filePath: string, ref: string, runGh: GhRunner): RepoFileRead {
  const unreadable = { status: RepoFileReadStatus.Unreadable, fileText: null };
  const [owner, name] = repo.split("/");
  const response = runGh([
    "api",
    "graphql",
    "-f",
    `query=${REPO_FILE_AT_REF_QUERY}`,
    "-f",
    `owner=${owner}`,
    "-f",
    `name=${name}`,
    "-f",
    `expression=${ref}:${filePath}`,
  ]);
  try {
    const parsed = JSON.parse(response ?? "null") as {
      data?: { repository?: { object?: { text?: unknown } | null } | null };
    } | null;
    const repository = parsed?.data?.repository;
    if (repository === undefined || repository === null) return unreadable;
    const text = repository.object?.text;
    return typeof text === "string"
      ? { status: RepoFileReadStatus.Found, fileText: text }
      : { status: RepoFileReadStatus.Missing, fileText: null };
  } catch {
    return unreadable;
  }
}
