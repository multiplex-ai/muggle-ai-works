import {
  LINEAR_COMMENTS_QUERY,
  LINEAR_COMMENT_CREATE_MUTATION,
  LINEAR_IDENTIFIER_PATTERN,
  LINEAR_ISSUE_QUERY,
  LINEAR_UNKNOWN_AUTHOR_NAME,
} from "./constants.js";
import type { LinearComment, LinearFailure, LinearIssue, LinearRunner } from "./types.js";

interface IssueResponseData {
  issue?: { id?: unknown; identifier?: unknown; url?: unknown } | null;
}

interface CommentCreateResponseData {
  commentCreate?: { success?: unknown; comment?: { id?: unknown; url?: unknown } | null } | null;
}

interface CommentsResponseData {
  issue?: { comments?: { nodes?: unknown } | null } | null;
}

interface CommentNode {
  id?: unknown;
  body?: unknown;
  createdAt?: unknown;
  parent?: { id?: unknown } | null;
  user?: { name?: unknown } | null;
  botActor?: unknown;
}

/**
 * The Linear identifier in a `Ticket:` value, given an identifier or a Linear issue URL; null for `none` or anything
 * that names no issue.
 */
export function parseTicketRef(value: string): string | null {
  return LINEAR_IDENTIFIER_PATTERN.exec(value)?.[1] ?? null;
}

/** Looks up the issue a ticket reference names, or says why Linear could not give it. */
export function readLinearIssue(ticketRef: string, runLinear: LinearRunner): LinearIssue | LinearFailure {
  const response = runLinear(LINEAR_ISSUE_QUERY, { id: ticketRef });
  if (response.errorMessage !== null) return { failure: `Linear could not read ${ticketRef}: ${response.errorMessage}` };
  const issue = (response.data as IssueResponseData | null)?.issue;
  if (issue === null || issue === undefined) return { failure: `Linear has no issue ${ticketRef}` };
  if (typeof issue.id !== "string" || typeof issue.identifier !== "string" || typeof issue.url !== "string") {
    return { failure: `Linear could not read ${ticketRef}: unexpected response` };
  }
  return { issueId: issue.id, identifier: issue.identifier, url: issue.url };
}

/** Comments on an issue, as a reply under `parentId` when it is given; the new comment's id and link. */
export function postLinearComment(
  issueId: string,
  body: string,
  parentId: string | null,
  runLinear: LinearRunner,
): { commentId: string; url: string } | LinearFailure {
  const input = parentId === null ? { issueId: issueId, body: body } : { issueId: issueId, body: body, parentId: parentId };
  const response = runLinear(LINEAR_COMMENT_CREATE_MUTATION, { input: input });
  if (response.errorMessage !== null) return { failure: `Linear could not post the comment: ${response.errorMessage}` };
  const created = (response.data as CommentCreateResponseData | null)?.commentCreate;
  const comment = created?.comment;
  if (created?.success !== true || typeof comment?.id !== "string" || typeof comment.url !== "string") {
    return { failure: "Linear refused the comment" };
  }
  return { commentId: comment.id, url: comment.url };
}

/** An issue's first hundred comments, or why Linear could not list them. */
export function listLinearComments(issueId: string, runLinear: LinearRunner): LinearComment[] | LinearFailure {
  const response = runLinear(LINEAR_COMMENTS_QUERY, { id: issueId });
  if (response.errorMessage !== null) return { failure: `Linear could not list the comments: ${response.errorMessage}` };
  const nodes = (response.data as CommentsResponseData | null)?.issue?.comments?.nodes;
  if (!Array.isArray(nodes)) return { failure: "Linear could not list the comments: unexpected response" };
  return (nodes as CommentNode[])
    .filter((node) => typeof node.id === "string" && typeof node.body === "string")
    .map((node) => ({
      commentId: node.id as string,
      body: node.body as string,
      createdAt: typeof node.createdAt === "string" ? node.createdAt : "",
      parentId: typeof node.parent?.id === "string" ? node.parent.id : null,
      authorName: typeof node.user?.name === "string" ? node.user.name : LINEAR_UNKNOWN_AUTHOR_NAME,
      isBot: node.botActor !== null && node.botActor !== undefined,
    }));
}
