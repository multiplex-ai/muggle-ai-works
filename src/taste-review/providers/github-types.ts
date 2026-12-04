/**
 * The parts of GitHub's answers collection reads.
 */

/** An account, as `gh api user` or a comment names it. */
export interface GitHubUser {
  login?: string;
  type?: string;
}

/** A line comment or a conversation comment. */
export interface GitHubComment {
  id?: number;
  html_url?: string;
  body?: string;
  created_at?: string;
  user?: GitHubUser | null;
  performed_via_github_app?: object | null;
  /** Line comments only. */
  path?: string;
  diff_hunk?: string;
  in_reply_to_id?: number;
}

/** The answer of the review summary search. */
export interface GitHubReviewSearch {
  data?: {
    search?: {
      pageInfo?: { hasNextPage?: boolean; endCursor?: string };
      nodes?: Array<{
        title?: string;
        updatedAt?: string;
        reviews?: {
          nodes?: Array<{
            url?: string;
            body?: string;
            submittedAt?: string | null;
            author?: { login?: string; __typename?: string } | null;
          }>;
        };
      } | null>;
    };
  };
}
