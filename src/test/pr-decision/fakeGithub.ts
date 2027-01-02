import { mkdirSync, mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { PR_HEAD_PROJECTION } from "../../pr-decision/constants.js";
import type { GithubIssueComment, GithubReviewComment } from "../../pr-decision/types.js";
import type { GhRunner } from "../../pr-walkthrough/types.js";

/** A PR's conversation as a fake `gh` serves it, and every body posted to it. */
export interface FakePullRequest {
  comments: GithubIssueComment[];
  postedBodies: string[];
  authorLogin: string;
  isPostRefused: boolean;
  isListingRefused: boolean;
  nextCommentId: number;
  headRef: string;
  headSha: string;
  /** Repo-relative path to text, as the PR's head commit holds each file. */
  headFiles: Record<string, string>;
  /** Every path read at the head, by branch or by commit, in order. */
  contentReads: string[];
  isHeadRefRefused: boolean;
  isFileReadRefused: boolean;
  /** The head branch was deleted, as after a merge: a read by branch name finds nothing, a read by commit still works. */
  isHeadBranchDeleted: boolean;
  /** GitHub cut every file's text short. */
  isBlobTruncated: boolean;
  /** The PR's review comments, thread roots and replies alike, oldest first. */
  reviewComments: GithubReviewComment[];
  /** Every body posted as a review-thread reply, in order. */
  threadReplyBodies: string[];
  /** Review comment ids whose reply post GitHub refuses. */
  refusedThreadIds: number[];
  isReviewListingRefused: boolean;
  nextReviewCommentId: number;
}

export const FAKE_REPO = "acme/web";
export const FAKE_PR_NUMBER = 7;
export const FAKE_HEAD_REF = "users/me/fix-login";
export const FAKE_HEAD_SHA = "4f1c2e9d0b7a4c3e8f1a2b3c4d5e6f708192a3b4";

/** A fake PR with no comments yet. */
export function createFakePullRequest(): FakePullRequest {
  return {
    comments: [],
    postedBodies: [],
    authorLogin: "pr-author",
    isPostRefused: false,
    isListingRefused: false,
    nextCommentId: 1000,
    headRef: FAKE_HEAD_REF,
    headSha: FAKE_HEAD_SHA,
    headFiles: {},
    contentReads: [],
    isHeadRefRefused: false,
    isFileReadRefused: false,
    isHeadBranchDeleted: false,
    isBlobTruncated: false,
    reviewComments: [],
    threadReplyBodies: [],
    refusedThreadIds: [],
    isReviewListingRefused: false,
    nextReviewCommentId: 9000,
  };
}

/**
 * A `gh` stand-in answering the issue-comment listing, comment posts, the review-comment listing and thread replies,
 * the PR author and head lookups, and the GraphQL file read at the head commit (or head branch, while it exists) from
 * `pullRequest`.
 */
export function fakeGhRunner(pullRequest: FakePullRequest): GhRunner {
  const commentsPath = `repos/${FAKE_REPO}/issues/${FAKE_PR_NUMBER}/comments`;
  const reviewCommentsPath = `repos/${FAKE_REPO}/pulls/${FAKE_PR_NUMBER}/comments`;
  const threadReplyPath = new RegExp(`^${reviewCommentsPath}/(\\d+)/replies$`);
  const [fakeOwner, fakeName] = FAKE_REPO.split("/");
  return (args, input) => {
    if (args[1] === "graphql") {
      if (pullRequest.isFileReadRefused) return null;
      const field = (name: string): string | undefined =>
        args.find((arg) => arg.startsWith(`${name}=`))?.slice(name.length + 1);
      if (field("owner") !== fakeOwner || field("name") !== fakeName) {
        return JSON.stringify({ data: { repository: null }, errors: [{ type: "NOT_FOUND" }] });
      }
      const expression = field("expression") ?? "";
      const revisions = pullRequest.isHeadBranchDeleted ? [pullRequest.headSha] : [pullRequest.headSha, pullRequest.headRef];
      const revision = revisions.find((candidate) => expression.startsWith(`${candidate}:`));
      const path = revision === undefined ? null : expression.slice(revision.length + 1);
      if (path !== null) pullRequest.contentReads.push(path);
      const fileText = path === null ? undefined : pullRequest.headFiles[path];
      const blob = fileText === undefined ? null : { text: fileText, isTruncated: pullRequest.isBlobTruncated };
      return JSON.stringify({ data: { repository: { object: blob } } });
    }
    if (args.includes(`repos/${FAKE_REPO}/pulls/${FAKE_PR_NUMBER}`) && args.includes(PR_HEAD_PROJECTION)) {
      if (pullRequest.isHeadRefRefused) return null;
      return `${JSON.stringify({ branch: pullRequest.headRef, commitSha: pullRequest.headSha })}\n`;
    }
    if (args.includes("--paginate") && args.includes(reviewCommentsPath)) {
      return pullRequest.isReviewListingRefused ? null : JSON.stringify(pullRequest.reviewComments);
    }
    const threadReplyMatch = args.includes("POST") ? args.map((arg) => threadReplyPath.exec(arg)).find(Boolean) : undefined;
    if (threadReplyMatch) {
      const repliedToId = Number(threadReplyMatch[1]);
      const repliedTo = pullRequest.reviewComments.find((comment) => comment.id === repliedToId);
      if (!repliedTo || pullRequest.refusedThreadIds.includes(repliedToId)) return null;
      const body = (JSON.parse(input ?? "{}") as { body: string }).body;
      const commentId = pullRequest.nextReviewCommentId;
      pullRequest.nextReviewCommentId += 1;
      pullRequest.threadReplyBodies.push(body);
      pullRequest.reviewComments.push({
        id: commentId,
        body: body,
        in_reply_to_id: repliedTo.in_reply_to_id ?? repliedTo.id,
        created_at: "2026-12-01T10:00:00Z",
        author_association: "OWNER",
        user: { login: "loop-account", type: "User" },
      });
      return JSON.stringify({ id: commentId, in_reply_to_id: repliedTo.in_reply_to_id ?? repliedTo.id });
    }
    if (args.includes("--paginate") && args.includes(commentsPath)) {
      return pullRequest.isListingRefused ? null : JSON.stringify(pullRequest.comments);
    }
    if (args.includes("POST") && args.includes(commentsPath)) {
      if (pullRequest.isPostRefused) return null;
      const body = (JSON.parse(input ?? "{}") as { body: string }).body;
      const commentId = pullRequest.nextCommentId;
      pullRequest.nextCommentId += 1;
      pullRequest.postedBodies.push(body);
      pullRequest.comments.push({
        id: commentId,
        body: body,
        html_url: `https://github.com/${FAKE_REPO}/pull/${FAKE_PR_NUMBER}#issuecomment-${commentId}`,
        created_at: "2026-12-01T10:00:00Z",
        updated_at: "2026-12-01T10:00:00Z",
        author_association: "OWNER",
        user: { login: "loop-account", type: "User" },
      });
      return JSON.stringify({ id: commentId, html_url: pullRequest.comments.at(-1)?.html_url });
    }
    if (args.includes(`repos/${FAKE_REPO}/pulls/${FAKE_PR_NUMBER}`) && args.includes(".user.login")) {
      return `${pullRequest.authorLogin}\n`;
    }
    return null;
  };
}

/**
 * A throwaway checkout as git's own files describe it: `origin` at `repo` on GitHub, `branch` checked out. The
 * working-tree match reads these files without running git.
 */
export function createFakeCheckout(repo: string = FAKE_REPO, branch: string = FAKE_HEAD_REF): string {
  const checkoutPath = mkdtempSync(join(tmpdir(), "pr-decision-tree-"));
  mkdirSync(join(checkoutPath, ".git"));
  writeFileSync(join(checkoutPath, ".git", "HEAD"), `ref: refs/heads/${branch}\n`);
  writeFileSync(join(checkoutPath, ".git", "config"), `[remote "origin"]\n\turl = https://github.com/${repo}.git\n`);
  return checkoutPath;
}

/** A fresh slot dir named `slug` inside a throwaway sessions tree. */
export function createSlotDirectory(slug: string): string {
  const sessionsDir = mkdtempSync(join(tmpdir(), "pr-decision-"));
  const slotPath = join(sessionsDir, slug);
  mkdirSync(slotPath);
  return slotPath;
}
