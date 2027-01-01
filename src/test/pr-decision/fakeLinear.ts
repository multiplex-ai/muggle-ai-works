import type { LinearRunner } from "../../pr-decision/types.js";

/** One comment as Linear's GraphQL API returns it. */
export interface FakeLinearCommentNode {
  id: string;
  body: string;
  createdAt: string;
  parent: { id: string } | null;
  user: { name: string } | null;
  botActor: { id: string } | null;
}

/** An issue and its comments as a fake Linear serves them, with every request it received. */
export interface FakeLinear {
  issue: { id: string; identifier: string; url: string } | null;
  comments: FakeLinearCommentNode[];
  requests: { query: string; variables: Record<string, unknown> }[];
  /** When set, every request comes back with this error and no data. */
  refusalMessage: string | null;
  /** When true, a comment create answers `success: false`. */
  isCommentRefused: boolean;
  nextCommentNumber: number;
  runner: LinearRunner;
}

/** The id Linear addresses the fake issue by. */
export const FAKE_LINEAR_ISSUE_ID = "8d1f0c2e-3a4b-4c5d-9e6f-7a8b9c0d1e2f";
/** The fake issue's identifier. */
export const FAKE_LINEAR_IDENTIFIER = "ENG-123";
/** The fake issue's link. */
export const FAKE_LINEAR_ISSUE_URL = "https://linear.app/acme/issue/ENG-123/fix-login";

/** A fake Linear holding one issue, ENG-123, with no comments; its `runner` routes on the operation's name. */
export function createFakeLinear(): FakeLinear {
  const fake: FakeLinear = {
    issue: { id: FAKE_LINEAR_ISSUE_ID, identifier: FAKE_LINEAR_IDENTIFIER, url: FAKE_LINEAR_ISSUE_URL },
    comments: [],
    requests: [],
    refusalMessage: null,
    isCommentRefused: false,
    nextCommentNumber: 1,
    runner: (query, variables) => {
      fake.requests.push({ query: query, variables: variables });
      if (fake.refusalMessage !== null) return { data: null, errorMessage: fake.refusalMessage };
      const operationName = /^(?:query|mutation)\s+(\w+)/.exec(query)?.[1];
      const isIssueAddressed = (reference: unknown): boolean =>
        fake.issue !== null && (reference === fake.issue.id || reference === fake.issue.identifier);
      if (operationName === "DecisionIssue") {
        return { data: { issue: isIssueAddressed(variables.id) ? fake.issue : null }, errorMessage: null };
      }
      if (operationName === "DecisionComments") {
        const issue = isIssueAddressed(variables.id) ? { comments: { nodes: fake.comments } } : null;
        return { data: { issue: issue }, errorMessage: null };
      }
      if (operationName === "DecisionComment") {
        if (fake.isCommentRefused) return { data: { commentCreate: { success: false, comment: null } }, errorMessage: null };
        const input = variables.input as { issueId: string; body: string; parentId?: string };
        const id = `comment-${fake.nextCommentNumber++}`;
        fake.comments.push({
          id: id,
          body: input.body,
          createdAt: new Date(Date.UTC(2026, 11, 2, 18, fake.nextCommentNumber)).toISOString(),
          parent: input.parentId === undefined ? null : { id: input.parentId },
          user: { name: "Muggle" },
          botActor: null,
        });
        return {
          data: { commentCreate: { success: true, comment: { id: id, url: `${FAKE_LINEAR_ISSUE_URL}#comment-${id}` } } },
          errorMessage: null,
        };
      }
      return { data: null, errorMessage: `unknown operation ${operationName}` };
    },
  };
  return fake;
}
