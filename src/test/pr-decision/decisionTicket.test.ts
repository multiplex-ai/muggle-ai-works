import { describe, expect, it } from "vitest";
import { POST_SIGNATURE_PREFIX, TICKET_ANSWER_HINT } from "../../pr-decision/constants.js";
import { renderTicketDecisionComment, resolveTicketDecisionRecord } from "../../pr-decision/decisionTicket.js";
import {
  DecisionChannel,
  DecisionState,
  type DecisionRecord,
  type LinearComment,
  type TicketIssueDecision,
} from "../../pr-decision/types.js";

const DECISION_ID = "e2e-repair";
const DECISION_COMMENT_ID = "comment-decision";
const POSTED_AT = "2026-12-02T18:00:00.000Z";
const DEADLINE_EPOCH_SECONDS = Date.parse("2026-12-03T18:00:00.000Z") / 1000;

const openRecord: DecisionRecord = {
  state: DecisionState.Open,
  question: "Two E2E cases still fail. Proceed how?",
  options: ["Repair again", "Ship with [E2E FAILING]"],
  defaultOption: 2,
  defaultAfterEpochSeconds: DEADLINE_EPOCH_SECONDS,
  commentId: 0,
  choice: null,
  choiceText: null,
  answeredBy: null,
  answeredAtEpochSeconds: null,
  blocks: "e2e-decision",
  channel: DecisionChannel.Ticket,
  documentPath: null,
  fallbackFrom: null,
  fallbackReason: null,
  ticketIssueId: "8d1f0c2e-3a4b-4c5d-9e6f-7a8b9c0d1e2f",
  ticketIdentifier: "ENG-123",
  ticketCommentId: DECISION_COMMENT_ID,
  ticketUrl: "https://linear.app/acme/issue/ENG-123/fix-login#comment-decision",
};

const decisionComment: LinearComment = {
  commentId: DECISION_COMMENT_ID,
  body: renderTicketDecisionComment(openRecord, DECISION_ID),
  createdAt: POSTED_AT,
  parentId: null,
  authorName: "Stan",
  isBot: false,
};

function linearComment(commentId: string, body: string, overrides: Partial<LinearComment> = {}): LinearComment {
  return {
    commentId: commentId,
    body: body,
    createdAt: "2026-12-02T19:00:00.000Z",
    parentId: DECISION_COMMENT_ID,
    authorName: "Stan",
    isBot: false,
    ...overrides,
  };
}

const thisDecision: TicketIssueDecision = { decisionId: DECISION_ID, ticketCommentId: DECISION_COMMENT_ID, settledAtEpochSeconds: null };
const otherDecisionComment: LinearComment = { ...decisionComment, commentId: "comment-other", createdAt: "2026-12-02T18:30:00.000Z" };
const otherDecision = (settledAt: string | null): TicketIssueDecision => ({
  decisionId: "fix-ci",
  ticketCommentId: otherDecisionComment.commentId,
  settledAtEpochSeconds: settledAt === null ? null : Date.parse(settledAt) / 1000,
});

const resolve = (
  comments: LinearComment[],
  issueDecisions: TicketIssueDecision[] = [thisDecision],
  record: DecisionRecord = openRecord,
) => resolveTicketDecisionRecord(record, DECISION_ID, [decisionComment, otherDecisionComment, ...comments], issueDecisions);

describe("renderTicketDecisionComment", () => {
  it("lays out the decision with numbered options, the thread hint, the visible id and the signature, and no checkboxes", () => {
    const lines = renderTicketDecisionComment({ ...openRecord, fallbackReason: "no one can answer in chat during this run" }, DECISION_ID).split("\n");
    expect(lines.slice(0, 11)).toEqual([
      "### Muggle AI needs a decision",
      "**Two E2E cases still fail. Proceed how?**",
      "",
      "1. Repair again",
      "2. Ship with [E2E FAILING]",
      "",
      "Blocks: e2e-decision",
      "Default: 2 — Ship with [E2E FAILING] (taken automatically after 2026-12-03T18:00:00.000Z)",
      "_Asked here because no one can answer in chat during this run._",
      TICKET_ANSWER_HINT,
      "Decision `e2e-repair`",
    ]);
    expect(lines.some((line) => line.startsWith(POST_SIGNATURE_PREFIX))).toBe(true);
    expect(lines.some((line) => line.includes("- [ ]"))).toBe(false);
    expect(TICKET_ANSWER_HINT).toBe("Reply in this thread with `/muggle <n>` (or `/muggle other: <text>`).");
  });
});

describe("resolveTicketDecisionRecord", () => {
  it("takes a bare reply in the decision's thread", () => {
    expect(resolve([linearComment("r1", "/muggle 2")])).toEqual({
      answer: { choice: 2, choiceText: "Ship with [E2E FAILING]", answeredBy: "Stan", answerCommentId: "r1" },
      isAmbiguous: false,
    });
  });

  it("takes a free-text answer", () => {
    expect(resolve([linearComment("r1", "/muggle other: try staging")]).answer).toMatchObject({ choice: null, choiceText: "try staging" });
  });

  it("takes the first eligible answer in createdAt order, whatever order Linear lists them in", () => {
    const later = linearComment("r2", "/muggle 1", { createdAt: "2026-12-02T20:00:00.000Z" });
    const earlier = linearComment("r1", "/muggle 2", { createdAt: "2026-12-02T19:00:00.000Z" });
    expect(resolve([later, earlier]).answer?.answerCommentId).toBe("r1");
  });

  it("takes a top-level bare reply only when this was the issue's one open ticket decision when it was written", () => {
    const topLevel = linearComment("r1", "/muggle 2", { parentId: null });
    expect(resolve([topLevel]).answer?.choice).toBe(2);
    expect(resolve([topLevel], [thisDecision, otherDecision(null)])).toEqual({ answer: null, isAmbiguous: true });
  });

  it("weighs the decisions open when the top-level reply was written, not when it is read", () => {
    const topLevel = linearComment("r1", "/muggle 2", { parentId: null, createdAt: "2026-12-02T19:00:00.000Z" });
    expect(resolve([topLevel], [thisDecision, otherDecision("2026-12-02T20:00:00.000Z")])).toEqual({ answer: null, isAmbiguous: true });
    expect(resolve([topLevel], [thisDecision, otherDecision("2026-12-02T18:45:00.000Z")]).answer?.choice).toBe(2);
    const beforeOther = linearComment("r1", "/muggle 2", { parentId: null, createdAt: "2026-12-02T18:15:00.000Z" });
    expect(resolve([beforeOther], [thisDecision, otherDecision(null)]).answer?.choice).toBe(2);
  });

  it("takes a reply naming the decision anywhere on the issue, and never one naming another", () => {
    expect(resolve([linearComment("r1", "/muggle e2e-repair 1", { parentId: "another-thread" })]).answer?.choice).toBe(1);
    expect(resolve([linearComment("r1", "/muggle fix-ci 1")]).answer).toBeNull();
    expect(resolve([linearComment("r1", "/muggle 1", { parentId: "another-thread" })]).answer).toBeNull();
  });

  it("ignores a bot's comment, a signed one, one older than the decision, the decision itself, and an option it does not have", () => {
    const ignored = [
      linearComment("r1", "/muggle 1", { isBot: true }),
      linearComment("r2", `/muggle 1\n\n${POST_SIGNATURE_PREFIX}\`/muggle-do\`_`),
      linearComment("r3", "/muggle 1", { createdAt: "2026-12-02T17:00:00.000Z" }),
      linearComment("r4", "/muggle 3"),
    ];
    expect(resolve(ignored)).toEqual({ answer: null, isAmbiguous: false });
    expect(resolveTicketDecisionRecord(openRecord, DECISION_ID, [{ ...decisionComment, body: "/muggle 1" }], [thisDecision]).answer).toBeNull();
  });

  it("never re-resolves a settled record", () => {
    const answered = { ...openRecord, state: DecisionState.Answered, choice: 2 };
    expect(resolve([linearComment("r1", "/muggle 1")], [thisDecision], answered)).toEqual({ answer: null, isAmbiguous: false });
  });
});
