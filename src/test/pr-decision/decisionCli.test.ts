import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { decisionPostCommand, decisionReadCommand } from "../../cli/decision.js";
import type { DecisionPostFlags } from "../../cli/decision-types.js";
import { PreferenceKey } from "../../../packages/mcps/src/shared/preferences-types.js";
import { readDecisionRecords } from "../../pr-decision/decisionStore.js";
import { DecisionChannel, DecisionState, type DecisionDeps, type GithubReviewComment } from "../../pr-decision/types.js";
import { LINEAR_COMMENTS_PAGE_SIZE, LINEAR_KEY_MISSING_REASON } from "../../pr-decision/constants.js";
import {
  createFakeLinear,
  FAKE_LINEAR_ISSUE_ID,
  FAKE_LINEAR_ISSUE_URL,
  type FakeLinear,
  type FakeLinearCommentNode,
} from "./fakeLinear.js";
import {
  createFakeCheckout,
  createFakePullRequest,
  createSlotDirectory,
  fakeGhRunner,
  FAKE_HEAD_REF,
  FAKE_PR_NUMBER,
  FAKE_REPO,
  type FakePullRequest,
} from "./fakeGithub.js";

const PR_KEY = `${FAKE_REPO}#${FAKE_PR_NUMBER}`;
const NOW_EPOCH_SECONDS = Date.parse("2026-12-01T10:00:00Z") / 1000;
const SPEC_PATH = "docs/specs/fix-login.md";
const SPEC_TEXT = "# Fix login\n\nThe login form drops the session cookie.\n";
const CHAT_QUESTION_LINES = [
  "Ask the owner now in this session with the question tool, then act on the answer; nothing is posted on the PR.",
  "**Two E2E cases still fail. Proceed how?**",
  "- [ ] 1. Repair again",
  "- [ ] 2. Ship with [E2E FAILING]",
  "Blocks: e2e-decision",
  "Default: 2 — Ship with [E2E FAILING] (no automatic default — this waits for you)",
];
const COMMENT_URL = `https://github.com/${FAKE_REPO}/pull/${FAKE_PR_NUMBER}#issuecomment-1000`;

describe("muggle decision", () => {
  let pullRequest: FakePullRequest;
  let slotPath: string;
  let deps: DecisionDeps;
  let nowEpochSeconds: number;
  let preferences: Partial<Record<PreferenceKey, string>>;
  let environment: Record<string, string | undefined>;
  let workingTreePath: string;
  let stdoutSpy: MockInstance;
  let stderrSpy: MockInstance;

  const stdoutLines = (): string[] =>
    stdoutSpy.mock.calls.map(([chunk]) => String(chunk)).join("").split("\n").filter((line) => line !== "");
  const stderrText = (): string => stderrSpy.mock.calls.map(([chunk]) => String(chunk)).join("");

  const postFlags = (overrides: Partial<DecisionPostFlags> = {}): DecisionPostFlags => ({
    slot: slotPath,
    repo: FAKE_REPO,
    pr: String(FAKE_PR_NUMBER),
    id: "e2e-repair",
    question: "Two E2E cases still fail. Proceed how?",
    option: ["Repair again", "Ship with [E2E FAILING]"],
    default: "2",
    defaultAfter: "24h",
    blocks: "e2e-decision",
    ...overrides,
  });
  const readFlags = { get slot() { return slotPath; }, repo: FAKE_REPO, pr: String(FAKE_PR_NUMBER) };

  beforeEach(() => {
    pullRequest = createFakePullRequest();
    slotPath = createSlotDirectory("fix-login");
    nowEpochSeconds = NOW_EPOCH_SECONDS;
    preferences = {};
    environment = {};
    workingTreePath = createFakeCheckout();
    deps = {
      runGh: fakeGhRunner(pullRequest),
      nowEpochSeconds: () => nowEpochSeconds,
      readPreference: (preferenceKey) => preferences[preferenceKey],
      environment: environment,
      runLinear: null,
    };
    stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    process.exitCode = undefined;
  });

  const recordSpecDocument = (
    options: { isAtHead: boolean; workingTreeLines?: string[] } = { isAtHead: true },
  ): void => {
    const workingTreeLines = options.workingTreeLines ?? [`- Working tree: ${workingTreePath}`];
    writeFileSync(
      join(slotPath, "state.md"),
      `# Session state\n\n## Pre-flight answers\n\n- Task: fix login\n- Spec document: ${SPEC_PATH}\n${workingTreeLines.join("\n")}\n`,
    );
    const specFilePath = join(workingTreePath, SPEC_PATH);
    mkdirSync(dirname(specFilePath), { recursive: true });
    writeFileSync(specFilePath, SPEC_TEXT);
    if (options.isAtHead) pullRequest.headFiles[SPEC_PATH] = SPEC_TEXT;
  };
  const worktreeSpecText = (): string => readFileSync(join(workingTreePath, SPEC_PATH), "utf-8");

  afterEach(() => {
    vi.restoreAllMocks();
    process.exitCode = undefined;
  });

  describe("post", () => {
    it("posts the comment, records it open, and prints DECISION-POSTED", () => {
      writeFileSync(join(slotPath, "last_seen.json"), JSON.stringify({ [PR_KEY]: { forward_stages_in_flight: true } }));
      decisionPostCommand(postFlags(), deps);
      expect(stdoutLines()).toEqual([`DECISION-POSTED id=e2e-repair channel=pr comment=1000 url=${COMMENT_URL}`]);
      expect(pullRequest.postedBodies[0].split("\n")[0]).toBe("<!-- muggle-decision:v1 id=e2e-repair slot=fix-login -->");
      const lastSeen = JSON.parse(readFileSync(join(slotPath, "last_seen.json"), "utf-8"));
      expect(lastSeen[PR_KEY].forward_stages_in_flight).toBe(true);
      expect(lastSeen[PR_KEY].decisions["e2e-repair"]).toEqual({
        state: "open",
        question: "Two E2E cases still fail. Proceed how?",
        options: ["Repair again", "Ship with [E2E FAILING]"],
        defaultOption: 2,
        defaultAfterEpochSeconds: NOW_EPOCH_SECONDS + 24 * 3600,
        commentId: 1000,
        choice: null,
        choiceText: null,
        answeredBy: null,
        answeredAtEpochSeconds: null,
        blocks: "e2e-decision",
        channel: "pr",
        documentPath: null,
        fallbackFrom: null,
        fallbackReason: null,
        ticketIssueId: null,
        ticketIdentifier: null,
        ticketCommentId: null,
        ticketUrl: null,
        threadCommentIds: [],
      });
    });

    it("says in the PR comment what the decision blocks", () => {
      decisionPostCommand(postFlags(), deps);
      expect(pullRequest.postedBodies[0]).toContain("\n\nBlocks: e2e-decision\nDefault: 2 — ");
      expect(pullRequest.postedBodies[0]).not.toContain("_Asked here because");
    });

    it("is idempotent per id: a second post prints the first comment and posts nothing", () => {
      decisionPostCommand(postFlags(), deps);
      decisionPostCommand(postFlags({ question: "Reworded?" }), deps);
      expect(pullRequest.postedBodies).toHaveLength(1);
      expect(stdoutLines()[1]).toBe(stdoutLines()[0]);
    });

    it("adopts a decision comment already on the PR whose record never landed", () => {
      decisionPostCommand(postFlags(), deps);
      writeFileSync(join(slotPath, "last_seen.json"), "{}");
      decisionPostCommand(postFlags(), deps);
      expect(pullRequest.postedBodies).toHaveLength(1);
      expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"]).toMatchObject({ state: DecisionState.Open, commentId: 1000 });
    });

    it("refuses a malformed request without posting", () => {
      decisionPostCommand(postFlags({ default: "5" }), deps);
      decisionPostCommand(postFlags({ defaultAfter: "soon" }), deps);
      decisionPostCommand(postFlags({ id: "bad id:1" }), deps);
      decisionPostCommand(postFlags({ default: undefined }), deps);
      expect(pullRequest.postedBodies).toEqual([]);
      expect(process.exitCode).toBe(1);
      expect(stderrText()).toContain("--default must name one of the 2 options");
      expect(stderrText()).toContain("--default-after must be a duration");
      expect(stderrText()).toContain("--default-after needs --default");
    });
  });

  describe("read", () => {
    beforeEach(() => {
      decisionPostCommand(postFlags(), deps);
      stdoutSpy.mockClear();
    });

    it("prints an open decision as open", () => {
      decisionReadCommand(readFlags, deps);
      expect(stdoutLines()).toEqual(["DECISION id=e2e-repair state=open choice=none blocks=e2e-decision channel=pr"]);
      expect(pullRequest.postedBodies).toHaveLength(1);
    });

    it("records a reply's answer, posts one signed receipt, and prints answered", () => {
      pullRequest.comments.push({
        id: 1001,
        body: "/muggle 1",
        created_at: "2026-12-01T11:00:00Z",
        author_association: "OWNER",
        user: { login: "owner", type: "User" },
      });
      decisionReadCommand(readFlags, deps);
      decisionReadCommand(readFlags, deps);
      expect(stdoutLines()).toEqual([
        "DECISION id=e2e-repair state=answered choice=1 blocks=e2e-decision channel=pr",
        "DECISION id=e2e-repair state=answered choice=1 blocks=e2e-decision channel=pr",
      ]);
      expect(pullRequest.postedBodies).toHaveLength(2);
      expect(pullRequest.postedBodies[1]).toMatch(/^Decision e2e-repair: chose 1 — Repair again\. Resuming\.\n\n<!-- muggle-do:bot -->\n/);
      expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"]).toMatchObject({
        state: DecisionState.Answered,
        choice: 1,
        answeredBy: "owner",
      });
    });

    it("prints other for a free-text answer", () => {
      pullRequest.comments.push({
        id: 1001,
        body: "/muggle other: try staging",
        created_at: "2026-12-01T11:00:00Z",
        author_association: "MEMBER",
        user: { login: "lead" },
      });
      decisionReadCommand({ ...readFlags, id: "e2e-repair" }, deps);
      expect(stdoutLines()).toEqual(["DECISION id=e2e-repair state=answered choice=other blocks=e2e-decision channel=pr"]);
      expect(pullRequest.postedBodies[1]).toContain("Decision e2e-repair: chose other — try staging. Resuming.");
    });

    it("takes the default after its deadline", () => {
      nowEpochSeconds = NOW_EPOCH_SECONDS + 24 * 3600;
      decisionReadCommand(readFlags, deps);
      expect(stdoutLines()).toEqual(["DECISION id=e2e-repair state=defaulted choice=2 blocks=e2e-decision channel=pr"]);
    });

    it("keeps a decision open when its receipt cannot be posted, so the next read retries", () => {
      pullRequest.comments.push({ id: 1001, body: "/muggle 2", author_association: "OWNER", user: { login: "owner" } });
      pullRequest.isPostRefused = true;
      decisionReadCommand(readFlags, deps);
      expect(stdoutLines()).toEqual(["DECISION id=e2e-repair state=open choice=none blocks=e2e-decision channel=pr"]);
      expect(process.exitCode).toBeUndefined();
      expect(stderrText()).toContain("could not post the receipt for decision e2e-repair; it stays open until the next read");
      expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"].state).toBe(DecisionState.Open);
    });

    it("fails only when none of the PR's answers can be read", () => {
      pullRequest.isListingRefused = true;
      decisionReadCommand(readFlags, deps);
      expect(stdoutLines()).toEqual(["DECISION id=e2e-repair state=open choice=none blocks=e2e-decision channel=pr"]);
      expect(process.exitCode).toBe(1);
      expect(stderrText()).toContain(`could not read the comments of ${PR_KEY}`);
    });

    it("does not post a second receipt when one is already on the PR", () => {
      pullRequest.comments.push({ id: 1001, body: "/muggle 2", author_association: "OWNER", user: { login: "owner" } });
      decisionReadCommand(readFlags, deps);
      writeFileSync(join(slotPath, "last_seen.json"), "{}");
      decisionPostCommand(postFlags(), deps);
      decisionReadCommand(readFlags, deps);
      expect(pullRequest.postedBodies.filter((body) => body.startsWith("Decision e2e-repair: chose"))).toHaveLength(1);
    });

    it("reports an unknown id on stderr", () => {
      decisionReadCommand({ ...readFlags, id: "no-such" }, deps);
      expect(stdoutLines()).toEqual([]);
      expect(stderrText()).toContain(`no decision no-such recorded for ${PR_KEY}`);
    });
  });

  describe("review threads", () => {
    const THREAD_ROOT_ID = 501;
    const THREAD_REPLY_ID = 502;
    const reviewFlags = (overrides: Partial<DecisionPostFlags> = {}): DecisionPostFlags =>
      postFlags({
        id: "review-77",
        question: "Review 77 from reviewer reads two ways. Which did you mean?",
        option: ["Drop the retry — muggle-do removes it", "Keep the retry, cap it — muggle-do adds a cap", "leave as is — muggle-do changes nothing"],
        default: undefined,
        defaultAfter: undefined,
        blocks: "reviews",
        channel: "pr",
        thread: [String(THREAD_REPLY_ID)],
        ...overrides,
      });
    const threadReply = (id: number, body: string, fields: Partial<GithubReviewComment> = {}): void => {
      pullRequest.reviewComments.push({
        id: id,
        body: body,
        in_reply_to_id: THREAD_ROOT_ID,
        created_at: "2026-12-01T11:00:00Z",
        author_association: "OWNER",
        user: { login: "owner", type: "User" },
        ...fields,
      });
    };

    beforeEach(() => {
      pullRequest.reviewComments.push(
        { id: THREAD_ROOT_ID, body: "retry here?", created_at: "2026-12-01T08:00:00Z", author_association: "NONE", user: { login: "reviewer" } },
        {
          id: THREAD_REPLY_ID,
          body: "Not feeling like the right fix.",
          in_reply_to_id: THREAD_ROOT_ID,
          created_at: "2026-12-01T09:00:00Z",
          author_association: "OWNER",
          user: { login: "owner" },
        },
      );
    });

    it("copies the decision into each named thread, loop-marked, and a /muggle reply there settles it", () => {
      decisionPostCommand(reviewFlags(), deps);
      expect(stdoutLines()).toEqual([`DECISION-POSTED id=review-77 channel=pr comment=1000 url=${COMMENT_URL}`]);
      expect(pullRequest.threadReplyBodies).toHaveLength(1);
      const copy = pullRequest.threadReplyBodies[0];
      expect(copy).toContain("**Review 77 from reviewer reads two ways. Which did you mean?**");
      expect(copy).toContain("1. Drop the retry — muggle-do removes it\n2. Keep the retry, cap it — muggle-do adds a cap\n3. leave as is");
      expect(copy).not.toContain("- [ ]");
      expect(copy).toContain(`Reply \`/muggle <n>\` here, or answer on the decision: ${COMMENT_URL}.`);
      expect(copy).toContain("<!-- muggle-do:bot -->");
      expect(readDecisionRecords(slotPath, PR_KEY)["review-77"].threadCommentIds).toEqual([THREAD_REPLY_ID]);

      stdoutSpy.mockClear();
      threadReply(9100, "/muggle 2");
      decisionReadCommand(readFlags, deps);
      expect(stdoutLines()).toEqual(["DECISION id=review-77 state=answered choice=2 blocks=reviews channel=pr"]);
      expect(readDecisionRecords(slotPath, PR_KEY)["review-77"]).toMatchObject({ state: DecisionState.Answered, choice: 2, answeredBy: "owner" });
      expect(pullRequest.postedBodies[1]).toMatch(/^Decision review-77: chose 2 — Keep the retry, cap it/);
    });

    it("refuses --thread off the pull request channel, posting nothing", () => {
      decisionPostCommand(reviewFlags({ channel: undefined }), deps);
      decisionPostCommand(reviewFlags({ channel: "spec" }), deps);
      decisionPostCommand(reviewFlags({ thread: ["abc"] }), deps);
      expect(process.exitCode).toBe(1);
      expect(stderrText()).toContain("--thread copies the decision into review threads of the pull request: use --channel pr");
      expect(stderrText()).toContain("--thread must be a review comment id");
      expect(pullRequest.postedBodies).toEqual([]);
      expect(pullRequest.threadReplyBodies).toEqual([]);
    });

    it("re-posts nothing for a recorded id, threads included", () => {
      decisionPostCommand(reviewFlags(), deps);
      decisionPostCommand(reviewFlags(), deps);
      expect(pullRequest.postedBodies).toHaveLength(1);
      expect(pullRequest.threadReplyBodies).toHaveLength(1);
    });

    it("warns when a thread copy is refused and keeps the decision answerable on the PR", () => {
      pullRequest.refusedThreadIds = [THREAD_REPLY_ID];
      decisionPostCommand(reviewFlags(), deps);
      expect(process.exitCode).toBeUndefined();
      expect(stderrText()).toContain(`could not copy decision review-77 into the thread of review comment ${THREAD_REPLY_ID}`);
      expect(readDecisionRecords(slotPath, PR_KEY)["review-77"].state).toBe(DecisionState.Open);
    });

    it.each([
      ["an author who may not answer", { author_association: "CONTRIBUTOR", user: { login: "drive-by" } }, "/muggle 1"],
      ["a reply older than the decision", { created_at: "2026-12-01T09:30:00Z" }, "/muggle 1"],
      ["a quote of an answer with nothing under it", {}, "> /muggle 1"],
      ["a reply in another thread", { in_reply_to_id: 777 }, "/muggle 1"],
      ["the loop's own post", {}, "/muggle 1\n\n<!-- muggle-do:bot -->"],
    ])("leaves the decision open on %s", (_label, fields, body) => {
      decisionPostCommand(reviewFlags(), deps);
      stdoutSpy.mockClear();
      threadReply(9100, body, fields);
      decisionReadCommand(readFlags, deps);
      expect(stdoutLines()).toEqual(["DECISION id=review-77 state=open choice=none blocks=reviews channel=pr"]);
    });

    it("takes the newest answer across the thread and the conversation", () => {
      decisionPostCommand(reviewFlags(), deps);
      stdoutSpy.mockClear();
      threadReply(9100, "/muggle 1", { created_at: "2026-12-01T11:00:00Z" });
      pullRequest.comments.push({
        id: 1001,
        body: "/muggle other: split the retry out",
        created_at: "2026-12-01T12:00:00Z",
        author_association: "OWNER",
        user: { login: "owner" },
      });
      decisionReadCommand(readFlags, deps);
      expect(stdoutLines()).toEqual(["DECISION id=review-77 state=answered choice=other blocks=reviews channel=pr"]);
    });

    it("reads the conversation alone, warning, when the review comments cannot be listed", () => {
      decisionPostCommand(reviewFlags(), deps);
      stdoutSpy.mockClear();
      pullRequest.isReviewListingRefused = true;
      decisionReadCommand(readFlags, deps);
      expect(stdoutLines()).toEqual(["DECISION id=review-77 state=open choice=none blocks=reviews channel=pr"]);
      expect(process.exitCode).toBeUndefined();
      expect(stderrText()).toContain(`could not read the review comments of ${PR_KEY}; decision review-77 is read from the conversation only`);
    });
  });

  describe("channels", () => {
    const specPostedLine = `DECISION-POSTED id=e2e-repair channel=spec doc=${SPEC_PATH} push=required`;

    it("posts into the spec document the slot records at the PR head", () => {
      recordSpecDocument();
      decisionPostCommand(postFlags(), deps);
      expect(stdoutLines()).toEqual([specPostedLine]);
      expect(pullRequest.postedBodies).toEqual([]);
      expect(worktreeSpecText()).toBe(
        `${SPEC_TEXT}\n## Open decisions\n\n<!-- muggle-decision:v1 id=e2e-repair slot=fix-login -->\n` +
          "**Two E2E cases still fail. Proceed how?**\n\n- [ ] 1. Repair again\n- [ ] 2. Ship with [E2E FAILING]\n\n" +
          "Blocks: e2e-decision\nDefault: 2 — Ship with [E2E FAILING] (taken automatically after 2026-12-02T10:00:00.000Z)\n" +
          `Answer by ticking one box in this file and committing it to \`${FAKE_HEAD_REF}\`, or reply \`/muggle e2e-repair <n>\` on the pull request.\n` +
          "<!-- /muggle-decision id=e2e-repair -->\n",
      );
      expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"]).toMatchObject({
        state: DecisionState.Open,
        commentId: 0,
        channel: DecisionChannel.SpecDocument,
        documentPath: SPEC_PATH,
        fallbackFrom: null,
        fallbackReason: null,
      });
    });

    it("spec missing at head resolves to pr, noted on the record, the comment and the line", () => {
      recordSpecDocument({ isAtHead: false });
      preferences[PreferenceKey.DecisionDocument] = "spec";
      decisionPostCommand(postFlags(), deps);
      const reason = `the spec document \`${SPEC_PATH}\` is not on the pull request's head branch`;
      expect(stdoutLines()).toEqual([`DECISION-POSTED id=e2e-repair channel=pr comment=1000 url=${COMMENT_URL} fallback-from=spec`]);
      expect(pullRequest.postedBodies[0]).toContain(`\n_Asked here because ${reason}._\nAnswer by ticking one box`);
      expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"]).toMatchObject({
        channel: DecisionChannel.PullRequest,
        fallbackFrom: DecisionChannel.SpecDocument,
        fallbackReason: reason,
      });
      expect(worktreeSpecText()).toBe(SPEC_TEXT);
    });

    describe("ticket", () => {
      const recordTicket = (): void => {
        writeFileSync(join(slotPath, "state.md"), "# Session state\n\n## Pre-flight answers\n\n- Ticket: ENG-123\n");
      };

      it("asks on the pull request, noted, when the ticket is preferred and no Linear key is set", () => {
        recordTicket();
        preferences[PreferenceKey.DecisionDocument] = "ticket";
        decisionPostCommand(postFlags(), deps);
        expect(stdoutLines()).toEqual([
          `DECISION-POSTED id=e2e-repair channel=pr comment=1000 url=${COMMENT_URL} fallback-from=ticket`,
          "**Decision fallback:** e2e-repair — asked on the PR instead of the ticket because LINEAR_API_KEY is not set where this agent runs",
        ]);
        expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"]).toMatchObject({
          channel: DecisionChannel.PullRequest,
          fallbackFrom: DecisionChannel.Ticket,
          fallbackReason: "LINEAR_API_KEY is not set where this agent runs",
        });
      });

      it("asks on the pull request, noted, when the slot records no ticket", () => {
        preferences[PreferenceKey.DecisionDocument] = "ticket";
        decisionPostCommand(postFlags(), deps);
        expect(stdoutLines()[1]).toBe(
          "**Decision fallback:** e2e-repair — asked on the PR instead of the ticket because no ticket is recorded for this work",
        );
        expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"]).toMatchObject({
          channel: DecisionChannel.PullRequest,
          fallbackFrom: DecisionChannel.Ticket,
          fallbackReason: "no ticket is recorded for this work",
        });
      });

      it("refuses --channel ticket when no ticket can be read, posting nothing", () => {
        decisionPostCommand(postFlags({ channel: "ticket" }), deps);
        expect(stderrText()).toContain("--channel ticket cannot be used: no ticket is recorded for this work");
        expect(process.exitCode).toBe(1);
        expect(pullRequest.postedBodies).toEqual([]);
      });

      it("makes no Linear request when the decision is not headed for the ticket", () => {
        recordTicket();
        const fakeLinear = createFakeLinear();
        deps.runLinear = fakeLinear.runner;
        decisionPostCommand(postFlags(), deps);
        expect(fakeLinear.requests).toEqual([]);
      });

      describe("on the issue", () => {
        let fakeLinear: FakeLinear;
        const decisionCommentId = "comment-1";
        const ticketPostedLine = `DECISION-POSTED id=e2e-repair channel=ticket issue=ENG-123 url=${FAKE_LINEAR_ISSUE_URL}#comment-comment-1`;
        const openLine = "DECISION id=e2e-repair state=open choice=none blocks=e2e-decision channel=ticket";
        const createdRequests = (): { query: string; variables: Record<string, unknown> }[] =>
          fakeLinear.requests.filter((request) => request.query.startsWith("mutation DecisionComment"));
        const receipts = (): FakeLinearCommentNode[] =>
          fakeLinear.comments.filter((comment) => comment.body.startsWith("Decision e2e-repair: chose "));
        const linearReply = (body: string, overrides: Partial<FakeLinearCommentNode> = {}): void => {
          fakeLinear.comments.push({
            id: `reply-${fakeLinear.comments.length}`,
            body: body,
            createdAt: new Date(Date.UTC(2026, 11, 2, 19, fakeLinear.comments.length)).toISOString(),
            parent: { id: decisionCommentId },
            user: { name: "Stan" },
            botActor: null,
            ...overrides,
          });
        };
        const postOnTicket = (overrides: Partial<DecisionPostFlags> = {}): void => {
          decisionPostCommand(postFlags(overrides), deps);
          stdoutSpy.mockClear();
          stderrSpy.mockClear();
        };

        beforeEach(() => {
          recordTicket();
          preferences[PreferenceKey.DecisionDocument] = "ticket";
          fakeLinear = createFakeLinear();
          deps.runLinear = fakeLinear.runner;
        });

        it("posts one comment on the slot's issue, records it, and prints the ticket line", () => {
          decisionPostCommand(postFlags(), deps);
          expect(stdoutLines()).toEqual([ticketPostedLine]);
          expect(fakeLinear.requests[0].variables).toEqual({ id: "ENG-123" });
          expect(createdRequests()).toHaveLength(1);
          expect(createdRequests()[0].variables.input).toMatchObject({ issueId: FAKE_LINEAR_ISSUE_ID });
          expect(fakeLinear.comments[0].body).toContain("Decision `e2e-repair`");
          expect(pullRequest.postedBodies).toEqual([]);
          expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"]).toMatchObject({
            state: DecisionState.Open,
            commentId: 0,
            channel: DecisionChannel.Ticket,
            ticketIssueId: FAKE_LINEAR_ISSUE_ID,
            ticketIdentifier: "ENG-123",
            ticketCommentId: decisionCommentId,
            ticketUrl: `${FAKE_LINEAR_ISSUE_URL}#comment-comment-1`,
          });
        });

        it("prints the same line for a second post of the id, posting nothing", () => {
          decisionPostCommand(postFlags(), deps);
          decisionPostCommand(postFlags(), deps);
          expect(stdoutLines()).toEqual([ticketPostedLine, ticketPostedLine]);
          expect(createdRequests()).toHaveLength(1);
        });

        it("asks on the pull request, noted, when Linear refuses the comment, and refuses --channel ticket then", () => {
          fakeLinear.isCommentRefused = true;
          decisionPostCommand(postFlags({ channel: "ticket" }), deps);
          expect(stderrText()).toContain("--channel ticket cannot be used: Linear refused the comment");
          expect(pullRequest.postedBodies).toEqual([]);
          decisionPostCommand(postFlags(), deps);
          expect(stdoutLines()).toEqual([
            `DECISION-POSTED id=e2e-repair channel=pr comment=1000 url=${COMMENT_URL} fallback-from=ticket`,
            "**Decision fallback:** e2e-repair — asked on the PR instead of the ticket because Linear refused the comment",
          ]);
          expect(pullRequest.postedBodies[0]).toContain("_Asked here because Linear refused the comment._");
        });

        it("records a threaded reply's answer, posts one receipt in the thread, and posts none on the next read", () => {
          postOnTicket();
          linearReply("/muggle 2");
          decisionReadCommand(readFlags, deps);
          decisionReadCommand(readFlags, deps);
          expect(stdoutLines()).toEqual([
            "DECISION id=e2e-repair state=answered choice=2 blocks=e2e-decision channel=ticket",
            "DECISION id=e2e-repair state=answered choice=2 blocks=e2e-decision channel=ticket",
          ]);
          expect(receipts()).toHaveLength(1);
          expect(receipts()[0].parent).toEqual({ id: decisionCommentId });
          expect(receipts()[0].body).toContain("Decision e2e-repair: chose 2 — Ship with [E2E FAILING]. Resuming.");
          expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"]).toMatchObject({
            state: DecisionState.Answered,
            choice: 2,
            answeredBy: "Stan",
          });
        });

        it("keeps the first answer when a later one arrives, and posts no second receipt", () => {
          postOnTicket();
          linearReply("/muggle 2");
          decisionReadCommand(readFlags, deps);
          linearReply("/muggle 1");
          decisionReadCommand(readFlags, deps);
          expect(stdoutLines()[1]).toBe("DECISION id=e2e-repair state=answered choice=2 blocks=e2e-decision channel=ticket");
          expect(receipts()).toHaveLength(1);
        });

        it("posts no second receipt when the thread already holds one", () => {
          postOnTicket();
          linearReply("/muggle 2");
          decisionReadCommand(readFlags, deps);
          const lastSeenPath = join(slotPath, "last_seen.json");
          const lastSeen = JSON.parse(readFileSync(lastSeenPath, "utf-8"));
          lastSeen[PR_KEY].decisions["e2e-repair"].state = "open";
          writeFileSync(lastSeenPath, JSON.stringify(lastSeen));
          decisionReadCommand(readFlags, deps);
          expect(receipts()).toHaveLength(1);
        });

        it("takes a top-level reply for the one open ticket decision, and for neither of two, warning to reply in the thread", () => {
          postOnTicket();
          linearReply("/muggle 2", { parent: null });
          decisionReadCommand(readFlags, deps);
          expect(stdoutLines()).toEqual(["DECISION id=e2e-repair state=answered choice=2 blocks=e2e-decision channel=ticket"]);

          slotPath = createSlotDirectory("fix-login");
          recordTicket();
          fakeLinear = createFakeLinear();
          deps.runLinear = fakeLinear.runner;
          postOnTicket();
          postOnTicket({ id: "fix-ci" });
          linearReply("/muggle 2", { parent: null });
          decisionReadCommand(readFlags, deps);
          expect(stdoutLines()).toEqual([
            "DECISION id=e2e-repair state=open choice=none blocks=e2e-decision channel=ticket",
            "DECISION id=fix-ci state=open choice=none blocks=e2e-decision channel=ticket",
          ]);
          expect(stderrText()).toContain("reply in the decision's thread");
          expect(process.exitCode).toBeUndefined();
        });

        it("keeps a top-level reply from answering a decision that was one of two open when it was written", () => {
          postOnTicket();
          postOnTicket({ id: "fix-ci" });
          linearReply("/muggle 2", { parent: null });
          linearReply("/muggle 1", { parent: { id: "comment-2" } });
          decisionReadCommand(readFlags, deps);
          decisionReadCommand(readFlags, deps);
          expect(stdoutLines()).toEqual([
            openLine,
            "DECISION id=fix-ci state=answered choice=1 blocks=e2e-decision channel=ticket",
            openLine,
            "DECISION id=fix-ci state=answered choice=1 blocks=e2e-decision channel=ticket",
          ]);
          expect(stderrText()).toContain("reply in the decision's thread");
        });

        it("takes a top-level reply written while the decision was the issue's only one, read after another was posted", () => {
          postOnTicket();
          linearReply("/muggle 2", { parent: null, createdAt: "2026-12-02T18:02:30.000Z" });
          postOnTicket({ id: "fix-ci" });
          decisionReadCommand(readFlags, deps);
          expect(stdoutLines()).toEqual([
            "DECISION id=e2e-repair state=answered choice=2 blocks=e2e-decision channel=ticket",
            "DECISION id=fix-ci state=open choice=none blocks=e2e-decision channel=ticket",
          ]);
          expect(stderrText()).not.toContain("reply in the decision's thread");
        });

        it("names Linear's error when the receipt cannot be posted", () => {
          postOnTicket();
          linearReply("/muggle 2");
          fakeLinear.isCommentRefused = true;
          decisionReadCommand(readFlags, deps);
          expect(stdoutLines()).toEqual([openLine]);
          expect(stderrText()).toContain("could not post the receipt for decision e2e-repair on ENG-123: Linear refused the comment");
        });

        it("warns of an ambiguous top-level reply only while the decision stays open", () => {
          postOnTicket();
          postOnTicket({ id: "fix-ci" });
          linearReply("/muggle 2", { parent: null });
          nowEpochSeconds = NOW_EPOCH_SECONDS + 24 * 3600;
          decisionReadCommand(readFlags, deps);
          expect(stdoutLines()[0]).toBe("DECISION id=e2e-repair state=defaulted choice=2 blocks=e2e-decision channel=ticket");
          expect(stderrText()).not.toContain("reply in the decision's thread");
        });

        it("ignores a signed comment and a bot's comment", () => {
          postOnTicket();
          linearReply("/muggle 1\n\n🤖 _Posted by `/muggle-do` · [Muggle Works](https://github.com/multiplex-ai/muggle-ai-works)_");
          linearReply("/muggle 1", { botActor: { id: "bot" } });
          decisionReadCommand(readFlags, deps);
          expect(stdoutLines()).toEqual([openLine]);
        });

        it("reads the issue by its id after the identifier changed", () => {
          postOnTicket();
          if (fakeLinear.issue) fakeLinear.issue.identifier = "OPS-45";
          linearReply("/muggle 1");
          fakeLinear.requests = [];
          decisionReadCommand(readFlags, deps);
          expect(stdoutLines()).toEqual(["DECISION id=e2e-repair state=answered choice=1 blocks=e2e-decision channel=ticket"]);
          expect(fakeLinear.requests[0].variables).toEqual({ id: FAKE_LINEAR_ISSUE_ID });
        });

        it("names its PR on the decision's id line", () => {
          postOnTicket();
          expect(fakeLinear.comments[0].body).toContain(`Decision \`e2e-repair\` on ${PR_KEY}`);
        });

        it("reads only the decision's thread, and warns, when its comment is past the listed page", () => {
          postOnTicket();
          const [postedDecision] = fakeLinear.comments.splice(0, 1);
          linearReply("/muggle 1", { parent: null, createdAt: "2026-11-20T10:00:00.000Z" });
          linearReply("/muggle e2e-repair 1", { parent: null, createdAt: "2026-11-21T10:00:00.000Z" });
          decisionReadCommand(readFlags, deps);
          expect(stdoutLines()).toEqual([openLine]);
          expect(stderrText()).toContain(
            `decision e2e-repair's comment is not among the first ${LINEAR_COMMENTS_PAGE_SIZE} comments on ENG-123, so only replies in its thread are read`,
          );
          expect(postedDecision.id).toBe(decisionCommentId);
        });

        it("keeps the decision open, warning with Linear's error and exiting 0, when Linear fails", () => {
          postOnTicket();
          fakeLinear.refusalMessage = "HTTP 503";
          decisionReadCommand(readFlags, deps);
          expect(stdoutLines()).toEqual([openLine]);
          expect(stderrText()).toContain("HTTP 503");
          expect(process.exitCode).toBeUndefined();
        });

        it("keeps the decision open, warning that the key is missing, when no Linear key is set where it is read", () => {
          postOnTicket();
          deps.runLinear = null;
          decisionReadCommand(readFlags, deps);
          expect(stdoutLines()).toEqual([openLine]);
          expect(stderrText()).toContain(LINEAR_KEY_MISSING_REASON);
          expect(process.exitCode).toBeUndefined();
        });

        it("settles from a reply naming the decision on the PR, with the receipt in the issue thread", () => {
          postOnTicket();
          pullRequest.comments.push({
            id: 1001,
            body: "/muggle e2e-repair 1",
            created_at: "2026-12-01T11:00:00Z",
            author_association: "OWNER",
            user: { login: "owner", type: "User" },
          });
          decisionReadCommand(readFlags, deps);
          expect(stdoutLines()).toEqual(["DECISION id=e2e-repair state=answered choice=1 blocks=e2e-decision channel=ticket"]);
          expect(receipts()).toHaveLength(1);
          expect(pullRequest.postedBodies).toEqual([]);
        });
      });
    });

    it("asks in chat when the owner chose chat and someone is there, writing no record", () => {
      preferences[PreferenceKey.DecisionChannel] = "chat";
      decisionPostCommand(postFlags(), deps);
      expect(stdoutLines()).toEqual(["DECISION-CHAT id=e2e-repair", ...CHAT_QUESTION_LINES]);
      expect(pullRequest.postedBodies).toEqual([]);
      expect(existsSync(join(slotPath, "last_seen.json"))).toBe(false);
    });

    it("prints the chat question's lines with the PR comment's shape, the default's wait noted when none is set", () => {
      preferences[PreferenceKey.DecisionChannel] = "chat";
      decisionPostCommand(postFlags({ default: undefined, defaultAfter: undefined, option: ["Repair again"] }), deps);
      expect(stdoutLines()).toEqual([
        "DECISION-CHAT id=e2e-repair",
        CHAT_QUESTION_LINES[0],
        CHAT_QUESTION_LINES[1],
        "- [ ] 1. Repair again",
        "Blocks: e2e-decision",
        "Default: none (no automatic default — this waits for you)",
      ]);
      expect(stdoutLines()[0]).toMatch(/^DECISION-CHAT id=[A-Za-z0-9._-]+$/);
      expect(stdoutSpy.mock.calls.map(([chunk]) => String(chunk)).join("")).toBe(
        [
          "DECISION-CHAT id=e2e-repair",
          CHAT_QUESTION_LINES[0],
          CHAT_QUESTION_LINES[1],
          "",
          "- [ ] 1. Repair again",
          "",
          "Blocks: e2e-decision",
          "Default: none (no automatic default — this waits for you)",
          "",
        ].join("\n"),
      );
    });

    it("chat in an unattended run goes to the document, noted", () => {
      preferences[PreferenceKey.DecisionChannel] = "chat";
      environment.MUGGLE_UNATTENDED = "1";
      recordSpecDocument();
      decisionPostCommand(postFlags(), deps);
      expect(stdoutLines()).toEqual([`${specPostedLine} fallback-from=chat`]);
      expect(worktreeSpecText()).toContain("\n_Asked here because no one can answer in chat during this run._\nAnswer by ticking");
      expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"]).toMatchObject({ fallbackFrom: DecisionChannel.Chat });
    });

    it("an existing id is returned as posted whatever the preference", () => {
      decisionPostCommand(postFlags(), deps);
      recordSpecDocument();
      preferences[PreferenceKey.DecisionChannel] = "chat";
      decisionPostCommand(postFlags(), deps);
      preferences[PreferenceKey.DecisionChannel] = "document";
      decisionPostCommand(postFlags(), deps);
      expect(stdoutLines()).toEqual([1, 2, 3].map(() => `DECISION-POSTED id=e2e-repair channel=pr comment=1000 url=${COMMENT_URL}`));
      expect(pullRequest.postedBodies).toHaveLength(1);
      expect(worktreeSpecText()).toBe(SPEC_TEXT);
    });

    it("re-posts a spec decision on the PR with --channel pr after its push failed", () => {
      recordSpecDocument();
      decisionPostCommand(postFlags(), deps);
      const reason = `the push to ${FAKE_HEAD_REF} was rejected`;
      decisionPostCommand(postFlags({ channel: "pr", fallbackReason: reason }), deps);
      expect(stdoutLines()).toEqual([specPostedLine, `DECISION-POSTED id=e2e-repair channel=pr comment=1000 url=${COMMENT_URL} fallback-from=spec`]);
      expect(pullRequest.postedBodies[0]).toContain(`_Asked here because ${reason}._`);
      expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"]).toMatchObject({
        commentId: 1000,
        channel: DecisionChannel.PullRequest,
        documentPath: null,
        fallbackFrom: DecisionChannel.SpecDocument,
        fallbackReason: reason,
      });
      decisionPostCommand(postFlags({ channel: "pr", fallbackReason: reason }), deps);
      expect(pullRequest.postedBodies).toHaveLength(1);
      expect(worktreeSpecText()).toBe(`${SPEC_TEXT}\n## Open decisions\n`);
    });

    it("keeps an earlier chat fallback in the reason when a spec decision is re-posted on the PR", () => {
      preferences[PreferenceKey.DecisionChannel] = "chat";
      environment.MUGGLE_UNATTENDED = "1";
      recordSpecDocument();
      decisionPostCommand(postFlags({ id: "first" }), deps);
      decisionPostCommand(postFlags(), deps);
      const sectionWithBoth = worktreeSpecText();
      decisionPostCommand(postFlags({ channel: "pr", fallbackReason: "the push was rejected" }), deps);
      expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"]).toMatchObject({
        channel: DecisionChannel.PullRequest,
        fallbackFrom: DecisionChannel.SpecDocument,
        fallbackReason: "no one can answer in chat during this run, and the push was rejected",
      });
      expect(worktreeSpecText()).toBe(sectionWithBoth.slice(0, sectionWithBoth.indexOf("\n\n<!-- muggle-decision:v1 id=e2e-repair")) + "\n");
    });

    it("re-posts on the PR, warning where the block is left, when no working tree holds the spec block", () => {
      recordSpecDocument();
      decisionPostCommand(postFlags(), deps);
      const blockText = worktreeSpecText();
      writeFileSync(join(slotPath, "state.md"), `## Pre-flight answers\n\n- Spec document: ${SPEC_PATH}\n`);
      stdoutSpy.mockClear();
      decisionPostCommand(postFlags({ channel: "pr", fallbackReason: "the push was rejected" }), deps);
      expect(stdoutLines()).toEqual([`DECISION-POSTED id=e2e-repair channel=pr comment=1000 url=${COMMENT_URL} fallback-from=spec`]);
      expect(stderrText()).toContain(
        `the block of decision e2e-repair was not removed: it was recorded in ${SPEC_PATH}, and no working tree of ${FAKE_REPO} on \`${FAKE_HEAD_REF}\` holds that file`,
      );
      expect(process.exitCode).toBeUndefined();
      expect(worktreeSpecText()).toBe(blockText);
      expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"]).toMatchObject({ channel: DecisionChannel.PullRequest, commentId: 1000 });
    });

    it("refuses --channel spec when no working tree on the PR's branch holds the spec, as when none is recorded", () => {
      recordSpecDocument({ isAtHead: true, workingTreeLines: [`- Working tree: ${createFakeCheckout("acme/api")}`] });
      decisionPostCommand(postFlags({ channel: "spec" }), deps);
      expect(stdoutLines()).toEqual([]);
      expect(pullRequest.postedBodies).toEqual([]);
      expect(process.exitCode).toBe(1);
      expect(stderrText()).toContain(`--channel spec cannot be used: no working tree in the slot is a checkout of ${FAKE_REPO}`);
    });

    it("refuses an id a /muggle <id> <n> reply could not name", () => {
      decisionPostCommand(postFlags({ id: "2fix-ci" }), deps);
      expect(pullRequest.postedBodies).toEqual([]);
      expect(process.exitCode).toBe(1);
      expect(stderrText()).toContain("--id must match");
    });

    it("refuses --fallback-reason with no spec decision to replace, and an unknown --channel", () => {
      decisionPostCommand(postFlags({ channel: "pr", fallbackReason: "push rejected" }), deps);
      decisionPostCommand(postFlags({ fallbackReason: "push rejected" }), deps);
      decisionPostCommand(postFlags({ channel: "slack" }), deps);
      expect(pullRequest.postedBodies).toEqual([]);
      expect(process.exitCode).toBe(1);
      expect(stderrText()).toContain("--fallback-reason replaces a spec decision; none is recorded for e2e-repair");
      expect(stderrText()).toContain("--fallback-reason needs --channel");
      expect(stderrText()).toContain("--channel must be one of chat, pr, spec");
    });

    it("read reads the spec block at the PR head", () => {
      recordSpecDocument();
      decisionPostCommand(postFlags(), deps);
      pullRequest.headFiles[SPEC_PATH] = worktreeSpecText();
      stdoutSpy.mockClear();
      decisionReadCommand(readFlags, deps);
      pullRequest.headFiles[SPEC_PATH] = worktreeSpecText().replace("- [ ] 1.", "- [x] 1.").replace("- [ ] 2.", "- [x] 2.");
      decisionReadCommand(readFlags, deps);
      pullRequest.headFiles[SPEC_PATH] = worktreeSpecText().replace("- [ ] 1.", "- [x] 1.");
      decisionReadCommand(readFlags, deps);
      expect(stdoutLines()).toEqual([
        "DECISION id=e2e-repair state=open choice=none blocks=e2e-decision channel=spec",
        "DECISION id=e2e-repair state=open choice=none blocks=e2e-decision channel=spec",
        "DECISION id=e2e-repair state=answered choice=1 blocks=e2e-decision channel=spec",
      ]);
      expect(pullRequest.contentReads).toContain(SPEC_PATH);
      expect(pullRequest.postedBodies).toEqual([]);
      expect(worktreeSpecText()).toContain("\nDecided: 1 — Repair again.\n<!-- /muggle-decision id=e2e-repair -->");
      expect(worktreeSpecText()).toContain("- [ ] 1. Repair again");
      expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"]).toMatchObject({
        state: DecisionState.Answered,
        choice: 1,
        choiceText: "Repair again",
        answeredBy: null,
        channel: DecisionChannel.SpecDocument,
      });
    });

    it("read settles a spec decision from a /muggle <id> <n> reply on the PR, never from a bare one", () => {
      recordSpecDocument();
      decisionPostCommand(postFlags(), deps);
      pullRequest.headFiles[SPEC_PATH] = worktreeSpecText();
      const replyFrom = (id: number, body: string, authorAssociation: string): void => {
        pullRequest.comments.push({
          id: id,
          body: body,
          created_at: "2026-12-01T11:00:00Z",
          author_association: authorAssociation,
          user: { login: "owner", type: "User" },
        });
      };
      replyFrom(1001, "/muggle 1", "OWNER");
      replyFrom(1002, "/muggle e2e-repair 1", "NONE");
      stdoutSpy.mockClear();
      decisionReadCommand(readFlags, deps);
      replyFrom(1003, "/muggle e2e-repair 2", "OWNER");
      decisionReadCommand(readFlags, deps);
      expect(stdoutLines()).toEqual([
        "DECISION id=e2e-repair state=open choice=none blocks=e2e-decision channel=spec",
        "DECISION id=e2e-repair state=answered choice=2 blocks=e2e-decision channel=spec",
      ]);
      expect(pullRequest.postedBodies).toEqual([]);
      expect(worktreeSpecText()).toContain("\nDecided: 2 — Ship with [E2E FAILING].\n<!-- /muggle-decision id=e2e-repair -->");
      expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"]).toMatchObject({
        state: DecisionState.Answered,
        choice: 2,
        answeredBy: "owner",
        channel: DecisionChannel.SpecDocument,
      });
    });

    it("keeps a spec decision open, exiting 0, when its file cannot be read at the head or comes back cut short", () => {
      recordSpecDocument();
      decisionPostCommand(postFlags(), deps);
      pullRequest.headFiles[SPEC_PATH] = worktreeSpecText().replace("- [ ] 1.", "- [x] 1.");
      stdoutSpy.mockClear();
      nowEpochSeconds = NOW_EPOCH_SECONDS + 24 * 3600;
      pullRequest.isBlobTruncated = true;
      decisionReadCommand(readFlags, deps);
      pullRequest.isBlobTruncated = false;
      pullRequest.isFileReadRefused = true;
      decisionReadCommand(readFlags, deps);
      pullRequest.isHeadRefRefused = true;
      decisionReadCommand(readFlags, deps);
      const openLine = "DECISION id=e2e-repair state=open choice=none blocks=e2e-decision channel=spec";
      expect(stdoutLines()).toEqual([openLine, openLine, openLine]);
      expect(stderrText()).toContain(`could not read ${SPEC_PATH} at the head of ${PR_KEY}; decision e2e-repair stays open`);
      expect(stderrText()).toContain(`could not read the head branch of ${PR_KEY}; its spec decisions stay open`);
      expect(process.exitCode).toBeUndefined();
      expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"].state).toBe(DecisionState.Open);
    });

    it("settles a spec decision whose file is gone from the head from a /muggle <id> <n> reply, or its due default", () => {
      recordSpecDocument();
      decisionPostCommand(postFlags(), deps);
      decisionPostCommand(postFlags({ id: "waits-for-default", default: "1" }), deps);
      delete pullRequest.headFiles[SPEC_PATH];
      pullRequest.comments.push({
        id: 1001,
        body: "/muggle e2e-repair 1",
        created_at: "2026-12-01T11:00:00Z",
        author_association: "OWNER",
        user: { login: "owner", type: "User" },
      });
      stdoutSpy.mockClear();
      decisionReadCommand(readFlags, deps);
      nowEpochSeconds = NOW_EPOCH_SECONDS + 24 * 3600;
      decisionReadCommand(readFlags, deps);
      expect(stdoutLines()).toEqual([
        "DECISION id=e2e-repair state=answered choice=1 blocks=e2e-decision channel=spec",
        "DECISION id=waits-for-default state=open choice=none blocks=e2e-decision channel=spec",
        "DECISION id=e2e-repair state=answered choice=1 blocks=e2e-decision channel=spec",
        "DECISION id=waits-for-default state=defaulted choice=1 blocks=e2e-decision channel=spec",
      ]);
      expect(stderrText()).toContain(`${SPEC_PATH} is not on the head of ${PR_KEY}; decision e2e-repair is read from its replies and its default only`);
      expect(process.exitCode).toBeUndefined();
    });

    it("dispatches what one read settled even when another decision in it could not be", () => {
      recordSpecDocument();
      decisionPostCommand(postFlags(), deps);
      decisionPostCommand(postFlags({ id: "pr-question", channel: "pr" }), deps);
      pullRequest.headFiles[SPEC_PATH] = worktreeSpecText().replace("- [ ] 1.", "- [x] 1.");
      pullRequest.comments.push({ id: 1001, body: "/muggle 2", author_association: "OWNER", user: { login: "owner" } });
      pullRequest.isPostRefused = true;
      rmSync(workingTreePath, { recursive: true, force: true });
      stdoutSpy.mockClear();
      decisionReadCommand(readFlags, deps);
      expect(stdoutLines()).toEqual([
        "DECISION id=e2e-repair state=answered choice=1 blocks=e2e-decision channel=spec",
        "DECISION id=pr-question state=open choice=none blocks=e2e-decision channel=pr",
      ]);
      expect(stderrText()).toContain(`could not mark decision e2e-repair settled in ${SPEC_PATH}`);
      expect(stderrText()).toContain("could not post the receipt for decision pr-question");
      expect(process.exitCode).toBeUndefined();
    });

    it("reads the spec block at the head commit, so a merged PR's deleted branch keeps the owner's tick", () => {
      recordSpecDocument();
      decisionPostCommand(postFlags(), deps);
      pullRequest.headFiles[SPEC_PATH] = worktreeSpecText().replace("- [ ] 2.", "- [x] 2.");
      pullRequest.isHeadBranchDeleted = true;
      stdoutSpy.mockClear();
      decisionReadCommand(readFlags, deps);
      expect(stdoutLines()).toEqual(["DECISION id=e2e-repair state=answered choice=2 blocks=e2e-decision channel=spec"]);
      expect(process.exitCode).toBeUndefined();
    });

    it("--channel chat in an unattended run falls back to the document, noted, and asks in chat when attended", () => {
      recordSpecDocument();
      environment.CI = "true";
      decisionPostCommand(postFlags({ channel: "chat" }), deps);
      delete environment.CI;
      decisionPostCommand(postFlags({ id: "attended", channel: "chat" }), deps);
      expect(stdoutLines()).toEqual([`${specPostedLine} fallback-from=chat`, "DECISION-CHAT id=attended", ...CHAT_QUESTION_LINES]);
      expect(worktreeSpecText()).toContain("_Asked here because no one can answer in chat during this run._");
      expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"]).toMatchObject({
        channel: DecisionChannel.SpecDocument,
        fallbackFrom: DecisionChannel.Chat,
      });
    });

    it("writes into the slot's working tree on the PR's repo and branch, read the guardrails' way", () => {
      const otherRepoTree = createFakeCheckout("acme/api");
      const otherBranchTree = createFakeCheckout(FAKE_REPO, "master");
      recordSpecDocument({
        isAtHead: true,
        workingTreeLines: [
          `- Wave members: acme/api → ${otherRepoTree} (branch x)`,
          `- **Working tree:** \`${otherRepoTree}\` (branch x)`,
          `- Worktree: ${otherBranchTree}`,
          `- Working tree: \`${workingTreePath}\` (branch ${FAKE_HEAD_REF})`,
        ],
      });
      decisionPostCommand(postFlags(), deps);
      expect(stdoutLines()).toEqual([specPostedLine]);
      expect(worktreeSpecText()).toContain("<!-- muggle-decision:v1 id=e2e-repair slot=fix-login -->");
    });

    it("posts on the PR, noted, when no working tree in the slot is on the PR's repo and branch", () => {
      const otherRepoTree = createFakeCheckout("acme/api");
      recordSpecDocument({ isAtHead: true, workingTreeLines: [`- Working tree: ${otherRepoTree}`] });
      decisionPostCommand(postFlags(), deps);
      const reason = `no working tree in the slot is a checkout of ${FAKE_REPO} on \`${FAKE_HEAD_REF}\``;
      expect(stdoutLines()).toEqual([`DECISION-POSTED id=e2e-repair channel=pr comment=1000 url=${COMMENT_URL} fallback-from=spec`]);
      expect(pullRequest.postedBodies[0]).toContain(`_Asked here because ${reason}._`);
      expect(worktreeSpecText()).toBe(SPEC_TEXT);
    });

    it("refuses to post when the head branch or the spec file cannot be read, rather than reading it as absent", () => {
      recordSpecDocument();
      pullRequest.isHeadRefRefused = true;
      decisionPostCommand(postFlags(), deps);
      pullRequest.isHeadRefRefused = false;
      pullRequest.isFileReadRefused = true;
      decisionPostCommand(postFlags(), deps);
      expect(stdoutLines()).toEqual([]);
      expect(pullRequest.postedBodies).toEqual([]);
      expect(existsSync(join(slotPath, "last_seen.json"))).toBe(false);
      expect(process.exitCode).toBe(1);
      expect(stderrText()).toContain(`could not read the head branch of ${PR_KEY}; nothing was posted`);
      expect(stderrText()).toContain(`could not read ${SPEC_PATH} at the head of ${PR_KEY}; nothing was posted`);
    });

    it("a record without channel reads as pr", () => {
      writeFileSync(
        join(slotPath, "last_seen.json"),
        JSON.stringify({
          [PR_KEY]: { decisions: { "e2e-repair": { state: "answered", commentId: 900, question: "q", options: ["a"], choice: 1, blocks: "fix-ci" } } },
        }),
      );
      decisionReadCommand(readFlags, deps);
      expect(stdoutLines()).toEqual(["DECISION id=e2e-repair state=answered choice=1 blocks=fix-ci channel=pr"]);
      expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"]).toMatchObject({
        channel: DecisionChannel.PullRequest,
        documentPath: null,
        fallbackFrom: null,
        fallbackReason: null,
      });
    });
  });
});
