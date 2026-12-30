import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { Writable } from "stream";
import winston from "winston";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { decisionPostCommand, decisionReadCommand } from "../../cli/decision.js";
import type { DecisionPostFlags } from "../../cli/decision-types.js";
import { getLogger } from "../../../packages/mcps/src/shared/logger.js";
import { PreferenceKey } from "../../../packages/mcps/src/shared/preferences-types.js";
import { readDecisionRecords } from "../../pr-decision/decisionStore.js";
import {
  DecisionChannel,
  DecisionState,
  SlackDecisionReadStatus,
  SlackDecisionSettledBy,
  SlackDecisionSettleStatus,
  SlackDecisionState,
  type DecisionDeps,
  type SlackDecision,
  type SlackDecisionAnswer,
  type SlackDecisionPostRequest,
  type SlackDecisionPostResult,
  type SlackDecisionReadResult,
  type SlackDecisionSettlement,
  type SlackDecisionSettleResult,
} from "../../pr-decision/types.js";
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
const PROJECT_ID = "3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f";
const SLACK_DECISION_ID = "sd-41";
const SLACK_PERMALINK = "https://acme.slack.com/archives/C01/p1767000000000100";
const SLACK_ANSWERED_AT_MS = Date.parse("2026-12-01T11:00:00Z");

const slackDecision = (state: SlackDecisionState, answer: SlackDecisionAnswer | null): SlackDecision => ({
  slackDecisionId: SLACK_DECISION_ID,
  projectId: PROJECT_ID,
  decisionId: "e2e-repair",
  slot: "fix-login",
  question: "Two E2E cases still fail. Proceed how?",
  options: ["Repair again", "Ship with [E2E FAILING]"],
  defaultIndex: 1,
  blocks: "e2e-decision",
  defaultAppliesAt: "2026-12-02T10:00:00.000Z",
  slackChannelId: "C01",
  slackMessageTs: "1767000000.000100",
  permalink: SLACK_PERMALINK,
  state: state,
  answer: answer,
  createdAt: Date.parse("2026-12-01T10:00:00Z"),
});

const slackAnswered = (answer: Partial<SlackDecisionAnswer>): SlackDecisionReadResult => ({
  status: SlackDecisionReadStatus.Found,
  decision: slackDecision(SlackDecisionState.Answered, {
    choiceIndex: null,
    otherText: null,
    slackUserId: "U01",
    slackUserName: "ada",
    answeredAt: SLACK_ANSWERED_AT_MS,
    ...answer,
  }),
  reason: null,
});

describe("muggle decision", () => {
  let pullRequest: FakePullRequest;
  let slotPath: string;
  let deps: DecisionDeps;
  let nowEpochSeconds: number;
  let preferences: Partial<Record<PreferenceKey, string>>;
  let environment: Record<string, string | undefined>;
  let slackPosts: SlackDecisionPostRequest[];
  let slackPostResult: SlackDecisionPostResult;
  let slackReads: Array<{ projectId: string; slackDecisionId: string }>;
  let slackReadResult: SlackDecisionReadResult;
  let slackSettles: Array<{ projectId: string; slackDecisionId: string; settlement: SlackDecisionSettlement }>;
  let slackSettleResult: SlackDecisionSettleResult;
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

  beforeEach(async () => {
    pullRequest = createFakePullRequest();
    slotPath = createSlotDirectory("fix-login");
    nowEpochSeconds = NOW_EPOCH_SECONDS;
    preferences = {};
    environment = {};
    workingTreePath = createFakeCheckout();
    slackPosts = [];
    slackPostResult = { posted: true, slackDecisionId: SLACK_DECISION_ID, permalink: SLACK_PERMALINK };
    slackReads = [];
    slackReadResult = { status: SlackDecisionReadStatus.Found, decision: slackDecision(SlackDecisionState.Open, null), reason: null };
    slackSettles = [];
    slackSettleResult = { status: SlackDecisionSettleStatus.Settled, answer: null, reason: null };
    deps = {
      runGh: fakeGhRunner(pullRequest),
      nowEpochSeconds: () => nowEpochSeconds,
      readPreference: (preferenceKey) => preferences[preferenceKey],
      environment: environment,
      postSlackDecision: async (slackRequest) => {
        slackPosts.push(slackRequest);
        return slackPostResult;
      },
      readSlackDecision: async (projectId, slackDecisionId) => {
        slackReads.push({ projectId: projectId, slackDecisionId: slackDecisionId });
        return slackReadResult;
      },
      settleSlackDecision: async (projectId, slackDecisionId, settlement) => {
        slackSettles.push({ projectId: projectId, slackDecisionId: slackDecisionId, settlement: settlement });
        return slackSettleResult;
      },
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
    it("posts the comment, records it open, and prints DECISION-POSTED", async () => {
      writeFileSync(join(slotPath, "last_seen.json"), JSON.stringify({ [PR_KEY]: { forward_stages_in_flight: true } }));
      await decisionPostCommand(postFlags(), deps);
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
      });
    });

    it("says in the PR comment what the decision blocks", async () => {
      await decisionPostCommand(postFlags(), deps);
      expect(pullRequest.postedBodies[0]).toContain("\n\nBlocks: e2e-decision\nDefault: 2 — ");
      expect(pullRequest.postedBodies[0]).not.toContain("_Asked here because");
    });

    it("is idempotent per id: a second post prints the first comment and posts nothing", async () => {
      await decisionPostCommand(postFlags(), deps);
      await decisionPostCommand(postFlags({ question: "Reworded?" }), deps);
      expect(pullRequest.postedBodies).toHaveLength(1);
      expect(stdoutLines()[1]).toBe(stdoutLines()[0]);
    });

    it("adopts a decision comment already on the PR whose record never landed", async () => {
      await decisionPostCommand(postFlags(), deps);
      writeFileSync(join(slotPath, "last_seen.json"), "{}");
      await decisionPostCommand(postFlags(), deps);
      expect(pullRequest.postedBodies).toHaveLength(1);
      expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"]).toMatchObject({ state: DecisionState.Open, commentId: 1000 });
    });

    it("refuses a malformed request without posting", async () => {
      await decisionPostCommand(postFlags({ default: "5" }), deps);
      await decisionPostCommand(postFlags({ defaultAfter: "soon" }), deps);
      await decisionPostCommand(postFlags({ id: "bad id:1" }), deps);
      await decisionPostCommand(postFlags({ default: undefined }), deps);
      expect(pullRequest.postedBodies).toEqual([]);
      expect(process.exitCode).toBe(1);
      expect(stderrText()).toContain("--default must name one of the 2 options");
      expect(stderrText()).toContain("--default-after must be a duration");
      expect(stderrText()).toContain("--default-after needs --default");
    });
  });

  describe("read", () => {
    beforeEach(async () => {
      await decisionPostCommand(postFlags(), deps);
      stdoutSpy.mockClear();
    });

    it("prints an open decision as open", async () => {
      await decisionReadCommand(readFlags, deps);
      expect(stdoutLines()).toEqual(["DECISION id=e2e-repair state=open choice=none blocks=e2e-decision channel=pr"]);
      expect(pullRequest.postedBodies).toHaveLength(1);
    });

    it("records a reply's answer, posts one signed receipt, and prints answered", async () => {
      pullRequest.comments.push({
        id: 1001,
        body: "/muggle 1",
        created_at: "2026-12-01T11:00:00Z",
        author_association: "OWNER",
        user: { login: "owner", type: "User" },
      });
      await decisionReadCommand(readFlags, deps);
      await decisionReadCommand(readFlags, deps);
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

    it("prints other for a free-text answer", async () => {
      pullRequest.comments.push({
        id: 1001,
        body: "/muggle other: try staging",
        created_at: "2026-12-01T11:00:00Z",
        author_association: "MEMBER",
        user: { login: "lead" },
      });
      await decisionReadCommand({ ...readFlags, id: "e2e-repair" }, deps);
      expect(stdoutLines()).toEqual(["DECISION id=e2e-repair state=answered choice=other blocks=e2e-decision channel=pr"]);
      expect(pullRequest.postedBodies[1]).toContain("Decision e2e-repair: chose other — try staging. Resuming.");
    });

    it("takes the default after its deadline", async () => {
      nowEpochSeconds = NOW_EPOCH_SECONDS + 24 * 3600;
      await decisionReadCommand(readFlags, deps);
      expect(stdoutLines()).toEqual(["DECISION id=e2e-repair state=defaulted choice=2 blocks=e2e-decision channel=pr"]);
    });

    it("keeps a decision open when its receipt cannot be posted, so the next read retries", async () => {
      pullRequest.comments.push({ id: 1001, body: "/muggle 2", author_association: "OWNER", user: { login: "owner" } });
      pullRequest.isPostRefused = true;
      await decisionReadCommand(readFlags, deps);
      expect(stdoutLines()).toEqual(["DECISION id=e2e-repair state=open choice=none blocks=e2e-decision channel=pr"]);
      expect(process.exitCode).toBeUndefined();
      expect(stderrText()).toContain("could not post the receipt for decision e2e-repair; it stays open until the next read");
      expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"].state).toBe(DecisionState.Open);
    });

    it("fails only when none of the PR's answers can be read", async () => {
      pullRequest.isListingRefused = true;
      await decisionReadCommand(readFlags, deps);
      expect(stdoutLines()).toEqual(["DECISION id=e2e-repair state=open choice=none blocks=e2e-decision channel=pr"]);
      expect(process.exitCode).toBe(1);
      expect(stderrText()).toContain(`could not read the comments of ${PR_KEY}`);
    });

    it("does not post a second receipt when one is already on the PR", async () => {
      pullRequest.comments.push({ id: 1001, body: "/muggle 2", author_association: "OWNER", user: { login: "owner" } });
      await decisionReadCommand(readFlags, deps);
      writeFileSync(join(slotPath, "last_seen.json"), "{}");
      await decisionPostCommand(postFlags(), deps);
      await decisionReadCommand(readFlags, deps);
      expect(pullRequest.postedBodies.filter((body) => body.startsWith("Decision e2e-repair: chose"))).toHaveLength(1);
    });

    it("reports an unknown id on stderr", async () => {
      await decisionReadCommand({ ...readFlags, id: "no-such" }, deps);
      expect(stdoutLines()).toEqual([]);
      expect(stderrText()).toContain(`no decision no-such recorded for ${PR_KEY}`);
    });
  });

  describe("channels", () => {
    const specPostedLine = `DECISION-POSTED id=e2e-repair channel=spec doc=${SPEC_PATH} push=required`;

    it("posts into the spec document the slot records at the PR head", async () => {
      recordSpecDocument();
      await decisionPostCommand(postFlags(), deps);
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

    it("spec missing at head resolves to pr, noted on the record, the comment and the line", async () => {
      recordSpecDocument({ isAtHead: false });
      preferences[PreferenceKey.DecisionDocument] = "spec";
      await decisionPostCommand(postFlags(), deps);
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

    it("asks in chat when the owner chose chat and someone is there, writing no record", async () => {
      preferences[PreferenceKey.DecisionChannel] = "chat";
      await decisionPostCommand(postFlags(), deps);
      expect(stdoutLines()).toEqual(["DECISION-CHAT id=e2e-repair", ...CHAT_QUESTION_LINES]);
      expect(pullRequest.postedBodies).toEqual([]);
      expect(existsSync(join(slotPath, "last_seen.json"))).toBe(false);
    });

    it("prints the chat question's lines with the PR comment's shape, the default's wait noted when none is set", async () => {
      preferences[PreferenceKey.DecisionChannel] = "chat";
      await decisionPostCommand(postFlags({ default: undefined, defaultAfter: undefined, option: ["Repair again"] }), deps);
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

    it("chat in an unattended run goes to the document, noted", async () => {
      preferences[PreferenceKey.DecisionChannel] = "chat";
      environment.MUGGLE_UNATTENDED = "1";
      recordSpecDocument();
      await decisionPostCommand(postFlags(), deps);
      expect(stdoutLines()).toEqual([`${specPostedLine} fallback-from=chat`]);
      expect(worktreeSpecText()).toContain("\n_Asked here because no one can answer in chat during this run._\nAnswer by ticking");
      expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"]).toMatchObject({ fallbackFrom: DecisionChannel.Chat });
    });

    it("an existing id is returned as posted whatever the preference", async () => {
      await decisionPostCommand(postFlags(), deps);
      recordSpecDocument();
      preferences[PreferenceKey.DecisionChannel] = "chat";
      await decisionPostCommand(postFlags(), deps);
      preferences[PreferenceKey.DecisionChannel] = "document";
      await decisionPostCommand(postFlags(), deps);
      expect(stdoutLines()).toEqual([1, 2, 3].map(() => `DECISION-POSTED id=e2e-repair channel=pr comment=1000 url=${COMMENT_URL}`));
      expect(pullRequest.postedBodies).toHaveLength(1);
      expect(worktreeSpecText()).toBe(SPEC_TEXT);
    });

    it("re-posts a spec decision on the PR with --channel pr after its push failed", async () => {
      recordSpecDocument();
      await decisionPostCommand(postFlags(), deps);
      const reason = `the push to ${FAKE_HEAD_REF} was rejected`;
      await decisionPostCommand(postFlags({ channel: "pr", fallbackReason: reason }), deps);
      expect(stdoutLines()).toEqual([specPostedLine, `DECISION-POSTED id=e2e-repair channel=pr comment=1000 url=${COMMENT_URL} fallback-from=spec`]);
      expect(pullRequest.postedBodies[0]).toContain(`_Asked here because ${reason}._`);
      expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"]).toMatchObject({
        commentId: 1000,
        channel: DecisionChannel.PullRequest,
        documentPath: null,
        fallbackFrom: DecisionChannel.SpecDocument,
        fallbackReason: reason,
      });
      await decisionPostCommand(postFlags({ channel: "pr", fallbackReason: reason }), deps);
      expect(pullRequest.postedBodies).toHaveLength(1);
      expect(worktreeSpecText()).toBe(`${SPEC_TEXT}\n## Open decisions\n`);
    });

    it("keeps an earlier chat fallback in the reason when a spec decision is re-posted on the PR", async () => {
      preferences[PreferenceKey.DecisionChannel] = "chat";
      environment.MUGGLE_UNATTENDED = "1";
      recordSpecDocument();
      await decisionPostCommand(postFlags({ id: "first" }), deps);
      await decisionPostCommand(postFlags(), deps);
      const sectionWithBoth = worktreeSpecText();
      await decisionPostCommand(postFlags({ channel: "pr", fallbackReason: "the push was rejected" }), deps);
      expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"]).toMatchObject({
        channel: DecisionChannel.PullRequest,
        fallbackFrom: DecisionChannel.SpecDocument,
        fallbackReason: "no one can answer in chat during this run, and the push was rejected",
      });
      expect(worktreeSpecText()).toBe(sectionWithBoth.slice(0, sectionWithBoth.indexOf("\n\n<!-- muggle-decision:v1 id=e2e-repair")) + "\n");
    });

    it("re-posts on the PR, warning where the block is left, when no working tree holds the spec block", async () => {
      recordSpecDocument();
      await decisionPostCommand(postFlags(), deps);
      const blockText = worktreeSpecText();
      writeFileSync(join(slotPath, "state.md"), `## Pre-flight answers\n\n- Spec document: ${SPEC_PATH}\n`);
      stdoutSpy.mockClear();
      await decisionPostCommand(postFlags({ channel: "pr", fallbackReason: "the push was rejected" }), deps);
      expect(stdoutLines()).toEqual([`DECISION-POSTED id=e2e-repair channel=pr comment=1000 url=${COMMENT_URL} fallback-from=spec`]);
      expect(stderrText()).toContain(
        `the block of decision e2e-repair was not removed: it was recorded in ${SPEC_PATH}, and no working tree of ${FAKE_REPO} on \`${FAKE_HEAD_REF}\` holds that file`,
      );
      expect(process.exitCode).toBeUndefined();
      expect(worktreeSpecText()).toBe(blockText);
      expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"]).toMatchObject({ channel: DecisionChannel.PullRequest, commentId: 1000 });
    });

    it("refuses --channel spec when no working tree on the PR's branch holds the spec, as when none is recorded", async () => {
      recordSpecDocument({ isAtHead: true, workingTreeLines: [`- Working tree: ${createFakeCheckout("acme/api")}`] });
      await decisionPostCommand(postFlags({ channel: "spec" }), deps);
      expect(stdoutLines()).toEqual([]);
      expect(pullRequest.postedBodies).toEqual([]);
      expect(process.exitCode).toBe(1);
      expect(stderrText()).toContain(`--channel spec cannot be used: no working tree in the slot is a checkout of ${FAKE_REPO}`);
    });

    it("refuses an id a /muggle <id> <n> reply could not name", async () => {
      await decisionPostCommand(postFlags({ id: "2fix-ci" }), deps);
      expect(pullRequest.postedBodies).toEqual([]);
      expect(process.exitCode).toBe(1);
      expect(stderrText()).toContain("--id must match");
    });

    it("refuses --fallback-reason with no spec decision to replace, and an unknown --channel", async () => {
      await decisionPostCommand(postFlags({ channel: "pr", fallbackReason: "push rejected" }), deps);
      await decisionPostCommand(postFlags({ fallbackReason: "push rejected" }), deps);
      await decisionPostCommand(postFlags({ channel: "slack" }), deps);
      expect(pullRequest.postedBodies).toEqual([]);
      expect(process.exitCode).toBe(1);
      expect(stderrText()).toContain("--fallback-reason replaces a spec decision; none is recorded for e2e-repair");
      expect(stderrText()).toContain("--fallback-reason needs --channel");
      expect(stderrText()).toContain("--channel must be one of chat, im, pr, spec");
    });

    it("read reads the spec block at the PR head", async () => {
      recordSpecDocument();
      await decisionPostCommand(postFlags(), deps);
      pullRequest.headFiles[SPEC_PATH] = worktreeSpecText();
      stdoutSpy.mockClear();
      await decisionReadCommand(readFlags, deps);
      pullRequest.headFiles[SPEC_PATH] = worktreeSpecText().replace("- [ ] 1.", "- [x] 1.").replace("- [ ] 2.", "- [x] 2.");
      await decisionReadCommand(readFlags, deps);
      pullRequest.headFiles[SPEC_PATH] = worktreeSpecText().replace("- [ ] 1.", "- [x] 1.");
      await decisionReadCommand(readFlags, deps);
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

    it("read settles a spec decision from a /muggle <id> <n> reply on the PR, never from a bare one", async () => {
      recordSpecDocument();
      await decisionPostCommand(postFlags(), deps);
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
      await decisionReadCommand(readFlags, deps);
      replyFrom(1003, "/muggle e2e-repair 2", "OWNER");
      await decisionReadCommand(readFlags, deps);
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

    it("keeps a spec decision open, exiting 0, when its file cannot be read at the head or comes back cut short", async () => {
      recordSpecDocument();
      await decisionPostCommand(postFlags(), deps);
      pullRequest.headFiles[SPEC_PATH] = worktreeSpecText().replace("- [ ] 1.", "- [x] 1.");
      stdoutSpy.mockClear();
      nowEpochSeconds = NOW_EPOCH_SECONDS + 24 * 3600;
      pullRequest.isBlobTruncated = true;
      await decisionReadCommand(readFlags, deps);
      pullRequest.isBlobTruncated = false;
      pullRequest.isFileReadRefused = true;
      await decisionReadCommand(readFlags, deps);
      pullRequest.isHeadRefRefused = true;
      await decisionReadCommand(readFlags, deps);
      const openLine = "DECISION id=e2e-repair state=open choice=none blocks=e2e-decision channel=spec";
      expect(stdoutLines()).toEqual([openLine, openLine, openLine]);
      expect(stderrText()).toContain(`could not read ${SPEC_PATH} at the head of ${PR_KEY}; decision e2e-repair stays open`);
      expect(stderrText()).toContain(`could not read the head branch of ${PR_KEY}; its spec decisions stay open`);
      expect(process.exitCode).toBeUndefined();
      expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"].state).toBe(DecisionState.Open);
    });

    it("settles a spec decision whose file is gone from the head from a /muggle <id> <n> reply, or its due default", async () => {
      recordSpecDocument();
      await decisionPostCommand(postFlags(), deps);
      await decisionPostCommand(postFlags({ id: "waits-for-default", default: "1" }), deps);
      delete pullRequest.headFiles[SPEC_PATH];
      pullRequest.comments.push({
        id: 1001,
        body: "/muggle e2e-repair 1",
        created_at: "2026-12-01T11:00:00Z",
        author_association: "OWNER",
        user: { login: "owner", type: "User" },
      });
      stdoutSpy.mockClear();
      await decisionReadCommand(readFlags, deps);
      nowEpochSeconds = NOW_EPOCH_SECONDS + 24 * 3600;
      await decisionReadCommand(readFlags, deps);
      expect(stdoutLines()).toEqual([
        "DECISION id=e2e-repair state=answered choice=1 blocks=e2e-decision channel=spec",
        "DECISION id=waits-for-default state=open choice=none blocks=e2e-decision channel=spec",
        "DECISION id=e2e-repair state=answered choice=1 blocks=e2e-decision channel=spec",
        "DECISION id=waits-for-default state=defaulted choice=1 blocks=e2e-decision channel=spec",
      ]);
      expect(stderrText()).toContain(`${SPEC_PATH} is not on the head of ${PR_KEY}; decision e2e-repair is read from its replies and its default only`);
      expect(process.exitCode).toBeUndefined();
    });

    it("dispatches what one read settled even when another decision in it could not be", async () => {
      recordSpecDocument();
      await decisionPostCommand(postFlags(), deps);
      await decisionPostCommand(postFlags({ id: "pr-question", channel: "pr" }), deps);
      pullRequest.headFiles[SPEC_PATH] = worktreeSpecText().replace("- [ ] 1.", "- [x] 1.");
      pullRequest.comments.push({ id: 1001, body: "/muggle 2", author_association: "OWNER", user: { login: "owner" } });
      pullRequest.isPostRefused = true;
      rmSync(workingTreePath, { recursive: true, force: true });
      stdoutSpy.mockClear();
      await decisionReadCommand(readFlags, deps);
      expect(stdoutLines()).toEqual([
        "DECISION id=e2e-repair state=answered choice=1 blocks=e2e-decision channel=spec",
        "DECISION id=pr-question state=open choice=none blocks=e2e-decision channel=pr",
      ]);
      expect(stderrText()).toContain(`could not mark decision e2e-repair settled in ${SPEC_PATH}`);
      expect(stderrText()).toContain("could not post the receipt for decision pr-question");
      expect(process.exitCode).toBeUndefined();
    });

    it("reads the spec block at the head commit, so a merged PR's deleted branch keeps the owner's tick", async () => {
      recordSpecDocument();
      await decisionPostCommand(postFlags(), deps);
      pullRequest.headFiles[SPEC_PATH] = worktreeSpecText().replace("- [ ] 2.", "- [x] 2.");
      pullRequest.isHeadBranchDeleted = true;
      stdoutSpy.mockClear();
      await decisionReadCommand(readFlags, deps);
      expect(stdoutLines()).toEqual(["DECISION id=e2e-repair state=answered choice=2 blocks=e2e-decision channel=spec"]);
      expect(process.exitCode).toBeUndefined();
    });

    it("--channel chat in an unattended run falls back to the document, noted, and asks in chat when attended", async () => {
      recordSpecDocument();
      environment.CI = "true";
      await decisionPostCommand(postFlags({ channel: "chat" }), deps);
      delete environment.CI;
      await decisionPostCommand(postFlags({ id: "attended", channel: "chat" }), deps);
      expect(stdoutLines()).toEqual([`${specPostedLine} fallback-from=chat`, "DECISION-CHAT id=attended", ...CHAT_QUESTION_LINES]);
      expect(worktreeSpecText()).toContain("_Asked here because no one can answer in chat during this run._");
      expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"]).toMatchObject({
        channel: DecisionChannel.SpecDocument,
        fallbackFrom: DecisionChannel.Chat,
      });
    });

    it("writes into the slot's working tree on the PR's repo and branch, read the guardrails' way", async () => {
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
      await decisionPostCommand(postFlags(), deps);
      expect(stdoutLines()).toEqual([specPostedLine]);
      expect(worktreeSpecText()).toContain("<!-- muggle-decision:v1 id=e2e-repair slot=fix-login -->");
    });

    it("posts on the PR, noted, when no working tree in the slot is on the PR's repo and branch", async () => {
      const otherRepoTree = createFakeCheckout("acme/api");
      recordSpecDocument({ isAtHead: true, workingTreeLines: [`- Working tree: ${otherRepoTree}`] });
      await decisionPostCommand(postFlags(), deps);
      const reason = `no working tree in the slot is a checkout of ${FAKE_REPO} on \`${FAKE_HEAD_REF}\``;
      expect(stdoutLines()).toEqual([`DECISION-POSTED id=e2e-repair channel=pr comment=1000 url=${COMMENT_URL} fallback-from=spec`]);
      expect(pullRequest.postedBodies[0]).toContain(`_Asked here because ${reason}._`);
      expect(worktreeSpecText()).toBe(SPEC_TEXT);
    });

    it("refuses to post when the head branch or the spec file cannot be read, rather than reading it as absent", async () => {
      recordSpecDocument();
      pullRequest.isHeadRefRefused = true;
      await decisionPostCommand(postFlags(), deps);
      pullRequest.isHeadRefRefused = false;
      pullRequest.isFileReadRefused = true;
      await decisionPostCommand(postFlags(), deps);
      expect(stdoutLines()).toEqual([]);
      expect(pullRequest.postedBodies).toEqual([]);
      expect(existsSync(join(slotPath, "last_seen.json"))).toBe(false);
      expect(process.exitCode).toBe(1);
      expect(stderrText()).toContain(`could not read the head branch of ${PR_KEY}; nothing was posted`);
      expect(stderrText()).toContain(`could not read ${SPEC_PATH} at the head of ${PR_KEY}; nothing was posted`);
    });

    it("a record without channel reads as pr", async () => {
      writeFileSync(
        join(slotPath, "last_seen.json"),
        JSON.stringify({
          [PR_KEY]: { decisions: { "e2e-repair": { state: "answered", commentId: 900, question: "q", options: ["a"], choice: 1, blocks: "fix-ci" } } },
        }),
      );
      await decisionReadCommand(readFlags, deps);
      expect(stdoutLines()).toEqual(["DECISION id=e2e-repair state=answered choice=1 blocks=fix-ci channel=pr"]);
      expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"]).toMatchObject({
        channel: DecisionChannel.PullRequest,
        documentPath: null,
        fallbackFrom: null,
        fallbackReason: null,
      });
    });
  });

  describe("im", () => {
    const imPostedLine = `DECISION-POSTED id=e2e-repair channel=im url=${SLACK_PERMALINK}`;
    const recordProjectLines = (projectLines: string[], extraLines: string[] = []): void => {
      writeFileSync(
        join(slotPath, "state.md"),
        ["# Session state", "", "## Pre-flight answers", "", "- Muggle Test projects:", ...projectLines, ...extraLines, ""].join("\n"),
      );
    };
    const resolvedProjectLine = `  - web @ local → Acme Web (${PROJECT_ID}) [http://localhost:3000] — routing note`;

    beforeEach(() => {
      preferences[PreferenceKey.DecisionChannel] = "im";
    });

    it("im with a resolved project posts to Slack and records channel im with the permalink", async () => {
      recordProjectLines([resolvedProjectLine]);
      await decisionPostCommand(postFlags(), deps);
      expect(stdoutLines()).toEqual([imPostedLine]);
      expect(slackPosts).toEqual([
        {
          projectId: PROJECT_ID,
          decisionId: "e2e-repair",
          slot: "fix-login",
          question: "Two E2E cases still fail. Proceed how?",
          options: ["Repair again", "Ship with [E2E FAILING]"],
          defaultIndex: 1,
          blocks: "e2e-decision",
          defaultAppliesAt: "2026-12-02T10:00:00.000Z",
        },
      ]);
      expect(pullRequest.postedBodies).toEqual([]);
      expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"]).toEqual({
        state: DecisionState.Open,
        question: "Two E2E cases still fail. Proceed how?",
        options: ["Repair again", "Ship with [E2E FAILING]"],
        defaultOption: 2,
        defaultAfterEpochSeconds: NOW_EPOCH_SECONDS + 24 * 3600,
        commentId: 0,
        choice: null,
        choiceText: null,
        answeredBy: null,
        answeredAtEpochSeconds: null,
        blocks: "e2e-decision",
        channel: DecisionChannel.Im,
        documentPath: null,
        fallbackFrom: null,
        fallbackReason: null,
        slackDecisionId: SLACK_DECISION_ID,
        projectId: PROJECT_ID,
        permalink: SLACK_PERMALINK,
      });
    });

    it("tells Slack the default waits for an answer when no deadline is set", async () => {
      recordProjectLines([resolvedProjectLine]);
      await decisionPostCommand(postFlags({ defaultAfter: undefined }), deps);
      expect(slackPosts[0].defaultAppliesAt).toBe("(no automatic default — this waits for you)");
    });

    it("im with no resolved project falls back to the document: \"no Muggle project is resolved for this change\"", async () => {
      recordProjectLines(["  - uncovered @ local → open: no candidate"]);
      await decisionPostCommand(postFlags(), deps);
      expect(slackPosts).toEqual([]);
      expect(stdoutLines()).toEqual([`DECISION-POSTED id=e2e-repair channel=pr comment=1000 url=${COMMENT_URL} fallback-from=im`]);
      expect(pullRequest.postedBodies[0]).toContain("_Asked here because no Muggle project is resolved for this change._");
      expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"]).toMatchObject({
        channel: DecisionChannel.PullRequest,
        fallbackFrom: DecisionChannel.Im,
        fallbackReason: "no Muggle project is resolved for this change",
      });
    });

    it("a refused Slack post falls back to the spec document with Slack's reason", async () => {
      recordSpecDocument();
      writeFileSync(
        join(slotPath, "state.md"),
        `${readFileSync(join(slotPath, "state.md"), "utf-8")}- Muggle Test projects:\n${resolvedProjectLine}\n`,
      );
      slackPostResult = { posted: false, reason: "the project has no Slack connection" };
      await decisionPostCommand(postFlags(), deps);
      expect(slackPosts).toHaveLength(1);
      expect(stdoutLines()).toEqual([`DECISION-POSTED id=e2e-repair channel=spec doc=${SPEC_PATH} push=required fallback-from=im`]);
      expect(worktreeSpecText()).toContain("_Asked here because the project has no Slack connection._");
      expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"]).toMatchObject({
        channel: DecisionChannel.SpecDocument,
        fallbackFrom: DecisionChannel.Im,
        fallbackReason: "the project has no Slack connection",
      });
    });

    it("a decision with no default is not sent to Slack, which needs one", async () => {
      recordProjectLines([resolvedProjectLine]);
      await decisionPostCommand(postFlags({ default: undefined, defaultAfter: undefined }), deps);
      expect(slackPosts).toEqual([]);
      expect(stdoutLines()).toEqual([`DECISION-POSTED id=e2e-repair channel=pr comment=1000 url=${COMMENT_URL} fallback-from=im`]);
      expect(pullRequest.postedBodies[0]).toContain("_Asked here because a Slack decision needs a default option._");
    });

    it("a decision already recorded is returned as posted and not sent to Slack again", async () => {
      recordProjectLines([resolvedProjectLine]);
      await decisionPostCommand(postFlags(), deps);
      await decisionPostCommand(postFlags({ question: "Reworded?" }), deps);
      expect(slackPosts).toHaveLength(1);
      expect(stdoutLines()).toEqual([imPostedLine, imPostedLine]);
    });

    // The tick reads every stderr line under exit 0 as a decision the read could not settle, and the upstream client
    // logs each request it makes to stderr through the shared logger.
    it("a post and a read that reach prompt-service write nothing to stderr", async () => {
      recordProjectLines([resolvedProjectLine]);
      const loggedLines: string[] = [];
      const capturedTransport = new winston.transports.Stream({
        stream: new Writable({
          write: (chunk, _encoding, done) => {
            loggedLines.push(String(chunk));
            done();
          },
        }),
      });
      getLogger().add(capturedTransport);
      const logUpstreamCall = (): void => {
        getLogger().info("Upstream request", { method: "POST", path: "/v1/protected/muggle-test/projects" });
        getLogger().info("Upstream response", { statusCode: 200 });
      };
      deps.postSlackDecision = async () => {
        logUpstreamCall();
        return slackPostResult;
      };
      deps.readSlackDecision = async () => {
        logUpstreamCall();
        return slackReadResult;
      };
      await decisionPostCommand(postFlags(), deps);
      await decisionReadCommand(readFlags, deps);
      getLogger().remove(capturedTransport);
      expect(stdoutLines()).toEqual([imPostedLine, "DECISION id=e2e-repair state=open choice=none blocks=e2e-decision channel=im"]);
      expect(stderrText()).toBe("");
      expect(loggedLines).toEqual([]);
    });

    it("--channel im posts to Slack whatever the preference", async () => {
      preferences[PreferenceKey.DecisionChannel] = "document";
      recordProjectLines([resolvedProjectLine]);
      await decisionPostCommand(postFlags({ channel: "im" }), deps);
      expect(stdoutLines()).toEqual([imPostedLine]);
    });

    describe("read", () => {
      const imOpenLine = "DECISION id=e2e-repair state=open choice=none blocks=e2e-decision channel=im";
      const ownerReply = (id: number, body: string, createdAt: string): void => {
        pullRequest.comments.push({
          id: id,
          body: body,
          created_at: createdAt,
          author_association: "OWNER",
          user: { login: "owner", type: "User" },
        });
      };

      beforeEach(async () => {
        recordProjectLines([resolvedProjectLine]);
        await decisionPostCommand(postFlags(), deps);
        stdoutSpy.mockClear();
      });

      it("read maps a Slack choice to the decision's answered choice, recording the Slack user", async () => {
        await decisionReadCommand(readFlags, deps);
        slackReadResult = slackAnswered({ choiceIndex: 0 });
        await decisionReadCommand(readFlags, deps);
        expect(slackReads).toEqual([
          { projectId: PROJECT_ID, slackDecisionId: SLACK_DECISION_ID },
          { projectId: PROJECT_ID, slackDecisionId: SLACK_DECISION_ID },
        ]);
        expect(stdoutLines()).toEqual([imOpenLine, "DECISION id=e2e-repair state=answered choice=1 blocks=e2e-decision channel=im"]);
        expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"]).toMatchObject({
          state: DecisionState.Answered,
          choice: 1,
          choiceText: "Repair again",
          answeredBy: "ada",
          answeredAtEpochSeconds: SLACK_ANSWERED_AT_MS / 1000,
          channel: DecisionChannel.Im,
          slackDecisionId: SLACK_DECISION_ID,
        });
        expect(pullRequest.postedBodies).toEqual([]);
      });

      it("read maps otherText to an other answer", async () => {
        slackReadResult = slackAnswered({ otherText: "try staging" });
        await decisionReadCommand(readFlags, deps);
        expect(stdoutLines()).toEqual(["DECISION id=e2e-repair state=answered choice=other blocks=e2e-decision channel=im"]);
        expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"]).toMatchObject({
          state: DecisionState.Answered,
          choice: null,
          choiceText: "try staging",
          answeredBy: "ada",
        });
      });

      it("read reports an unreachable prompt-service as open with the error and exits 0", async () => {
        slackReadResult = { status: SlackDecisionReadStatus.Unreadable, decision: null, reason: "Upstream connection error: ECONNREFUSED" };
        nowEpochSeconds = NOW_EPOCH_SECONDS + 24 * 3600;
        await decisionReadCommand(readFlags, deps);
        expect(stdoutLines()).toEqual([imOpenLine]);
        expect(stderrText()).toContain(
          "could not read the Slack decision of e2e-repair: Upstream connection error: ECONNREFUSED; it stays open",
        );
        expect(process.exitCode).toBeUndefined();
        expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"].state).toBe(DecisionState.Open);
      });

      it("read keeps an im decision prompt-service does not hold open, naming why, and never defaults it", async () => {
        slackReadResult = { status: SlackDecisionReadStatus.NotFound, decision: null, reason: null };
        nowEpochSeconds = NOW_EPOCH_SECONDS + 24 * 3600;
        await decisionReadCommand(readFlags, deps);
        expect(stdoutLines()).toEqual([imOpenLine]);
        expect(stderrText()).toContain(`prompt-service holds no Slack decision ${SLACK_DECISION_ID} for e2e-repair; it stays open`);
        expect(process.exitCode).toBeUndefined();
        expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"]).toMatchObject({
          state: DecisionState.Open,
          slackDecisionId: SLACK_DECISION_ID,
        });
      });

      it("takes the default after its deadline while Slack holds no answer, and marks the Slack message", async () => {
        nowEpochSeconds = NOW_EPOCH_SECONDS + 24 * 3600;
        await decisionReadCommand(readFlags, deps);
        expect(stdoutLines()).toEqual(["DECISION id=e2e-repair state=defaulted choice=2 blocks=e2e-decision channel=im"]);
        expect(slackSettles).toEqual([
          {
            projectId: PROJECT_ID,
            slackDecisionId: SLACK_DECISION_ID,
            settlement: { choiceIndex: 1, otherText: null, settledBy: SlackDecisionSettledBy.Default },
          },
        ]);
        expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"]).toMatchObject({ state: DecisionState.Defaulted, choice: 2 });
        expect(stderrText()).toBe("");
      });

      it("keeps an open im decision short of its deadline open, telling Slack nothing", async () => {
        nowEpochSeconds = NOW_EPOCH_SECONDS + 24 * 3600 - 1;
        await decisionReadCommand(readFlags, deps);
        expect(stdoutLines()).toEqual([imOpenLine]);
        expect(slackSettles).toEqual([]);
        expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"].state).toBe(DecisionState.Open);
      });

      it("takes Slack's answer when Slack answered first, as the default would have applied", async () => {
        nowEpochSeconds = NOW_EPOCH_SECONDS + 24 * 3600;
        slackSettleResult = {
          status: SlackDecisionSettleStatus.AlreadyAnswered,
          answer: { choiceIndex: 0, otherText: null, slackUserId: "U01", slackUserName: "ada", answeredAt: SLACK_ANSWERED_AT_MS },
          reason: null,
        };
        await decisionReadCommand(readFlags, deps);
        expect(stdoutLines()).toEqual(["DECISION id=e2e-repair state=answered choice=1 blocks=e2e-decision channel=im"]);
        expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"]).toMatchObject({
          state: DecisionState.Answered,
          choice: 1,
          answeredBy: "ada",
          answeredAtEpochSeconds: SLACK_ANSWERED_AT_MS / 1000,
        });
      });

      it("settles anyway, warning and exiting 0, when the Slack message cannot be marked", async () => {
        nowEpochSeconds = NOW_EPOCH_SECONDS + 24 * 3600;
        slackSettleResult = { status: SlackDecisionSettleStatus.Failed, answer: null, reason: "Upstream connection error: ECONNREFUSED" };
        await decisionReadCommand(readFlags, deps);
        expect(stdoutLines()).toEqual(["DECISION id=e2e-repair state=defaulted choice=2 blocks=e2e-decision channel=im"]);
        expect(stderrText()).toContain(
          "decision e2e-repair is settled, but its Slack message could not be marked answered: Upstream connection error: ECONNREFUSED",
        );
        expect(process.exitCode).toBeUndefined();
        expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"].state).toBe(DecisionState.Defaulted);
      });

      it("keeps the decision open when Slack answered first with an answer it cannot read", async () => {
        nowEpochSeconds = NOW_EPOCH_SECONDS + 24 * 3600;
        slackSettleResult = { status: SlackDecisionSettleStatus.AlreadyAnswered, answer: null, reason: "unrecognisable" };
        await decisionReadCommand(readFlags, deps);
        expect(stdoutLines()).toEqual([imOpenLine]);
        expect(stderrText()).toContain("decision e2e-repair was answered in Slack first, but its answer could not be read; it stays open");
        expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"].state).toBe(DecisionState.Open);
      });

      it("an id-qualified /muggle <id> <n> on the PR answers an IM decision", async () => {
        ownerReply(1001, "/muggle 1", "2026-12-01T11:00:00Z");
        await decisionReadCommand(readFlags, deps);
        ownerReply(1002, "/muggle e2e-repair 2", "2026-12-01T11:05:00Z");
        await decisionReadCommand(readFlags, deps);
        expect(stdoutLines()).toEqual([imOpenLine, "DECISION id=e2e-repair state=answered choice=2 blocks=e2e-decision channel=im"]);
        expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"]).toMatchObject({
          state: DecisionState.Answered,
          choice: 2,
          answeredBy: "owner",
          channel: DecisionChannel.Im,
        });
        expect(pullRequest.postedBodies).toEqual([]);
        expect(slackSettles).toEqual([
          {
            projectId: PROJECT_ID,
            slackDecisionId: SLACK_DECISION_ID,
            settlement: { choiceIndex: 1, otherText: null, settledBy: SlackDecisionSettledBy.PullRequestReply },
          },
        ]);
      });

      it("tells Slack a free-text reply on the PR as its text", async () => {
        ownerReply(1001, "/muggle e2e-repair other: try staging", "2026-12-01T11:00:00Z");
        await decisionReadCommand(readFlags, deps);
        expect(slackSettles[0].settlement).toEqual({
          choiceIndex: null,
          otherText: "try staging",
          settledBy: SlackDecisionSettledBy.PullRequestReply,
        });
      });

      it("a Slack click and a PR reply between two reads: the earlier one wins, and Slack is told only when it lost", async () => {
        ownerReply(1001, "/muggle e2e-repair 2", "2026-12-01T11:00:30Z");
        slackReadResult = slackAnswered({ choiceIndex: 0, answeredAt: Date.parse("2026-12-01T11:00:00Z") });
        await decisionReadCommand(readFlags, deps);
        expect(stdoutLines()).toEqual(["DECISION id=e2e-repair state=answered choice=1 blocks=e2e-decision channel=im"]);
        expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"]).toMatchObject({ choice: 1, answeredBy: "ada" });
        expect(slackSettles).toEqual([]);
      });

      it("a PR reply before a Slack click it did not reach first: Slack's recorded answer stands, as its message shows", async () => {
        ownerReply(1001, "/muggle e2e-repair 2", "2026-12-01T10:59:30Z");
        const slackFirst = { choiceIndex: 0, otherText: null, slackUserId: "U01", slackUserName: "ada", answeredAt: SLACK_ANSWERED_AT_MS };
        slackReadResult = slackAnswered(slackFirst);
        slackSettleResult = { status: SlackDecisionSettleStatus.AlreadyAnswered, answer: slackFirst, reason: null };
        await decisionReadCommand(readFlags, deps);
        expect(slackSettles).toHaveLength(1);
        expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"]).toMatchObject({ choice: 1, answeredBy: "ada" });
      });

      it("a read naming the Slack decision leaves the PR's other decisions unread and unreceipted", async () => {
        await decisionPostCommand(postFlags({ id: "fix-ci-4f1c2e9", channel: "pr" }), deps);
        ownerReply(1001, "/muggle fix-ci-4f1c2e9 1", "2026-12-01T11:00:00Z");
        nowEpochSeconds = NOW_EPOCH_SECONDS + 24 * 3600;
        stdoutSpy.mockClear();
        await decisionReadCommand({ ...readFlags, id: "e2e-repair" }, deps);
        expect(stdoutLines()).toEqual(["DECISION id=e2e-repair state=defaulted choice=2 blocks=e2e-decision channel=im"]);
        expect(pullRequest.postedBodies).toHaveLength(1);
        expect(readDecisionRecords(slotPath, PR_KEY)["fix-ci-4f1c2e9"].state).toBe(DecisionState.Open);
      });

      it("the first answer read stands: a later one in the other channel does not re-answer", async () => {
        ownerReply(1001, "/muggle e2e-repair 2", "2026-12-01T11:05:00Z");
        await decisionReadCommand(readFlags, deps);
        slackReadResult = slackAnswered({ choiceIndex: 0, answeredAt: Date.parse("2026-12-01T11:10:00Z") });
        await decisionReadCommand(readFlags, deps);
        expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"]).toMatchObject({ choice: 2, answeredBy: "owner" });
        expect(slackReads).toHaveLength(1);
      });
    });
  });
});
