/**
 * Reads comments from GitHub through `gh`: line comments and conversation comments from the repository-wide
 * REST listings, review summaries by searching the pull requests the reviewer reviewed. Reads only.
 */

import { DIFF_HUNK_CONTEXT_LINES, PROVIDER_PAGE_SIZE } from "../constants.js";
import {
  ProviderFailure,
  ReviewStream,
  type CommentPage,
  type CommentPageRequest,
  type ProviderCli,
  type ProviderComment,
  type ProviderRead,
  type ReviewProvider,
} from "../types.js";
import { GITHUB_BOT_ACCOUNT_TYPE, GITHUB_PULL_REQUEST_URL_PATTERN, GITHUB_REVIEW_SEARCH_QUERY } from "./github-constants.js";
import type { GitHubComment, GitHubReviewSearch, GitHubUser } from "./github-types.js";

function answeredTextOf(comment: GitHubComment, commentsById: Map<number, GitHubComment>): string {
  if (comment.path === undefined) {
    return `Conversation comment on pull request #${GITHUB_PULL_REQUEST_URL_PATTERN.exec(comment.html_url ?? "")?.[1]}`;
  }
  const repliedTo = comment.in_reply_to_id === undefined ? undefined : commentsById.get(comment.in_reply_to_id);
  const codeTail = (comment.diff_hunk ?? "").split("\n").slice(-DIFF_HUNK_CONTEXT_LINES).join("\n");
  return [`Line comment on ${comment.path}`, repliedTo?.body ? `In reply to: ${repliedTo.body}` : "", codeTail]
    .filter((part) => part !== "")
    .join("\n");
}

function restPage(listed: GitHubComment[], page: number): CommentPage {
  const commentsById = new Map(listed.flatMap((comment) => (comment.id === undefined ? [] : [[comment.id, comment] as const])));
  const comments = listed.flatMap((comment): ProviderComment[] => {
    // The conversation listing also carries issue comments, which are not review comments.
    if (!comment.html_url?.includes("/pull/") || !comment.created_at || !comment.user?.login) return [];
    return [
      {
        url: comment.html_url,
        authorLogin: comment.user.login,
        isBotAuthor: comment.user.type === GITHUB_BOT_ACCOUNT_TYPE,
        isPostedByApp: Boolean(comment.performed_via_github_app),
        body: comment.body ?? "",
        createdAt: comment.created_at,
        answeredText: answeredTextOf(comment, commentsById),
      },
    ];
  });
  return {
    comments: comments,
    oldestAt: listed[listed.length - 1]?.created_at,
    ...(listed.length === PROVIDER_PAGE_SIZE ? { nextCursor: String(page + 1) } : {}),
  };
}

function searchPage(response: GitHubReviewSearch): CommentPage | undefined {
  const search = response.data?.search;
  if (!search?.nodes) return undefined;
  const pullRequests = search.nodes.flatMap((node) => node ?? []);
  const comments = pullRequests.flatMap((pullRequest) =>
    (pullRequest.reviews?.nodes ?? []).flatMap((review): ProviderComment[] => {
      // A review not yet submitted has no time.
      if (!review.url || !review.submittedAt || !review.author?.login) return [];
      return [
        {
          url: review.url,
          authorLogin: review.author.login,
          isBotAuthor: review.author.__typename === GITHUB_BOT_ACCOUNT_TYPE,
          isPostedByApp: false,
          body: review.body ?? "",
          createdAt: review.submittedAt,
          answeredText: `Review summary of the pull request "${pullRequest.title ?? ""}"`,
        },
      ];
    }),
  );
  const { hasNextPage, endCursor } = search.pageInfo ?? {};
  return {
    comments: comments,
    oldestAt: pullRequests[pullRequests.length - 1]?.updatedAt,
    ...(hasNextPage && endCursor ? { nextCursor: endCursor } : {}),
  };
}

function readSearchPage(runCli: ProviderCli, request: CommentPageRequest): ProviderRead<CommentPage> {
  const { repository, login, since, cursor } = request;
  const sinceDate = since.slice(0, "yyyy-mm-dd".length);
  const search = `repo:${repository.path} is:pr reviewed-by:${login} updated:>=${sinceDate} sort:updated-desc`;
  const variables = [`query=${GITHUB_REVIEW_SEARCH_QUERY}`, `search=${search}`, `login=${login}`];
  if (cursor !== undefined) variables.push(`cursor=${cursor}`);
  const read = runCli({
    executable: "gh",
    args: ["api", "--hostname", repository.host, "graphql", ...variables.flatMap((variable) => ["-f", variable])],
    timeoutMs: request.timeoutMs,
  });
  if (read.failure !== undefined) return read;
  const page = searchPage(read.value as GitHubReviewSearch);
  return page ? { value: page } : { failure: ProviderFailure.Failed };
}

function readRestPage(runCli: ProviderCli, request: CommentPageRequest): ProviderRead<CommentPage> {
  const resource = request.stream === ReviewStream.LineComments ? "pulls" : "issues";
  const page = Number(request.cursor ?? 1);
  const query = `sort=created&direction=desc&since=${request.since}&per_page=${PROVIDER_PAGE_SIZE}&page=${page}`;
  const read = runCli({
    executable: "gh",
    args: ["api", "--hostname", request.repository.host, `repos/${request.repository.path}/${resource}/comments?${query}`],
    timeoutMs: request.timeoutMs,
  });
  if (read.failure !== undefined) return read;
  return Array.isArray(read.value) ? { value: restPage(read.value as GitHubComment[], page) } : { failure: ProviderFailure.Failed };
}

/** GitHub behind the shared provider interface. */
export function createGitHubProvider(runCli: ProviderCli): ReviewProvider {
  return {
    streams: [ReviewStream.LineComments, ReviewStream.ConversationComments, ReviewStream.ReviewSummaries],
    readReviewer: (host, timeoutMs) => {
      const read = runCli({ executable: "gh", args: ["api", "--hostname", host, "user"], timeoutMs: timeoutMs });
      if (read.failure !== undefined) return read;
      const user = read.value as GitHubUser | null;
      if (!user?.login) return { failure: ProviderFailure.Failed };
      return { value: { login: user.login, isBot: user.type === GITHUB_BOT_ACCOUNT_TYPE } };
    },
    readCommentPage: (request) =>
      request.stream === ReviewStream.ReviewSummaries ? readSearchPage(runCli, request) : readRestPage(runCli, request),
  };
}
