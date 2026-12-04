/**
 * Reads merge request notes from GitLab through `glab`, from each project's comment events. Reads only.
 */

import { PROVIDER_PAGE_SIZE } from "../constants.js";
import {
  ProviderFailure,
  ReviewStream,
  type CommentPage,
  type CommentPageRequest,
  type ProviderCli,
  type ProviderComment,
  type ProviderRead,
  type ReviewProvider,
  type ReviewRepository,
} from "../types.js";
import { GITLAB_DATE_FILTER_STEP_MS, GITLAB_MERGE_REQUEST_NOTEABLE_TYPE } from "./gitlab-constants.js";
import type { GitLabCommentEvent, GitLabUser } from "./gitlab-types.js";

function commentOfEvent(event: GitLabCommentEvent, repository: ReviewRepository): ProviderComment[] {
  const note = event.note;
  if (!note?.id || note.system || note.noteable_type !== GITLAB_MERGE_REQUEST_NOTEABLE_TYPE) return [];
  if (!note.noteable_iid || !note.created_at || !note.author?.username) return [];
  const filePath = note.position?.new_path;
  const writtenOn = filePath ? `Line comment on ${filePath}` : "Comment";
  return [
    {
      url: `https://${repository.host}/${repository.path}/-/merge_requests/${note.noteable_iid}#note_${note.id}`,
      authorLogin: note.author.username,
      isBotAuthor: note.author.bot === true,
      isPostedByApp: false,
      body: note.body ?? "",
      createdAt: note.created_at,
      answeredText: `${writtenOn} on the merge request "${event.target_title ?? ""}"`,
    },
  ];
}

function readEventPage(runCli: ProviderCli, request: CommentPageRequest): ProviderRead<CommentPage> {
  const page = Number(request.cursor ?? 1);
  // GitLab's `after` leaves out the date it names.
  const afterDate = new Date(Date.parse(request.since) - GITLAB_DATE_FILTER_STEP_MS).toISOString().slice(0, "yyyy-mm-dd".length);
  const query = `action=commented&after=${afterDate}&sort=desc&per_page=${PROVIDER_PAGE_SIZE}&page=${page}`;
  const projectRoute = `projects/${encodeURIComponent(request.repository.path)}`;
  const read = runCli({
    executable: "glab",
    args: ["api", "--hostname", request.repository.host, `${projectRoute}/events?${query}`],
    timeoutMs: request.timeoutMs,
  });
  if (read.failure !== undefined) return read;
  if (!Array.isArray(read.value)) return { failure: ProviderFailure.Failed };
  const events = read.value as GitLabCommentEvent[];
  return {
    value: {
      comments: events.flatMap((event) => commentOfEvent(event, request.repository)),
      oldestAt: events[events.length - 1]?.created_at,
      ...(events.length === PROVIDER_PAGE_SIZE ? { nextCursor: String(page + 1) } : {}),
    },
  };
}

/** GitLab behind the shared provider interface. */
export function createGitLabProvider(runCli: ProviderCli): ReviewProvider {
  return {
    streams: [ReviewStream.Notes],
    readReviewer: (host, timeoutMs) => {
      const read = runCli({ executable: "glab", args: ["api", "--hostname", host, "user"], timeoutMs: timeoutMs });
      if (read.failure !== undefined) return read;
      const user = read.value as GitLabUser | null;
      if (!user?.username) return { failure: ProviderFailure.Failed };
      return { value: { login: user.username, isBot: user.bot === true } };
    },
    readCommentPage: (request) => readEventPage(runCli, request),
  };
}
