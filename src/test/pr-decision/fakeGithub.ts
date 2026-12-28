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
  headRef: string;
  /** Repo-relative path to text, as the PR's head branch holds each file. */
  headFiles: Record<string, string>;
  /** Every path the contents API was asked for, in order. */
  contentReads: string[];
}

export const FAKE_REPO = "acme/web";
export const FAKE_PR_NUMBER = 7;
export const FAKE_HEAD_REF = "users/me/fix-login";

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
    headFiles: {},
    contentReads: [],
  };
}

/**
 * A `gh` stand-in answering the issue-comment listing, comment posts, the PR author and head-branch lookups, and the
 * contents API at the head branch from `pullRequest`.
 */
export function fakeGhRunner(pullRequest: FakePullRequest): GhRunner {
  const commentsPath = `repos/${FAKE_REPO}/issues/${FAKE_PR_NUMBER}/comments`;
  const contentsPrefix = `repos/${FAKE_REPO}/contents/`;
  return (args, input) => {
    const headRefQuery = `?ref=${encodeURIComponent(pullRequest.headRef)}`;
    const contentsArg = args.find((arg) => arg.startsWith(contentsPrefix));
    if (contentsArg !== undefined) {
      if (!contentsArg.endsWith(headRefQuery)) return null;
      const path = decodeURIComponent(contentsArg.slice(contentsPrefix.length, -headRefQuery.length));
      pullRequest.contentReads.push(path);
      const fileText = pullRequest.headFiles[path];
      if (fileText === undefined) return null;
      return JSON.stringify({ type: "file", encoding: "base64", content: Buffer.from(fileText, "utf-8").toString("base64") });
    }
    if (args.includes(`repos/${FAKE_REPO}/pulls/${FAKE_PR_NUMBER}`) && args.includes(".head.ref")) {
      return `${pullRequest.headRef}\n`;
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

/** A fresh slot dir named `slug` inside a throwaway sessions tree. */
export function createSlotDirectory(slug: string): string {
  const sessionsDir = mkdtempSync(join(tmpdir(), "pr-decision-"));
  const slotPath = join(sessionsDir, slug);
  mkdirSync(slotPath);
  return slotPath;
}
