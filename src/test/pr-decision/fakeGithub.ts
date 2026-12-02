import { mkdirSync, mkdtempSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import type { GithubIssueComment } from "../../pr-decision/types.js";
import type { GhRunner } from "../../pr-walkthrough/types.js";

/** A PR's conversation as a fake `gh` serves it, and every body posted to it. */
export interface FakePullRequest {
  comments: GithubIssueComment[];
  postedBodies: string[];
  authorLogin: string;
  isPostRefused: boolean;
  isListingRefused: boolean;
  nextCommentId: number;
}

export const FAKE_REPO = "acme/web";
export const FAKE_PR_NUMBER = 7;

/** A fake PR with no comments yet. */
export function createFakePullRequest(): FakePullRequest {
  return {
    comments: [],
    postedBodies: [],
    authorLogin: "pr-author",
    isPostRefused: false,
    isListingRefused: false,
    nextCommentId: 1000,
  };
}

/** A `gh` stand-in answering the issue-comment listing, comment posts, and the PR author lookup from `pullRequest`. */
export function fakeGhRunner(pullRequest: FakePullRequest): GhRunner {
  const commentsPath = `repos/${FAKE_REPO}/issues/${FAKE_PR_NUMBER}/comments`;
  return (args, input) => {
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

/** A fresh slot dir named `slug` inside a throwaway sessions tree. */
export function createSlotDirectory(slug: string): string {
  const sessionsDir = mkdtempSync(join(tmpdir(), "pr-decision-"));
  const slotPath = join(sessionsDir, slug);
  mkdirSync(slotPath);
  return slotPath;
}
