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
  Im = "im",
  PullRequest = "pr",
  SpecDocument = "spec",
}

/**
 * One decision as `last_seen.json` records it under its PR entry's `decisions`, keyed by decision id.
 *
 * Output shape: `{ state: "open", question: "Ship with E2E failing?", options: ["Repair", "Waive"], defaultOption: 1,
 * defaultAfterEpochSeconds: 1764700000, commentId: 6809364360, choice: null, choiceText: null, answeredBy: null,
 * answeredAtEpochSeconds: null, blocks: "e2e-decision", channel: "pr", documentPath: null, fallbackFrom: null,
 * fallbackReason: null }`
 */
export interface DecisionRecord {
  state: DecisionState;
  question: string;
  options: string[];
  /** The 1-based option taken when nobody answers, or null when the decision has no safe default. */
  defaultOption: number | null;
  /** When the default is taken, or null when it never is automatically. */
  defaultAfterEpochSeconds: number | null;
  /** The decision comment's id, or `NO_DECISION_COMMENT_ID` for a decision asked in the spec document or in Slack. */
  commentId: number;
  /** The 1-based option chosen, or null while open or for a free-text `other` answer. */
  choice: number | null;
  /** The chosen option's text, or the free text of an `other` answer. */
  choiceText: string | null;
  /**
   * The login whose reply answered, or the Slack user name of an answer given in Slack; null for a ticked box (GitHub
   * does not say who ticked it) or a default.
   */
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
  /** The id prompt-service gave a decision asked in Slack; absent for every other channel. */
  slackDecisionId?: string;
  /** The Muggle Test project whose Slack channel carries the decision; absent for every other channel. */
  projectId?: string;
  /** The link to the decision's Slack message, empty when Slack minted none; absent for every other channel. */
  permalink?: string;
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
  /** Posts a decision to the project's Slack channel through prompt-service. */
  postSlackDecision: (slackRequest: SlackDecisionPostRequest) => Promise<SlackDecisionPostResult>;
  /** Reads a decision posted to the project's Slack channel, with its answer, through prompt-service. */
  readSlackDecision: (projectId: string, slackDecisionId: string) => Promise<SlackDecisionReadResult>;
  /** Tells prompt-service the answer a Slack decision took outside Slack, so its message shows it. */
  settleSlackDecision: (
    projectId: string,
    slackDecisionId: string,
    settlement: SlackDecisionSettlement,
  ) => Promise<SlackDecisionSettleResult>;
}

/** What `resolveDecisionChannel` weighs: the owner's two preferences, the slot's spec document, and who can answer. */
export interface DecisionChannelInput {
  preferredChannel: PreferenceValue;
  preferredDocument: PreferenceValue;
  /** The repo-relative spec document the slot records, or null when it records none. */
  specDocumentPath: string | null;
  isSpecDocumentAtHead: boolean;
  isChatReachable: boolean;
  /** The one Muggle Test project the slot resolves for the change, or null when it resolves none or several. */
  projectId: string | null;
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
  /** The one Muggle Test project the `Muggle Test projects:` lines resolve, or null for none, only `open:`, or several. */
  projectId: string | null;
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
  documentPath: string | null;
  fallbackFrom: DecisionChannel | null;
  /** Whether the decision was already recorded or posted, and is returned as it stands. */
  isExisting: boolean;
  /** What the post could not do that the caller must, such as removing a replaced spec block by hand. */
  warnings: string[];
  /** The lines printed under `DECISION-CHAT` for the agent to ask the owner; empty for every other channel. */
  chatQuestionLines: string[];
  /** The link to the decision's Slack message, or null when the decision is not asked in Slack. */
  slackPermalink: string | null;
}

/** A decision comment on the PR: its id and link. */
export interface PostedDecisionComment {
  commentId: number;
  url: string;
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

/** The error codes prompt-service answers a Slack decision post with when the project cannot receive it. */
export enum SlackDecisionErrorCode {
  NotConnected = "SLACK_NOT_CONNECTED",
  ChannelNotSet = "SLACK_CHANNEL_NOT_SET",
  /** A settle refused because Slack recorded an answer first. */
  AlreadyAnswered = "SLACK_DECISION_ALREADY_ANSWERED",
}

/**
 * A decision as `muggle decision post` asks prompt-service to post it to the project's Slack channel.
 *
 * Output shape: `{ projectId: "3f2a9c1e-...", decisionId: "e2e-repair", slot: "fix-login", question: "Ship?",
 * options: ["Repair", "Waive"], defaultIndex: 1, blocks: "e2e-decision", defaultAppliesAt: "2026-12-02T10:00:00.000Z" }`
 */
export interface SlackDecisionPostRequest {
  projectId: string;
  decisionId: string;
  /** The slot's directory name. */
  slot: string;
  question: string;
  options: string[];
  /** The 0-based index of the option taken when nobody answers. */
  defaultIndex: number;
  blocks: string;
  /** When the default is taken, as the PR comment's default line says it: an ISO time, or that it waits. */
  defaultAppliesAt: string;
}

/** A Slack post that landed: the decision prompt-service holds, and the link to its message. */
export interface SlackDecisionPosted {
  posted: true;
  slackDecisionId: string;
  permalink: string;
}

/** A Slack post that did not land, and why, worded to follow "Asked here because". */
export interface SlackDecisionNotPosted {
  posted: false;
  reason: string;
}

/**
 * How posting a decision to Slack went.
 *
 * Output shape: `{ posted: true, slackDecisionId: "sd-41", permalink: "https://acme.slack.com/archives/C01/p1767..." }`
 * or `{ posted: false, reason: "the project has no Slack connection" }`
 */
export type SlackDecisionPostResult = SlackDecisionPosted | SlackDecisionNotPosted;

/** Where a decision posted to Slack stands, spelled as prompt-service reports it. */
export enum SlackDecisionState {
  Open = "open",
  Answered = "answered",
}

/** The one answer a Slack decision took: an option's index, or the free text of the "Other" modal. */
export interface SlackDecisionAnswer {
  /** The 0-based option chosen, or null for a free-text answer. */
  choiceIndex: number | null;
  /** The free text typed, or null when an option was chosen. */
  otherText: string | null;
  /** Empty for an answer the decision took outside Slack. */
  slackUserId: string;
  /** Empty for an answer the decision took outside Slack. */
  slackUserName: string;
  /** Epoch milliseconds. */
  answeredAt: number;
  /** How the decision was settled outside Slack; absent for an answer given in Slack. */
  settledBy?: SlackDecisionSettledBy;
}

/** A decision posted to Slack as prompt-service holds it, with its answer once there is one. */
export interface SlackDecision {
  slackDecisionId: string;
  projectId: string;
  decisionId: string;
  slot: string;
  question: string;
  options: string[];
  defaultIndex: number;
  blocks: string;
  defaultAppliesAt: string;
  slackChannelId: string;
  slackMessageTs: string;
  permalink: string;
  state: SlackDecisionState;
  answer: SlackDecisionAnswer | null;
  /** Epoch milliseconds. */
  createdAt: number;
}

/** How reading one Slack decision from prompt-service went. */
export enum SlackDecisionReadStatus {
  Found = "found",
  /** prompt-service holds no such decision for the project. */
  NotFound = "not-found",
  /** prompt-service could not be asked, or refused, so the decision's state is unknown. */
  Unreadable = "unreadable",
}

/**
 * One Slack decision read from prompt-service: the decision when found, why not when unreadable.
 *
 * Output shape: `{ status: "found", decision: { slackDecisionId: "sd-41", state: "answered", answer: { choiceIndex: 0, ... }, ... }, reason: null }`
 */
export interface SlackDecisionReadResult {
  status: SlackDecisionReadStatus;
  decision: SlackDecision | null;
  reason: string | null;
}

/** How a decision asked in Slack was settled outside Slack, spelled as prompt-service takes it. */
export enum SlackDecisionSettledBy {
  PullRequestReply = "pull-request-reply",
  Default = "default",
}

/**
 * The answer a decision asked in Slack took outside Slack, as prompt-service is told it.
 *
 * Output shape: `{ choiceIndex: 1, otherText: null, settledBy: "pull-request-reply" }`
 */
export interface SlackDecisionSettlement {
  /** The 0-based option chosen, or null for a free-text answer. */
  choiceIndex: number | null;
  /** The free text, or null when an option was chosen. */
  otherText: string | null;
  settledBy: SlackDecisionSettledBy;
}

/** How telling prompt-service a Slack decision's answer from outside Slack went. */
export enum SlackDecisionSettleStatus {
  /** prompt-service recorded the answer and marked the message. */
  Settled = "settled",
  /** Slack recorded an answer first; it is the decision's answer. */
  AlreadyAnswered = "already-answered",
  /** prompt-service could not be told, so the message may still show its buttons. */
  Failed = "failed",
}

/**
 * One settle sent to prompt-service: the Slack answer that came first when it was already answered, why not when it
 * failed.
 *
 * Output shape: `{ status: "already-answered", answer: { choiceIndex: 0, otherText: null, slackUserId: "U01",
 * slackUserName: "ada", answeredAt: 1767000060000 }, reason: null }`
 */
export interface SlackDecisionSettleResult {
  status: SlackDecisionSettleStatus;
  answer: SlackDecisionAnswer | null;
  reason: string | null;
}

/**
 * A decision asked in Slack after one read: its record, and how it was settled when not by the Slack answer — null
 * while it is open or when Slack's answer settled it.
 */
export interface ImDecisionResolution {
  record: DecisionRecord;
  settledOutsideSlackBy: SlackDecisionSettledBy | null;
}
