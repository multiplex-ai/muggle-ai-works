import type { PreferenceKey, PreferenceValue } from "../../packages/mcps/src/shared/preferences-types.js";
import type { GhRunner } from "../pr-walkthrough/types.js";

/** Where a decision posted on a PR stands, spelled as `last_seen.json` records it. */
export enum DecisionState {
  Open = "open",
  Answered = "answered",
  Defaulted = "defaulted",
}

/** Where a decision is asked, spelled as `last_seen.json` records it and `--channel` names it. */
export enum DecisionChannel {
  Chat = "chat",
  PullRequest = "pr",
  SpecDocument = "spec",
  Ticket = "ticket",
}

/**
 * One decision as `last_seen.json` records it under its PR entry's `decisions`, keyed by decision id.
 *
 * Output shape: `{ state: "open", question: "Ship with E2E failing?", options: ["Repair", "Waive"], defaultOption: 1,
 * defaultAfterEpochSeconds: 1764700000, commentId: 6809364360, choice: null, choiceText: null, answeredBy: null,
 * answeredAtEpochSeconds: null, blocks: "e2e-decision", channel: "pr", documentPath: null, fallbackFrom: null,
 * fallbackReason: null, ticketIssueId: null, ticketIdentifier: null, ticketCommentId: null, ticketUrl: null,
 * threadCommentIds: [] }`
 */
export interface DecisionRecord {
  state: DecisionState;
  question: string;
  options: string[];
  /** The 1-based option taken when nobody answers, or null when the decision has no safe default. */
  defaultOption: number | null;
  /** When the default is taken, or null when it never is automatically. */
  defaultAfterEpochSeconds: number | null;
  /** The decision comment's id, or `NO_DECISION_COMMENT_ID` for a decision asked in the spec document or on the ticket. */
  commentId: number;
  /** The 1-based option chosen, or null while open or for a free-text `other` answer. */
  choice: number | null;
  /** The chosen option's text, or the free text of an `other` answer. */
  choiceText: string | null;
  /** The login whose reply answered, or null for a ticked box (GitHub does not say who ticked it) or a default. */
  answeredBy: string | null;
  answeredAtEpochSeconds: number | null;
  /** The directive dispatched once answered, e.g. `e2e-decision`, `fix-ci`, `rebase`, `bootstrap-context`. */
  blocks: string;
  /** Where the decision was asked; a record written before channels existed reads as the pull request. */
  channel: DecisionChannel;
  /** The repo-relative spec document carrying the decision, or null when it is not asked in one. */
  documentPath: string | null;
  /** The channel the decision was meant for when it had to be asked elsewhere, or null when it was not. */
  fallbackFrom: DecisionChannel | null;
  /** Why the decision was asked away from `fallbackFrom`, or null when it was not. */
  fallbackReason: string | null;
  /** Linear's id of the issue the decision is asked on, which outlives a change of identifier; null off the ticket. */
  ticketIssueId: string | null;
  /** The issue's identifier when the decision was posted, e.g. `ENG-123`; null off the ticket. */
  ticketIdentifier: string | null;
  /** The Linear comment carrying the decision, whose thread its answer and receipt go in; null off the ticket. */
  ticketCommentId: string | null;
  /** The link to that Linear comment; null off the ticket. */
  ticketUrl: string | null;
  /** The review comments whose threads carry a copy of the decision, where a `/muggle` reply answers it too. */
  threadCommentIds: number[];
}

/** What a decision comment renders: the decision, the slot it belongs to, and its default. */
export interface DecisionCommentSpec {
  decisionId: string;
  slotSlug: string;
  question: string;
  options: string[];
  defaultOption: number | null;
  defaultAfterEpochSeconds: number | null;
  blocks: string;
  /** Why the decision is asked here and not in the owner's channel, or null when it is asked where they chose. */
  fallbackReason: string | null;
}

/** The marker's identity of a decision comment. */
export interface DecisionMarker {
  decisionId: string;
  slotSlug: string;
}

/** A PR conversation comment as GitHub's issue-comments API returns it, narrowed to the fields answers are read from. */
export interface GithubIssueComment {
  id: number;
  body: string;
  html_url?: string;
  created_at?: string;
  updated_at?: string;
  author_association?: string;
  user?: { login?: string; type?: string } | null;
}

/** A PR review comment as the REST API lists it: a thread's root, or a reply naming the root in `in_reply_to_id`. */
export interface GithubReviewComment extends GithubIssueComment {
  in_reply_to_id?: number;
}

/** An answer read from a PR: a 1-based option, or the free text of an `other` reply. */
export interface DecisionAnswer {
  choice: number | null;
  choiceText: string;
  answeredBy: string | null;
  answeredAtEpochSeconds: number;
}

/** A reply's answer as its `/muggle` line spells it, before the option is checked against the decision. */
export interface ReplyAnswer {
  /** The decision the reply names (`/muggle <id> <n>`), or null for a bare reply. */
  decisionId: string | null;
  /** The 1-based option named, or null for `/muggle other: <text>`. */
  choice: number | null;
  /** The free text of an `other` answer; empty for a numbered one. */
  otherText: string;
}

/** Who may answer a decision besides a repo writer: the PR's author. */
export interface AnswerEligibility {
  prAuthorLogin: string | null;
}

/** `muggle decision post`'s request, flags already parsed. */
export interface DecisionPostRequest {
  slotPath: string;
  repo: string;
  prNumber: number;
  decisionId: string;
  question: string;
  options: string[];
  defaultOption: number | null;
  defaultAfterSeconds: number | null;
  blocks: string;
  /** The channel `--channel` names, or null to resolve the owner's channel from their preferences. */
  channelOverride: DecisionChannel | null;
  /** Why a spec decision is re-posted under `--channel`, or null for a first post. */
  fallbackReason: string | null;
  /** The review comments whose threads get a copy of a `--channel pr` decision; empty for none. */
  threadCommentIds: number[];
  /** The command's own checkout, tried after the slot's working trees for the one on the PR's repo and branch. */
  workingDirectory: string;
}

/** `muggle decision read`'s request, flags already parsed. */
export interface DecisionReadRequest {
  slotPath: string;
  repo: string;
  prNumber: number;
  decisionId: string | null;
  /** The command's own checkout, tried after the slot's working trees for the one on the PR's repo and branch. */
  workingDirectory: string;
}

/** The provider, clock, preferences and environment a decision command runs against; tests substitute each. */
export interface DecisionDeps {
  runGh: GhRunner;
  nowEpochSeconds: () => number;
  /** One preference as the user's file over the shipped defaults sets it, or undefined when neither does. */
  readPreference: (preferenceKey: PreferenceKey) => string | undefined;
  /** The environment the unattended-run variables are read from. */
  environment: Record<string, string | undefined>;
  /** Sends a request to Linear, or null when `LINEAR_API_KEY` is not set where this runs. */
  runLinear: LinearRunner | null;
}

/** What `resolveDecisionChannel` weighs: the owner's two preferences, the slot's spec document and ticket, and who can answer. */
export interface DecisionChannelInput {
  preferredChannel: PreferenceValue;
  preferredDocument: PreferenceValue;
  /** The repo-relative spec document the slot records, or null when it records none. */
  specDocumentPath: string | null;
  isSpecDocumentAtHead: boolean;
  isChatReachable: boolean;
  /**
   * The issue the slot's ticket names, or why Linear could not give it; null when the slot records no ticket. Read
   * only when `preferredDocument` is `ticket`, else null.
   */
  ticketIssue: LinearIssue | LinearFailure | null;
}

/**
 * Where a decision goes, and the fallback it took to get there.
 *
 * Output shape: `{ channel: "pr", documentPath: null, fallbackFrom: "spec", fallbackReason: "the slot records no spec document" }`
 */
export interface ResolvedDecisionChannel {
  channel: DecisionChannel;
  documentPath: string | null;
  fallbackFrom: DecisionChannel | null;
  fallbackReason: string | null;
}

/** What a slot's `state.md` records for its decisions. */
export interface DecisionSlotState {
  /** The `Spec document:` line's repo-relative path under `## Pre-flight answers`, or null for `none` or no line. */
  specDocumentPath: string | null;
  /** Every working tree the slot names, as absolute paths; a multi-repo slot names one per repo. */
  workingTreePaths: string[];
  /** The Linear identifier of the `Ticket:` line under `## Pre-flight answers`, or null for `none` or no line. */
  ticketRef: string | null;
}

/** What a Linear request came back with: the GraphQL `data`, or null with the reason it could not be had. */
export interface LinearResponse {
  data: unknown | null;
  errorMessage: string | null;
}

/** Sends one GraphQL document to Linear and waits for the answer; it never throws. */
export type LinearRunner = (query: string, variables: Record<string, unknown>) => LinearResponse;

/** A Linear issue, with the id the API addresses it by. */
export interface LinearIssue {
  issueId: string;
  identifier: string;
  url: string;
}

/** Why a Linear call did not complete: one line, never carrying the API key. */
export interface LinearFailure {
  failure: string;
}

/**
 * One comment on a Linear issue, narrowed to the fields answers are read from.
 *
 * Output shape: `{ commentId: "c1", body: "/muggle 2", createdAt: "2026-12-02T18:00:00.000Z", parentId: null,
 * authorName: "Stan", isBot: false }`
 */
export interface LinearComment {
  commentId: string;
  body: string;
  createdAt: string;
  parentId: string | null;
  /** The Linear user's name, or null when Linear names no user, as for a comment synced in from another tool. */
  authorName: string | null;
  isBot: boolean;
}

/** How reading one repo file at a commit went. */
export enum RepoFileReadStatus {
  Found = "found",
  /** The commit holds no text file at the path. */
  Missing = "missing",
  /** The provider could not be read, or cut the text short, so what the file holds is unknown. */
  Unreadable = "unreadable",
}

/**
 * A pull request's head: the branch a spec block is committed to, and the commit its file is read at, which stays
 * readable after the branch is deleted and for a fork's branch.
 *
 * Output shape: `{ branch: "users/me/fix-login", commitSha: "4f1c2e9d0b7a..." }`
 */
export interface PrHead {
  branch: string;
  commitSha: string;
}

/** One repo file read at a commit: its text when found. */
export interface RepoFileRead {
  status: RepoFileReadStatus;
  fileText: string | null;
}

/** What `muggle decision post` did: the channel, and the comment or document the decision lives in. */
export interface DecisionPostOutcome {
  decisionId: string;
  channel: DecisionChannel;
  /** The decision comment, or null when the decision is not asked on the pull request. */
  posted: PostedDecisionComment | null;
  /** The Linear comment carrying the decision, or null when it is not asked on the ticket. */
  postedOnTicket: PostedTicketComment | null;
  documentPath: string | null;
  fallbackFrom: DecisionChannel | null;
  /** Why the decision is not on its preferred channel, or null when no fallback applied. */
  fallbackReason: string | null;
  /** Whether the decision was already recorded or posted, and is returned as it stands. */
  isExisting: boolean;
  /** What the post could not do that the caller must, such as removing a replaced spec block by hand. */
  warnings: string[];
  /** The lines printed under `DECISION-CHAT` for the agent to ask the owner; empty for every other channel. */
  chatQuestionLines: string[];
}

/** A decision comment on the PR: its id and link. */
export interface PostedDecisionComment {
  commentId: number;
  url: string;
}

/** A decision comment on a Linear issue: the issue's identifier, the comment's id and its link. */
export interface PostedTicketComment {
  issueIdentifier: string;
  commentId: string;
  url: string;
}

/** An answer read from a Linear issue: a 1-based option, or the free text of an `other` reply. */
export interface TicketAnswer {
  /** The 1-based option chosen, or null for a free-text `other` answer. */
  choice: number | null;
  /** The chosen option's text, or the free text of an `other` answer. */
  choiceText: string | null;
  /** The Linear name of the comment's author. */
  answeredBy: string;
  answerCommentId: string;
}

/**
 * One decision on a Linear issue, this PR's or another's, as a reply outside a decision's thread is weighed against
 * it: which decisions were open when the reply was written, and which of them share the id it names.
 *
 * Output shape: `{ decisionId: "fix-ci", ticketCommentId: "c7", settledAtEpochSeconds: 1764700000 }`
 */
export interface TicketIssueDecision {
  decisionId: string;
  /** The Linear comment carrying the decision, whose `createdAt` says when it opened. */
  ticketCommentId: string;
  /** When it was answered or defaulted, or null while it is open. */
  settledAtEpochSeconds: number | null;
}

/** What a ticket decision's comments say: its answer, and whether a top-level reply could be for it or another. */
export interface TicketResolution {
  /** The first eligible answer, or null when none has come. */
  answer: TicketAnswer | null;
  /**
   * A reply outside the decision's thread could be for it or another open decision on the issue, so it answers none:
   * a bare top-level one while several were open, or one naming an id two open decisions share.
   */
  isAmbiguous: boolean;
  /** The decision comment is not among the listed comments, so only replies in its thread were read. */
  isDecisionCommentUnlisted: boolean;
}

/** Whether a reply on a Linear issue answers one decision there. */
export enum TicketReplyMatch {
  Answers = "answers",
  /** It could be for this decision or another open one, so it answers none. */
  Ambiguous = "ambiguous",
  Unrelated = "unrelated",
}

/** One decision as `muggle decision read` reports it. */
export interface DecisionReadout {
  decisionId: string;
  record: DecisionRecord;
}

/**
 * What `muggle decision read` found: every decision it reports, why it could not settle one this time (`warnings`,
 * which leave the others to be dispatched), and why the read as a whole failed (`failures`: an unknown id, or a PR
 * none of whose answers could be read).
 */
export interface DecisionReadOutcome {
  readouts: DecisionReadout[];
  warnings: string[];
  failures: string[];
}
