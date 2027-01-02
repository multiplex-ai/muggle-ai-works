import { describe, expect, it } from "vitest";
import { LINEAR_KEY_MISSING_REASON } from "../../pr-decision/constants.js";
import { LAST_SEEN_UNREADABLE_REASON } from "../../pr-watch/constants.js";
import { renderTicketDecisionComment } from "../../pr-decision/decisionTicket.js";
import { runPrWatchVerdictCommand } from "../../pr-watch/verdictCommand.js";
import type { DecisionRecord, LinearRunner } from "../../pr-decision/types.js";
import type { WatchPreferences } from "../../pr-watch/types.js";
import { FAKE_LINEAR_ISSUE_ID, createFakeLinear, type FakeLinear, type FakeLinearCommentNode } from "../pr-decision/fakeLinear.js";

const PR_KEY = "o/r#7";
const DECISION_COMMENT_ID = "comment-d1";
const preferences = (): WatchPreferences => ({ autoRebase: "always", maxCatchUpRebases: 20 });

const ticketRecord = (overrides: object = {}): object => ({
  state: "open",
  question: "Two E2E cases still fail. Proceed how?",
  options: ["Repair again", "Ship with [E2E FAILING]"],
  defaultOption: 2,
  defaultAfterEpochSeconds: Date.parse("2026-12-03T18:00:00.000Z") / 1000,
  commentId: 0,
  blocks: "e2e-decision",
  channel: "ticket",
  ticketIssueId: FAKE_LINEAR_ISSUE_ID,
  ticketIdentifier: "ENG-123",
  ticketCommentId: DECISION_COMMENT_ID,
  ticketUrl: "https://linear.app/acme/issue/ENG-123/fix-login#comment-d1",
  threadCommentIds: [],
  ...overrides,
});

const linearNode = (id: string, body: string, createdAt: string, parentId: string | null): FakeLinearCommentNode => ({
  id: id,
  body: body,
  createdAt: createdAt,
  parent: parentId === null ? null : { id: parentId },
  user: { name: "Stan" },
  botActor: null,
});

const decisionNode = linearNode(DECISION_COMMENT_ID, "### Muggle AI needs a decision", "2026-12-02T18:00:00.000Z", null);

const lastSeenWith = (decisions: Record<string, object>): string => JSON.stringify({ [PR_KEY]: { decisions: decisions } });

const runTicketAnswers = (lastSeenJson: string, resolveLinearRunner: () => LinearRunner | null) =>
  runPrWatchVerdictCommand(["ticket-answers", "--pr-key", PR_KEY], lastSeenJson, preferences, undefined, resolveLinearRunner);

function fakeLinearWith(comments: FakeLinearCommentNode[]): FakeLinear {
  const fake = createFakeLinear();
  fake.comments = comments;
  return fake;
}

describe("ticket-answers", () => {
  it("prints the answer a reply in the decision's thread gives, and posts nothing to Linear", () => {
    const fake = fakeLinearWith([decisionNode, linearNode("comment-r1", "/muggle 2", "2026-12-02T19:00:00.000Z", DECISION_COMMENT_ID)]);

    const outcome = runTicketAnswers(lastSeenWith({ d1: ticketRecord() }), () => fake.runner);

    expect(outcome).toEqual({ stdout: "ANSWERED id=d1 choice=2\n", stderr: "", exitCode: 0 });
    expect(fake.requests.every((request) => !/mutation/.test(request.query))).toBe(true);
  });

  it("prints a free-text answer as choice=other", () => {
    const fake = fakeLinearWith([
      decisionNode,
      linearNode("comment-r1", "/muggle other: ship it after lunch", "2026-12-02T19:00:00.000Z", DECISION_COMMENT_ID),
    ]);
    expect(runTicketAnswers(lastSeenWith({ d1: ticketRecord() }), () => fake.runner).stdout).toBe("ANSWERED id=d1 choice=other\n");
  });

  it("prints nothing while no one has answered", () => {
    const fake = fakeLinearWith([decisionNode]);
    expect(runTicketAnswers(lastSeenWith({ d1: ticketRecord() }), () => fake.runner)).toEqual({ stdout: "", stderr: "", exitCode: 0 });
  });

  it("lists each issue's comments once, however many of its decisions are open", () => {
    const lastSeenJson = lastSeenWith({ d1: ticketRecord(), d2: ticketRecord({ ticketCommentId: "comment-d2" }) });
    const fake = fakeLinearWith([
      decisionNode,
      linearNode("comment-d2", "### Muggle AI needs a decision", "2026-12-02T18:10:00.000Z", null),
      linearNode("comment-r2", "/muggle 1", "2026-12-02T19:00:00.000Z", "comment-d2"),
    ]);
    expect(runTicketAnswers(lastSeenJson, () => fake.runner).stdout).toBe("ANSWERED id=d2 choice=1\n");
    expect(fake.requests).toHaveLength(1);
  });

  it("answers nothing from a top-level reply or a shared id while another PR's decision is open on the same issue", () => {
    const otherPrDecision = linearNode(
      "comment-other-pr",
      renderTicketDecisionComment(ticketRecord({ fallbackReason: null }) as DecisionRecord, "d1", "o/api#3"),
      "2026-12-02T18:30:00.000Z",
      null,
    );
    const bare = fakeLinearWith([decisionNode, otherPrDecision, linearNode("comment-r1", "/muggle 2", "2026-12-02T19:00:00.000Z", null)]);
    expect(runTicketAnswers(lastSeenWith({ d1: ticketRecord() }), () => bare.runner).stdout).toBe("");
    const named = fakeLinearWith([decisionNode, otherPrDecision, linearNode("comment-r1", "/muggle d1 2", "2026-12-02T19:00:00.000Z", null)]);
    expect(runTicketAnswers(lastSeenWith({ d1: ticketRecord() }), () => named.runner).stdout).toBe("");
    const inOtherThread = fakeLinearWith([
      decisionNode,
      otherPrDecision,
      linearNode("comment-r1", "/muggle d1 2", "2026-12-02T19:00:00.000Z", "comment-other-pr"),
    ]);
    expect(runTicketAnswers(lastSeenWith({ d1: ticketRecord() }), () => inOtherThread.runner).stdout).toBe("");
  });

  it("takes only a reply in the decision's thread when its comment is past the listed page", () => {
    const stale = linearNode("comment-r0", "/muggle 1", "2026-11-20T10:00:00.000Z", null);
    const fake = fakeLinearWith([stale]);
    expect(runTicketAnswers(lastSeenWith({ d1: ticketRecord() }), () => fake.runner).stdout).toBe("");
    fake.comments.push(linearNode("comment-r1", "/muggle 2", "2026-12-02T19:00:00.000Z", DECISION_COMMENT_ID));
    expect(runTicketAnswers(lastSeenWith({ d1: ticketRecord() }), () => fake.runner).stdout).toBe("ANSWERED id=d1 choice=2\n");
  });

  it("never takes a comment Linear names no user for", () => {
    const fake = fakeLinearWith([
      decisionNode,
      { ...linearNode("comment-r1", "/muggle other: refund everyone", "2026-12-02T19:00:00.000Z", DECISION_COMMENT_ID), user: null },
    ]);
    expect(runTicketAnswers(lastSeenWith({ d1: ticketRecord() }), () => fake.runner).stdout).toBe("");
  });

  it("leaves settled, pull-request and spec records to their own readers", () => {
    const lastSeenJson = lastSeenWith({
      d1: ticketRecord({ state: "answered", choice: 1, answeredAtEpochSeconds: Date.parse("2026-12-02T18:30:00.000Z") / 1000 }),
      "pr-q": { state: "open", commentId: 500 },
      "spec-q": { state: "open", commentId: 0, channel: "spec", documentPath: "docs/specs/retry.md" },
    });
    const fake = fakeLinearWith([decisionNode, linearNode("comment-r1", "/muggle 2", "2026-12-02T19:00:00.000Z", DECISION_COMMENT_ID)]);
    expect(runTicketAnswers(lastSeenJson, () => fake.runner).stdout).toBe("");
    expect(fake.requests).toHaveLength(0);
  });

  it("prints why without the key when LINEAR_API_KEY is not set", () => {
    expect(runTicketAnswers(lastSeenWith({ d1: ticketRecord() }), () => null)).toEqual({
      stdout: `ERROR ${LINEAR_KEY_MISSING_REASON}\n`,
      stderr: "",
      exitCode: 0,
    });
    expect(LINEAR_KEY_MISSING_REASON).toBe("LINEAR_API_KEY is not set where this agent runs");
  });

  it("prints Linear's refusal as an error and exits 0", () => {
    const fake = fakeLinearWith([decisionNode]);
    fake.refusalMessage = "Linear answered 429";
    expect(runTicketAnswers(lastSeenWith({ d1: ticketRecord() }), () => fake.runner)).toEqual({
      stdout: "ERROR Linear could not list the comments: Linear answered 429\n",
      stderr: "",
      exitCode: 0,
    });
  });

  it("prints both the failure and the answer when one of two issues cannot be listed", () => {
    const brokenIssueId = "0a1b2c3d-0000-4000-8000-000000000002";
    const lastSeenJson = lastSeenWith({
      d1: ticketRecord(),
      d2: ticketRecord({ ticketIssueId: brokenIssueId, ticketCommentId: "comment-d2" }),
    });
    const fake = fakeLinearWith([decisionNode, linearNode("comment-r1", "/muggle 1", "2026-12-02T19:00:00.000Z", DECISION_COMMENT_ID)]);
    const runLinear: LinearRunner = (query, variables) =>
      variables.id === brokenIssueId ? { data: null, errorMessage: "Linear answered 503" } : fake.runner(query, variables);
    expect(runTicketAnswers(lastSeenJson, () => runLinear)).toEqual({
      stdout: "ANSWERED id=d1 choice=1\nERROR Linear could not list the comments: Linear answered 503\n",
      stderr: "",
      exitCode: 0,
    });
  });

  it.each([
    ["empty", ""],
    ["not JSON", "{\"o/r#7\": {"],
  ])("prints that last_seen.json could not be read when stdin is %s", (_label, lastSeenJson) => {
    let isRunnerResolved = false;
    const outcome = runTicketAnswers(lastSeenJson, () => {
      isRunnerResolved = true;
      return null;
    });
    expect(outcome).toEqual({ stdout: `ERROR ${LAST_SEEN_UNREADABLE_REASON}\n`, stderr: "", exitCode: 0 });
    expect(isRunnerResolved).toBe(false);
  });

  it("asks Linear nothing when last_seen.json records no open ticket decision", () => {
    let isRunnerResolved = false;
    const outcome = runTicketAnswers(JSON.stringify({}), () => {
      isRunnerResolved = true;
      return null;
    });
    expect(outcome).toEqual({ stdout: "", stderr: "", exitCode: 0 });
    expect(isRunnerResolved).toBe(false);
  });
});
