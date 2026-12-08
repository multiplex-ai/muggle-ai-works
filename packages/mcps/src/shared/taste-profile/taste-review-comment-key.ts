/**
 * Recognises one review comment however its URL was written.
 */

import { TASTE_REVIEW_COMMENT_URL_PATTERNS } from "./constants.js";

/**
 * The comment a source URL names; undefined for a URL that names no single comment, such as a PR's.
 * @returns e.g. `line:123` for both `…/pull/4#discussion_r123` and `…/pulls/comments/123`.
 */
export function reviewCommentKeyOf(sourceRef: string): string | undefined {
  for (const { commentType, urlPattern } of TASTE_REVIEW_COMMENT_URL_PATTERNS) {
    const commentId = urlPattern.exec(sourceRef)?.[1];
    if (commentId !== undefined) return `${commentType}:${commentId}`;
  }
  return undefined;
}
