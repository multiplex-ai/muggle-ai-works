import type { GhRunner } from "../pr-walkthrough/types.js";

/** Where a decision posted on a PR stands, spelled as `last_seen.json` records it. */
export enum DecisionState {
  Open = "open",
  Answered = "answered",
  Defaulted = "defaulted",
}

/**
 * One decision as `last_seen.json` records it under its PR entry's `decisions`, keyed by decision id.
 *
 * Output shape: `{ state: "open", question: "Ship with E2E failing?", options: ["Repair", "Waive"], defaultOption: 1,
 * defaultAfterEpochSeconds: 1764700000, commentId: 6809364360, choice: null, choiceText: null, answeredBy: null,
 * answeredAtEpochSeconds: null, blocks: "e2e-decision" }`
 */
export interface DecisionRecord {
  state: DecisionState;
  question: string;
  options: string[];
  /** The 1-based option taken when nobody answers, or null when the decision has no safe default. */
  defaultOption: number | null;
  /** When the default is taken, or null when it never is automatically. */
  defaultAfterEpochSeconds: number | null;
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
}

/** What a decision comment renders: the decision, the slot it belongs to, and its default. */
export interface DecisionCommentSpec {
  decisionId: string;
  slotSlug: string;
  question: string;
  options: string[];
  defaultOption: number | null;
  defaultAfterEpochSeconds: number | null;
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
}

/** `muggle decision read`'s request, flags already parsed. */
export interface DecisionReadRequest {
  slotPath: string;
  repo: string;
  prNumber: number;
  decisionId: string | null;
}

/** The provider and clock a decision command runs against; tests substitute both. */
export interface DecisionDeps {
  runGh: GhRunner;
  nowEpochSeconds: () => number;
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

/** What `muggle decision read` found: every decision it reports, and why it could not settle any it left open. */
export interface DecisionReadOutcome {
  readouts: DecisionReadout[];
  failures: string[];
}
