/**
 * Picks out of a page the comments still worth judging, screened before anything else sees them.
 */

import { reviewCommentKeyOf } from "../../packages/mcps/src/shared/taste-profile/taste-review-comment-key.js";
import { TURN_MAX_CHARACTERS } from "../taste-capture/constants.js";
import { screenChatText } from "../taste-capture/screening.js";
import { isUnmarkedOwnComment, ownWordsOf, splitQuotedLines } from "./comment-authorship.js";
import { REVIEW_CONTEXT_MAX_CHARACTERS } from "./constants.js";
import type { CandidateComment, ProviderComment, ReviewerIdentity } from "./types.js";

function candidateOf(comment: ProviderComment, commentKey: string): CandidateComment | undefined {
  const said = screenChatText(ownWordsOf(comment.body)).slice(0, TURN_MAX_CHARACTERS).trim();
  if (said === "") return undefined;
  const { quotedText } = splitQuotedLines(comment.body);
  const answeredText = [comment.answeredText, quotedText].filter((part) => part !== "").join("\n");
  return {
    commentKey: commentKey,
    url: comment.url,
    said: said,
    context: screenChatText(answeredText).slice(0, REVIEW_CONTEXT_MAX_CHARACTERS),
    createdAt: comment.createdAt,
  };
}

/**
 * The reviewer's own unmarked comments created since `since` that were neither judged nor journaled yet, in
 * the page's order.
 */
export function selectCandidates({
  comments,
  reviewer,
  since,
  handledKeys,
}: {
  comments: ProviderComment[];
  reviewer: ReviewerIdentity;
  since: string;
  handledKeys: ReadonlySet<string>;
}): CandidateComment[] {
  const sinceMs = Date.parse(since);
  return comments.flatMap((comment) => {
    const commentKey = reviewCommentKeyOf(comment.url);
    // A comment with no key could not be recognised again, so it is left out.
    if (commentKey === undefined || handledKeys.has(commentKey)) return [];
    if (!(Date.parse(comment.createdAt) >= sinceMs) || !isUnmarkedOwnComment(comment, reviewer)) return [];
    return candidateOf(comment, commentKey) ?? [];
  });
}
