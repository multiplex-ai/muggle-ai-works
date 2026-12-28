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

/** The pull request's head branch, or null when it could not be read. */
export function readPrHeadRef(pr: PrCoordinates, runGh: GhRunner): string | null {
  return runGh(["api", `repos/${pr.repo}/pulls/${pr.prNumber}`, "--jq", ".head.ref"])?.trim() || null;
}

/** One repo file's text at a branch, or null when it is missing there, is no file, or could not be read. */
export function readRepoFileAtRef(repo: string, filePath: string, ref: string, runGh: GhRunner): string | null {
  const encodedPath = filePath.split("/").map(encodeURIComponent).join("/");
  const response = runGh(["api", `repos/${repo}/contents/${encodedPath}?ref=${encodeURIComponent(ref)}`]);
  try {
    const contents = JSON.parse(response ?? "null") as { type?: unknown; encoding?: unknown; content?: unknown } | null;
    if (contents?.type !== "file" || contents.encoding !== "base64" || typeof contents.content !== "string") return null;
    return Buffer.from(contents.content, "base64").toString("utf-8");
  } catch {
    return null;
  }
}

/**
 * A reader of repo files at the pull request's head branch: the branch is looked up on the first read, and each path
 * is fetched once. A read yields null when the branch or the file could not be read.
 */
export function createHeadFileReader(pr: PrCoordinates, runGh: GhRunner): (filePath: string) => string | null {
  let headRef: string | null | undefined;
  const fileTextByPath = new Map<string, string | null>();
  return (filePath) => {
    if (!fileTextByPath.has(filePath)) {
      if (headRef === undefined) headRef = readPrHeadRef(pr, runGh);
      fileTextByPath.set(filePath, headRef === null ? null : readRepoFileAtRef(pr.repo, filePath, headRef, runGh));
    }
    return fileTextByPath.get(filePath) ?? null;
  };
}
