/**
 * Shapes for review comment collection: repositories, what a code host returns, the persisted progress and
 * what the step depends on.
 */

import type { PreferenceValue } from "../../packages/mcps/src/shared/preferences-types.js";
import type { ITasteCustomDiscipline, TasteDisciplineId } from "../../packages/mcps/src/shared/taste-profile/types.js";
import type { StateFileTimes } from "../taste-capture/types.js";
import type { CommandRunner } from "../watch/types.js";

/** Code host a repository lives on. */
export enum ReviewProviderKind {
  GitHub = "github",
  GitLab = "gitlab",
}

/** One listing of comments a code host offers for a repository. */
export enum ReviewStream {
  LineComments = "line-comments",
  ConversationComments = "conversation-comments",
  ReviewSummaries = "review-summaries",
  /** GitLab's notes, which cover lines, summaries and conversation alike. */
  Notes = "notes",
}

/** Who the small model judges to have written a comment. */
export enum ReviewAuthorship {
  Person = "Person",
  Agent = "Agent",
  Unsure = "Unsure",
}

/** Why a code host call returned nothing. */
export enum ProviderFailure {
  RateLimited = "rate-limited",
  Failed = "failed",
}

/** A repository the user has worked in with a coding agent on this machine. */
export interface ReviewRepository {
  providerKind: ReviewProviderKind;
  host: string;
  /** `owner/name`, or a GitLab project's full group path. */
  path: string;
  /** Muggle Test project last used there; absent counts as user-wide. */
  projectId?: string;
}

/** The account the provider CLI is signed in as. */
export interface ReviewerIdentity {
  login: string;
  isBot: boolean;
}

/** One comment as a code host returns it, anyone's. */
export interface ProviderComment {
  /** Web URL of the comment. */
  url: string;
  authorLogin: string;
  isBotAuthor: boolean;
  isPostedByApp: boolean;
  body: string;
  createdAt: string;
  /** What the comment answered: the file, code or comment it was written on. */
  answeredText: string;
}

/** One page of a listing, newest first. */
export interface CommentPage {
  comments: ProviderComment[];
  /** Time of the oldest entry on the page, whoever wrote it. */
  oldestAt?: string;
  /** Absent on the last page. */
  nextCursor?: string;
}

/** The value a code host call returned, or why there is none. */
export type ProviderRead<Value> = { value: Value; failure?: undefined } | { value?: undefined; failure: ProviderFailure };

/** One page request. */
export interface CommentPageRequest {
  repository: ReviewRepository;
  stream: ReviewStream;
  login: string;
  /** ISO-8601 lower bound of the listing. */
  since: string;
  /** `nextCursor` of the page before; absent for the first page. */
  cursor?: string;
  timeoutMs: number;
}

/** Read-only access to one kind of code host. Each method makes one provider call. */
export interface ReviewProvider {
  streams: readonly ReviewStream[];
  readReviewer: (host: string, timeoutMs: number) => ProviderRead<ReviewerIdentity>;
  readCommentPage: (request: CommentPageRequest) => ProviderRead<CommentPage>;
}

/** One provider CLI invocation. */
export interface ProviderCliCall {
  executable: string;
  args: string[];
  timeoutMs: number;
}

/** Runs one provider CLI call and parses its JSON. */
export type ProviderCli = (call: ProviderCliCall) => ProviderRead<unknown>;

/** A comment of the user's own that carries no agent or tool mark, already screened. */
export interface CandidateComment {
  /** Same key the journal recognises the comment by. */
  commentKey: string;
  url: string;
  said: string;
  context: string;
  createdAt: string;
}

/** A candidate the model judged to be a person's own taste. */
export interface JudgedComment {
  candidate: CandidateComment;
  discipline: TasteDisciplineId;
  decided: string;
}

/** One model call over a batch of candidates. */
export interface CommentJudgementRequest {
  candidates: CandidateComment[];
  runDir: string;
  timeoutMs: number;
  /** The user's custom disciplines, read when the batch is judged; none when omitted. */
  customDisciplines?: readonly ITasteCustomDiscipline[];
}

/** A batch whose model call has failed, named by its first comment. */
export interface FailedCommentBatch {
  commentKey: string;
  failureCount: number;
}

/** How far one repository's listing has been read. */
export interface StreamProgress {
  /** Comments older than this are not read again. */
  since: string;
  /** Set while a pass over the listing is under way. */
  passStartedAt?: string;
  cursor?: string;
  /** Oldest time the pass has reached; the stream that reached least far back goes first. */
  reachedAt?: string;
  /** Creation times of the comments already judged, keyed by comment key, so none is judged twice. */
  judged: Record<string, string>;
  /** No pass before this time. */
  nextPassAt?: string;
  failedBatch?: FailedCommentBatch;
}

/** A host that is not asked again before `retryAt`. */
export interface HostBackoff {
  retryAt: string;
  /** Consecutive rate-limited calls. */
  rateLimitCount: number;
}

/** What collection carries between ticks. Never holds comment text. */
export interface ReviewState extends StateFileTimes {
  /** ISO-8601 time of the opt-in; absent while collection is off. */
  collectSince?: string;
  repositories: ReviewRepository[];
  repositoriesRefreshedAt?: string;
  /** Progress keyed by host, repository path and stream. */
  streams: Record<string, StreamProgress>;
  hostBackoffs: Record<string, HostBackoff>;
  /** ISO-8601 time signals were last written. */
  lastCollectionAt?: string;
}

/** One listing of one repository. */
export interface RepositoryStream {
  repository: ReviewRepository;
  stream: ReviewStream;
  streamKey: string;
}

/** Everything the collection step reads from the machine, so tests can supply it. */
export interface ReviewDeps {
  /** Muggle home directory. */
  dataDir: string;
  claudeProjectsDir: string;
  readCollectionPreference: () => PreferenceValue;
  readChatCapturePreference: () => PreferenceValue;
  isUsageNearLimit: (nowMs: number) => boolean;
  /** Returns the model's raw judgements, or undefined when the call failed. */
  judgeComments: (request: CommentJudgementRequest) => unknown[] | undefined;
  resolveProjectId: (cwd: string) => string | undefined;
  /** Runs `git`, `gh` and `glab`. */
  runCommand: CommandRunner;
  nowMs: () => number;
}
