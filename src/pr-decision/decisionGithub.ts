import { listPrComments } from "../pr-walkthrough/gh.js";
import type { GhRunner, PrCoordinates } from "../pr-walkthrough/types.js";
import type { GithubIssueComment, PostedDecisionComment } from "./types.js";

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
