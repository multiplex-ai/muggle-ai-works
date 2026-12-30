import { describe, expect, it } from "vitest";
import {
  adoptSlackAnswer,
  isEligibleAnswerComment,
  parseReplyAnswer,
  resolveDecisionRecord,
  resolveDocumentDecisionRecord,
  resolveImDecisionRecord,
} from "../../pr-decision/decisionAnswer.js";
import { renderDecisionComment } from "../../pr-decision/decisionComment.js";
import { signLoopBody } from "../../pr-decision/postSignature.js";
import {
  DecisionChannel,
  DecisionState,
  SlackDecisionSettledBy,
  type DecisionRecord,
  type GithubIssueComment,
  type SlackDecisionAnswer,
} from "../../pr-decision/types.js";
import { REPLAY_DECISION_COMMENT, REPLAY_QUOTE_REPLY, REPLAY_QUOTE_REPLY_TEXT } from "./quoteReplyFixtures.js";

const DECISION_COMMENT_ID = 500;
const POSTED_AT = "2026-12-01T10:00:00Z";
const NOW_EPOCH_SECONDS = Date.parse("2026-12-01T12:00:00Z") / 1000;
const DECISION_ID = "e2e-repair";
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
    expect(parseReplyAnswer("/muggle 2")).toEqual({ decisionId: null, choice: 2, otherText: "" });
    expect(parseReplyAnswer("  /muggle 3 please\n")).toEqual({ decisionId: null, choice: 3, otherText: "" });
    expect(parseReplyAnswer("/muggle other: run it on staging")).toEqual({
      decisionId: null,
      choice: null,
      otherText: "run it on staging",
    });
  });

  it("reads an id-qualified numbered and free-text answer ahead of the bare forms", () => {
    expect(parseReplyAnswer("/muggle fix-ci-ab12 2")).toEqual({ decisionId: "fix-ci-ab12", choice: 2, otherText: "" });
    expect(parseReplyAnswer("/muggle owner-secret-x other: later\nor never")).toEqual({
      decisionId: "owner-secret-x",
      choice: null,
      otherText: "later\nor never",
    });
  });

  it("reads nothing from an id with no option or an option glued to text", () => {
    expect(parseReplyAnswer("/muggle fix-ci-ab12")).toBeNull();
    expect(parseReplyAnswer("/muggle fix-ci-ab12 2x")).toBeNull();
    expect(parseReplyAnswer("/muggle fix-ci-ab12 other:")).toBeNull();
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
    resolveDecisionRecord(openRecord, DECISION_ID, comments, eligibility, nowEpochSeconds);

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
    expect(resolveDecisionRecord(waiting, DECISION_ID, [decisionComment(null)], eligibility, afterDeadline + 1e6)).toBe(waiting);
  });

  it("leaves a settled decision as it is", () => {
    const answered = { ...openRecord, state: DecisionState.Answered, choice: 1, choiceText: "Repair" };
    expect(resolveDecisionRecord(answered, DECISION_ID, [reply(501, "/muggle 3")], eligibility, NOW_EPOCH_SECONDS)).toBe(answered);
  });
});

describe("id-qualified replies", () => {
  const newerRecord: DecisionRecord = { ...openRecord, commentId: 510 };
  const specRecord: DecisionRecord = { ...openRecord, commentId: 0, channel: DecisionChannel.SpecDocument, documentPath: "docs/specs/fix.md" };
  const resolveSpec = (comments: GithubIssueComment[], tickedChoice: number | null = null): DecisionRecord =>
    resolveDocumentDecisionRecord(specRecord, DECISION_ID, tickedChoice, comments, eligibility, NOW_EPOCH_SECONDS);

  it("/muggle fix-ci-ab12 2 answers fix-ci-ab12 even when a newer decision is open", () => {
    const comments = [decisionComment(null), reply(520, "/muggle fix-ci-ab12 2")];
    expect(resolveDecisionRecord(openRecord, "fix-ci-ab12", comments, eligibility, NOW_EPOCH_SECONDS)).toMatchObject({
      state: DecisionState.Answered,
      choice: 2,
      choiceText: "Waive",
      answeredBy: "reviewer",
    });
    expect(resolveDecisionRecord(newerRecord, "later-decision", comments, eligibility, NOW_EPOCH_SECONDS)).toBe(newerRecord);
  });

  it("/muggle owner-secret-x other: later answers with text", () => {
    const comments = [reply(520, "/muggle owner-secret-x other: later")];
    expect(resolveDecisionRecord(openRecord, "owner-secret-x", comments, eligibility, NOW_EPOCH_SECONDS)).toMatchObject({
      state: DecisionState.Answered,
      choice: null,
      choiceText: "later",
    });
  });

  it("/muggle 2 never answers a spec-channel decision", () => {
    expect(resolveSpec([reply(520, "/muggle 2"), reply(521, "/muggle other: later")])).toBe(specRecord);
  });

  it("/muggle <id> <n> answers a spec-channel decision, and a visible tick wins over an older reply", () => {
    expect(resolveSpec([reply(520, "/muggle e2e-repair 3")])).toMatchObject({
      state: DecisionState.Answered,
      choice: 3,
      choiceText: "Stop",
      answeredBy: "reviewer",
    });
    expect(resolveSpec([reply(520, "/muggle e2e-repair other: later")])).toMatchObject({ choice: null, choiceText: "later" });
    expect(resolveSpec([reply(520, "/muggle e2e-repair 3")], 1)).toMatchObject({ choice: 1, answeredBy: null });
  });

  it("an id-qualified reply from a non-collaborator is ignored", () => {
    const outsider = { author_association: "NONE", user: { login: "drive-by", type: "User" } };
    const comments = [decisionComment(null), reply(520, "/muggle e2e-repair 2", outsider)];
    expect(resolveDecisionRecord(openRecord, DECISION_ID, comments, eligibility, NOW_EPOCH_SECONDS)).toBe(openRecord);
    expect(resolveSpec([reply(520, "/muggle e2e-repair 2", outsider)])).toBe(specRecord);
  });

  it("a reply naming another id or an unknown one answers nothing and never falls to the bare rule", () => {
    const comments = [decisionComment(null), reply(520, "/muggle nonexistent-id 1"), reply(521, "/muggle other-decision 2")];
    expect(resolveDecisionRecord(openRecord, DECISION_ID, comments, eligibility, NOW_EPOCH_SECONDS)).toBe(openRecord);
    expect(resolveSpec(comments.slice(1))).toBe(specRecord);
  });

  it("ignores an out-of-range option of a named decision", () => {
    expect(resolveSpec([reply(520, "/muggle e2e-repair 9")])).toBe(specRecord);
  });
});

// GitHub's quote-reply copies the decision comment's markdown, so the quote carries its marker, signature and boxes.
describe("decision quote-replies", () => {
  const REPLAY_DECISION_ID = "design-replay-command";
  const replayRecord: DecisionRecord = {
    ...openRecord,
    question: "How should the guide's run step replay a test?",
    options: [
      "Add a muggle replay command to works; the guide runs it, and the teaching-service image switches to it",
      "No works change; the guide carries the replay runner as files to copy",
    ],
    defaultOption: 1,
    defaultAfterEpochSeconds: Date.parse("2026-12-29T23:05:15Z") / 1000,
    commentId: REPLAY_DECISION_COMMENT.databaseId,
  };
  const quoteOnly = REPLAY_QUOTE_REPLY.body.replace(REPLAY_QUOTE_REPLY_TEXT, "");
  const asAuthor = { author_association: "MEMBER", user: { login: "pr-author", type: "User" } };
  const decisionCommentOf = (body: string): GithubIssueComment => ({
    id: REPLAY_DECISION_COMMENT.databaseId,
    body: body,
    created_at: REPLAY_DECISION_COMMENT.createdAt,
    updated_at: REPLAY_DECISION_COMMENT.lastEditedAt,
    ...asAuthor,
  });
  const quoteReplyOf = (id: number, body: string): GithubIssueComment => ({
    id: id,
    body: body,
    created_at: REPLAY_QUOTE_REPLY.createdAt,
    ...asAuthor,
  });
  const resolveAt = (comments: GithubIssueComment[]): DecisionRecord =>
    resolveDecisionRecord(replayRecord, REPLAY_DECISION_ID, comments, eligibility, Date.parse("2026-12-28T23:10:00Z") / 1000);

  it("reads a /muggle answer written under the quote", () => {
    expect(parseReplyAnswer(`${quoteOnly}/muggle 1`)).toEqual({ decisionId: null, choice: 1, otherText: "" });
    expect(parseReplyAnswer(`${quoteOnly}/muggle ${REPLAY_DECISION_ID} 1`)).toEqual({
      decisionId: REPLAY_DECISION_ID,
      choice: 1,
      otherText: "",
    });
  });

  it("never reads an answer from a quoted /muggle line", () => {
    expect(parseReplyAnswer(`> /muggle ${REPLAY_DECISION_ID} 1\n\nwhy option 1?`)).toBeNull();
  });

  it("counts a writer's quote-reply although the quote carries muggle's marker and signature", () => {
    expect(isEligibleAnswerComment(quoteReplyOf(REPLAY_QUOTE_REPLY.databaseId, REPLAY_QUOTE_REPLY.body), eligibility)).toBe(true);
  });

  it("answers from a /muggle reply under the quote", () => {
    const untickedDecision = decisionCommentOf(REPLAY_DECISION_COMMENT.body.replace("- [x] 2.", "- [ ] 2."));
    expect(resolveAt([untickedDecision, quoteReplyOf(8167281300, `${quoteOnly}/muggle 1`)])).toMatchObject({
      state: DecisionState.Answered,
      choice: 1,
      answeredBy: "pr-author",
    });
  });

  it("leaves the answer to the decision comment's tick when the reply under the quote is feedback", () => {
    const resolved = resolveAt([
      decisionCommentOf(REPLAY_DECISION_COMMENT.body),
      quoteReplyOf(REPLAY_QUOTE_REPLY.databaseId, REPLAY_QUOTE_REPLY.body),
    ]);
    expect(resolved).toMatchObject({ state: DecisionState.Answered, choice: 2, answeredBy: null });
  });

  it("answers from a reply naming the decision under the quote, and ignores one naming another", () => {
    const untickedDecision = decisionCommentOf(REPLAY_DECISION_COMMENT.body.replace("- [x] 2.", "- [ ] 2."));
    expect(resolveAt([untickedDecision, quoteReplyOf(8167281300, `${quoteOnly}/muggle ${REPLAY_DECISION_ID} 1`)])).toMatchObject({
      state: DecisionState.Answered,
      choice: 1,
    });
    expect(resolveAt([untickedDecision, quoteReplyOf(8167281300, `${quoteOnly}/muggle other-decision 1`)])).toBe(replayRecord);
  });

  // A spec-channel decision has no comment to quote; a quote-reply to its receipt or any other post is read the same way.
  describe("on a spec-channel decision", () => {
    const specRecord: DecisionRecord = { ...openRecord, commentId: 0, channel: DecisionChannel.SpecDocument, documentPath: "docs/specs/fix.md" };
    const resolveSpec = (comments: GithubIssueComment[]): DecisionRecord =>
      resolveDocumentDecisionRecord(specRecord, DECISION_ID, null, comments, eligibility, NOW_EPOCH_SECONDS);

    it("answers from a reply naming it under the quote", () => {
      expect(resolveSpec([quoteReplyOf(520, `${quoteOnly}/muggle ${DECISION_ID} 3`)])).toMatchObject({
        state: DecisionState.Answered,
        choice: 3,
        answeredBy: "pr-author",
      });
    });

    it("never answers from a bare reply under the quote, from feedback, or from a quoted /muggle line", () => {
      expect(
        resolveSpec([
          quoteReplyOf(520, `${quoteOnly}/muggle 3`),
          quoteReplyOf(521, REPLAY_QUOTE_REPLY.body),
          quoteReplyOf(522, `> /muggle ${DECISION_ID} 3\n\nwhy stop?`),
        ]),
      ).toBe(specRecord);
    });
  });
});

describe("resolveImDecisionRecord", () => {
  const imRecord: DecisionRecord = {
    ...openRecord,
    commentId: 0,
    channel: DecisionChannel.Im,
    slackDecisionId: "sd-41",
    projectId: "3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f",
  };
  const slackAnswerAt = (isoTime: string, choiceIndex: number = 0): SlackDecisionAnswer => ({
    choiceIndex: choiceIndex,
    otherText: null,
    slackUserId: "U01",
    slackUserName: "ada",
    answeredAt: Date.parse(isoTime),
  });
  const idReplyAt = (id: number, option: number, isoTime: string): GithubIssueComment =>
    reply(id, `/muggle ${DECISION_ID} ${option}`, { created_at: isoTime });

  it("takes the Slack answer when it came before a reply landing in the same interval, and tells Slack nothing", () => {
    const resolution = resolveImDecisionRecord(
      imRecord,
      DECISION_ID,
      slackAnswerAt("2026-12-01T11:00:00Z"),
      [idReplyAt(501, 2, "2026-12-01T11:00:30Z")],
      eligibility,
      NOW_EPOCH_SECONDS,
    );
    expect(resolution.record).toMatchObject({ state: DecisionState.Answered, choice: 1, answeredBy: "ada" });
    expect(resolution.settledOutsideSlackBy).toBeNull();
  });

  it("takes a reply given before the Slack click, naming it settled on the pull request", () => {
    const resolution = resolveImDecisionRecord(
      imRecord,
      DECISION_ID,
      slackAnswerAt("2026-12-01T11:00:30Z"),
      [idReplyAt(501, 2, "2026-12-01T11:00:00Z")],
      eligibility,
      NOW_EPOCH_SECONDS,
    );
    expect(resolution.record).toMatchObject({ state: DecisionState.Answered, choice: 2, answeredBy: "reviewer" });
    expect(resolution.settledOutsideSlackBy).toBe(SlackDecisionSettledBy.PullRequestReply);
  });

  it("takes the first of several replies, and the Slack answer on a tie", () => {
    const firstReplyWins = resolveImDecisionRecord(
      imRecord,
      DECISION_ID,
      null,
      [idReplyAt(501, 3, "2026-12-01T11:00:00Z"), idReplyAt(502, 1, "2026-12-01T11:05:00Z")],
      eligibility,
      NOW_EPOCH_SECONDS,
    );
    expect(firstReplyWins.record.choice).toBe(3);
    const tie = resolveImDecisionRecord(
      imRecord,
      DECISION_ID,
      slackAnswerAt("2026-12-01T11:00:00Z"),
      [idReplyAt(501, 2, "2026-12-01T11:00:00Z")],
      eligibility,
      NOW_EPOCH_SECONDS,
    );
    expect(tie.record.choice).toBe(1);
    expect(tie.settledOutsideSlackBy).toBeNull();
  });

  it("names a due default as settled by the default, and leaves an open one unsettled", () => {
    const defaulted = resolveImDecisionRecord(imRecord, DECISION_ID, null, [], eligibility, NOW_EPOCH_SECONDS + 3600);
    expect(defaulted.record).toMatchObject({ state: DecisionState.Defaulted, choice: 2 });
    expect(defaulted.settledOutsideSlackBy).toBe(SlackDecisionSettledBy.Default);
    const open = resolveImDecisionRecord(imRecord, DECISION_ID, null, [], eligibility, NOW_EPOCH_SECONDS);
    expect(open).toEqual({ record: imRecord, settledOutsideSlackBy: null });
  });

  it("adopts the Slack answer that came first, and none past the record's options", () => {
    const settledByReply = { ...imRecord, state: DecisionState.Answered, choice: 2, choiceText: "Waive", answeredBy: "reviewer" };
    expect(adoptSlackAnswer(settledByReply, slackAnswerAt("2026-12-01T11:00:00Z"))).toMatchObject({
      state: DecisionState.Answered,
      choice: 1,
      choiceText: "Repair",
      answeredBy: "ada",
      answeredAtEpochSeconds: Date.parse("2026-12-01T11:00:00Z") / 1000,
    });
    expect(adoptSlackAnswer(settledByReply, slackAnswerAt("2026-12-01T11:00:00Z", 7))).toBeNull();
  });
});
