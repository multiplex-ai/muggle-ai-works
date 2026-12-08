/**
 * Values only the GitHub provider uses.
 */

import { GITHUB_REVIEWS_PER_PULL_REQUEST, GITHUB_REVIEW_SEARCH_PAGE_SIZE } from "../constants.js";

/** Account type GitHub gives a bot. */
export const GITHUB_BOT_ACCOUNT_TYPE = "Bot";

/** Reads the pull request number out of a comment's web URL. */
export const GITHUB_PULL_REQUEST_URL_PATTERN = /\/pull\/(\d+)#/;

/** The reviewer's review summaries, which GitHub lists per pull request only. */
export const GITHUB_REVIEW_SEARCH_QUERY = `query($search: String!, $login: String!, $cursor: String) {
  search(query: $search, type: ISSUE, first: ${GITHUB_REVIEW_SEARCH_PAGE_SIZE}, after: $cursor) {
    pageInfo { hasNextPage endCursor }
    nodes { ... on PullRequest {
      title
      updatedAt
      reviews(author: $login, last: ${GITHUB_REVIEWS_PER_PULL_REQUEST}) { nodes { url body submittedAt author { login __typename } } }
    } }
  }
}`;
