import { describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { LINEAR_KEY_MISSING_REASON } from "../../pr-decision/constants.js";
import { runPrWatchVerdictCommand } from "../../pr-watch/verdictCommand.js";
import type { LinearRunner } from "../../pr-decision/types.js";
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

function slotWithDecisions(decisions: Record<string, object>): string {
  const slot = mkdtempSync(join(tmpdir(), "ticket-answers-slot-"));
  writeFileSync(join(slot, "last_seen.json"), JSON.stringify({ [PR_KEY]: { decisions: decisions } }));
  return slot;
}

const runTicketAnswers = (slot: string, resolveLinearRunner: () => LinearRunner | null) =>
  runPrWatchVerdictCommand(["ticket-answers", "--slot", slot, "--pr-key", PR_KEY], "", preferences, undefined, resolveLinearRunner);

function fakeLinearWith(comments: FakeLinearCommentNode[]): FakeLinear {
  const fake = createFakeLinear();
  fake.comments = comments;
  return fake;
}

describe("ticket-answers", () => {
  it("prints the answer a reply in the decision's thread gives, and writes nothing to last_seen.json", () => {
    const slot = slotWithDecisions({ d1: ticketRecord() });
    const lastSeenPath = join(slot, "last_seen.json");
    const lastSeenBefore = readFileSync(lastSeenPath, "utf-8");
    const modifiedBefore = statSync(lastSeenPath).mtimeMs;
    const fake = fakeLinearWith([decisionNode, linearNode("comment-r1", "/muggle 2", "2026-12-02T19:00:00.000Z", DECISION_COMMENT_ID)]);

    const outcome = runTicketAnswers(slot, () => fake.runner);

    expect(outcome).toEqual({ stdout: "ANSWERED id=d1 choice=2\n", stderr: "", exitCode: 0 });
    expect(readFileSync(lastSeenPath, "utf-8")).toBe(lastSeenBefore);
    expect(statSync(lastSeenPath).mtimeMs).toBe(modifiedBefore);
    expect(fake.requests.every((request) => !/mutation/.test(request.query))).toBe(true);
  });

  it("prints a free-text answer as choice=other", () => {
    const slot = slotWithDecisions({ d1: ticketRecord() });
    const fake = fakeLinearWith([
      decisionNode,
      linearNode("comment-r1", "/muggle other: ship it after lunch", "2026-12-02T19:00:00.000Z", DECISION_COMMENT_ID),
    ]);
    expect(runTicketAnswers(slot, () => fake.runner).stdout).toBe("ANSWERED id=d1 choice=other\n");
  });

  it("prints nothing while no one has answered", () => {
    const slot = slotWithDecisions({ d1: ticketRecord() });
    const fake = fakeLinearWith([decisionNode]);
    expect(runTicketAnswers(slot, () => fake.runner)).toEqual({ stdout: "", stderr: "", exitCode: 0 });
  });

  it("lists each issue's comments once, however many of its decisions are open", () => {
    const slot = slotWithDecisions({ d1: ticketRecord(), d2: ticketRecord({ ticketCommentId: "comment-d2" }) });
    const fake = fakeLinearWith([
      decisionNode,
      linearNode("comment-d2", "### Muggle AI needs a decision", "2026-12-02T18:10:00.000Z", null),
      linearNode("comment-r2", "/muggle 1", "2026-12-02T19:00:00.000Z", "comment-d2"),
    ]);
    expect(runTicketAnswers(slot, () => fake.runner).stdout).toBe("ANSWERED id=d2 choice=1\n");
    expect(fake.requests).toHaveLength(1);
  });

  it("leaves settled, pull-request and spec records to their own readers", () => {
    const slot = slotWithDecisions({
      d1: ticketRecord({ state: "answered", choice: 1, answeredAtEpochSeconds: Date.parse("2026-12-02T18:30:00.000Z") / 1000 }),
      "pr-q": { state: "open", commentId: 500 },
      "spec-q": { state: "open", commentId: 0, channel: "spec", documentPath: "docs/specs/retry.md" },
    });
    const fake = fakeLinearWith([decisionNode, linearNode("comment-r1", "/muggle 2", "2026-12-02T19:00:00.000Z", DECISION_COMMENT_ID)]);
    expect(runTicketAnswers(slot, () => fake.runner).stdout).toBe("");
    expect(fake.requests).toHaveLength(0);
  });

  it("prints why without the key when LINEAR_API_KEY is not set", () => {
    const slot = slotWithDecisions({ d1: ticketRecord() });
    expect(runTicketAnswers(slot, () => null)).toEqual({
      stdout: `ERROR ${LINEAR_KEY_MISSING_REASON}\n`,
      stderr: "",
      exitCode: 0,
    });
    expect(LINEAR_KEY_MISSING_REASON).toBe("LINEAR_API_KEY is not set where this agent runs");
  });

  it("prints Linear's refusal as an error and exits 0", () => {
    const slot = slotWithDecisions({ d1: ticketRecord() });
    const fake = fakeLinearWith([decisionNode]);
    fake.refusalMessage = "Linear answered 429";
    expect(runTicketAnswers(slot, () => fake.runner)).toEqual({
      stdout: "ERROR Linear could not list the comments: Linear answered 429\n",
      stderr: "",
      exitCode: 0,
    });
  });

  it("asks Linear nothing when the slot records no open ticket decision", () => {
    const slot = mkdtempSync(join(tmpdir(), "ticket-answers-slot-"));
    let isRunnerResolved = false;
    const outcome = runTicketAnswers(slot, () => {
      isRunnerResolved = true;
      return null;
    });
    expect(outcome).toEqual({ stdout: "", stderr: "", exitCode: 0 });
    expect(isRunnerResolved).toBe(false);
  });

  it("refuses an invocation with no slot", () => {
    const outcome = runPrWatchVerdictCommand(["ticket-answers", "--pr-key", PR_KEY], "", preferences, undefined, () => null);
    expect(outcome.exitCode).toBe(2);
    expect(outcome.stderr).toContain("usage:");
  });
});
