import { describe, expect, it } from "vitest";
import { isEligibleAnswerComment, parseReplyAnswer, resolveDecisionRecord } from "../../pr-decision/decisionAnswer.js";
import { renderDecisionComment } from "../../pr-decision/decisionComment.js";
import { signLoopBody } from "../../pr-decision/postSignature.js";
import { DecisionChannel, DecisionState, type DecisionRecord, type GithubIssueComment } from "../../pr-decision/types.js";

const DECISION_COMMENT_ID = 500;
const POSTED_AT = "2026-12-01T10:00:00Z";
const NOW_EPOCH_SECONDS = Date.parse("2026-12-01T12:00:00Z") / 1000;
const eligibility = { prAuthorLogin: "pr-author" };

const openRecord: DecisionRecord = {
  state: DecisionState.Open,
  question: "Proceed?",
  options: ["Repair", "Waive", "Stop"],
  defaultOption: 2,
  defaultAfterEpochSeconds: NOW_EPOCH_SECONDS + 3600,
  commentId: DECISION_COMMENT_ID,
  choice: null,
  choiceText: null,
  answeredBy: null,
  answeredAtEpochSeconds: null,
  blocks: "e2e-decision",
  channel: DecisionChannel.PullRequest,
  documentPath: null,
  fallbackFrom: null,
  fallbackReason: null,
};

function decisionComment(tickedOption: number | null, updatedAt: string = POSTED_AT): GithubIssueComment {
  const body = renderDecisionComment({
    decisionId: "e2e-repair",
    slotSlug: "fix-login",
    question: openRecord.question,
    options: openRecord.options,
    defaultOption: openRecord.defaultOption,
    defaultAfterEpochSeconds: openRecord.defaultAfterEpochSeconds,
    blocks: openRecord.blocks,
    fallbackReason: null,
  });
  return {
    id: DECISION_COMMENT_ID,
    body: tickedOption === null ? body : body.replace(`- [ ] ${tickedOption}.`, `- [x] ${tickedOption}.`),
    created_at: POSTED_AT,
    updated_at: updatedAt,
    author_association: "OWNER",
    user: { login: "pr-author", type: "User" },
  };
}

function reply(id: number, body: string, overrides: Partial<GithubIssueComment> = {}): GithubIssueComment {
  return {
    id: id,
    body: body,
    created_at: "2026-12-01T11:00:00Z",
    author_association: "COLLABORATOR",
    user: { login: "reviewer", type: "User" },
    ...overrides,
  };
}

describe("parseReplyAnswer", () => {
  it("reads a numbered and a free-text answer", () => {
    expect(parseReplyAnswer("/muggle 2")).toEqual({ choice: 2, otherText: "" });
    expect(parseReplyAnswer("  /muggle 3 please\n")).toEqual({ choice: 3, otherText: "" });
    expect(parseReplyAnswer("/muggle other: run it on staging")).toEqual({ choice: null, otherText: "run it on staging" });
  });

  it("reads nothing from a reply that only mentions the command", () => {
    expect(parseReplyAnswer("I'd say /muggle 2")).toBeNull();
    expect(parseReplyAnswer("/muggle")).toBeNull();
    expect(parseReplyAnswer("/muggle other:")).toBeNull();
  });
});

describe("isEligibleAnswerComment", () => {
  it("counts a repo writer and the PR's author", () => {
    expect(isEligibleAnswerComment(reply(1, "/muggle 1", { author_association: "MEMBER" }), eligibility)).toBe(true);
    expect(
      isEligibleAnswerComment(reply(1, "/muggle 1", { author_association: "CONTRIBUTOR", user: { login: "pr-author" } }), eligibility),
    ).toBe(true);
  });

  it("never counts an outsider, a bot, or a muggle post", () => {
    expect(isEligibleAnswerComment(reply(1, "/muggle 1", { author_association: "NONE" }), eligibility)).toBe(false);
    expect(isEligibleAnswerComment(reply(1, "/muggle 1", { user: { login: "ci", type: "Bot" } }), eligibility)).toBe(false);
    expect(isEligibleAnswerComment(reply(1, "/muggle 1", { user: { login: "renovate[bot]" } }), eligibility)).toBe(false);
    expect(isEligibleAnswerComment(reply(1, signLoopBody("/muggle 1")), eligibility)).toBe(false);
  });
});

describe("resolveDecisionRecord", () => {
  const resolve = (comments: GithubIssueComment[], nowEpochSeconds: number = NOW_EPOCH_SECONDS): DecisionRecord =>
    resolveDecisionRecord(openRecord, comments, eligibility, nowEpochSeconds);

  it("stays open with no answer before the default's deadline", () => {
    expect(resolve([decisionComment(null)])).toBe(openRecord);
  });

  it("answers from a ticked box, with no login since GitHub does not say who ticked it", () => {
    const resolved = resolve([decisionComment(3, "2026-12-01T11:30:00Z")]);
    expect(resolved).toMatchObject({ state: DecisionState.Answered, choice: 3, choiceText: "Stop", answeredBy: null });
    expect(resolved.answeredAtEpochSeconds).toBe(Date.parse("2026-12-01T11:30:00Z") / 1000);
  });

  it("answers from a /muggle <n> reply", () => {
    expect(resolve([decisionComment(null), reply(501, "/muggle 1")])).toMatchObject({
      state: DecisionState.Answered,
      choice: 1,
      choiceText: "Repair",
      answeredBy: "reviewer",
    });
  });

  it("answers from a /muggle other: reply with its free text", () => {
    expect(resolve([decisionComment(null), reply(501, "/muggle other: rerun on staging first")])).toMatchObject({
      state: DecisionState.Answered,
      choice: null,
      choiceText: "rerun on staging first",
    });
  });

  it("ignores ineligible, bot, signed, out-of-range and earlier replies", () => {
    const comments = [
      reply(400, "/muggle 1"),
      decisionComment(null),
      reply(501, "/muggle 1", { author_association: "NONE", user: { login: "drive-by" } }),
      reply(502, "/muggle 1", { user: { login: "helper[bot]", type: "Bot" } }),
      reply(503, signLoopBody("/muggle 1")),
      reply(504, "/muggle 9"),
    ];
    expect(resolve(comments)).toBe(openRecord);
  });

  it("takes the newest answer: a later reply over an earlier tick", () => {
    const comments = [decisionComment(1, "2026-12-01T10:30:00Z"), reply(501, "/muggle 3", { created_at: "2026-12-01T11:00:00Z" })];
    expect(resolve(comments).choice).toBe(3);
  });

  it("takes the newest answer: a later tick over an earlier reply", () => {
    const comments = [decisionComment(2, "2026-12-01T11:45:00Z"), reply(501, "/muggle 3", { created_at: "2026-12-01T11:00:00Z" })];
    expect(resolve(comments).choice).toBe(2);
  });

  it("takes the newest of several replies", () => {
    const comments = [
      decisionComment(null),
      reply(501, "/muggle 1", { created_at: "2026-12-01T11:00:00Z" }),
      reply(502, "/muggle other: neither", { created_at: "2026-12-01T11:10:00Z" }),
    ];
    expect(resolve(comments)).toMatchObject({ choice: null, choiceText: "neither" });
  });

  it("takes the default once its deadline has passed", () => {
    const afterDeadline = openRecord.defaultAfterEpochSeconds! + 1;
    expect(resolve([decisionComment(null)], afterDeadline)).toMatchObject({
      state: DecisionState.Defaulted,
      choice: 2,
      choiceText: "Waive",
      answeredBy: null,
      answeredAtEpochSeconds: afterDeadline,
    });
  });

  it("prefers an answer over a passed deadline, and never defaults a decision that waits", () => {
    const afterDeadline = openRecord.defaultAfterEpochSeconds! + 1;
    expect(resolve([decisionComment(null), reply(501, "/muggle 3")], afterDeadline).state).toBe(DecisionState.Answered);
    const waiting = { ...openRecord, defaultAfterEpochSeconds: null };
    expect(resolveDecisionRecord(waiting, [decisionComment(null)], eligibility, afterDeadline + 1e6)).toBe(waiting);
  });

  it("leaves a settled decision as it is", () => {
    const answered = { ...openRecord, state: DecisionState.Answered, choice: 1, choiceText: "Repair" };
    expect(resolveDecisionRecord(answered, [reply(501, "/muggle 3")], eligibility, NOW_EPOCH_SECONDS)).toBe(answered);
  });
});
