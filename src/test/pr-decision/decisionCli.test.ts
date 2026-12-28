import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { dirname, join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { decisionPostCommand, decisionReadCommand } from "../../cli/decision.js";
import type { DecisionPostFlags } from "../../cli/decision-types.js";
import { PreferenceKey } from "../../../packages/mcps/src/shared/preferences-types.js";
import { readDecisionRecords } from "../../pr-decision/decisionStore.js";
import { DecisionChannel, DecisionState, type DecisionDeps } from "../../pr-decision/types.js";
import {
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
    workingTreePath = mkdtempSync(join(tmpdir(), "pr-decision-tree-"));
    deps = {
      runGh: fakeGhRunner(pullRequest),
      nowEpochSeconds: () => nowEpochSeconds,
      readPreference: (preferenceKey) => preferences[preferenceKey],
      environment: environment,
    };
    stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    process.exitCode = undefined;
  });

  const recordSpecDocument = (options: { isAtHead: boolean } = { isAtHead: true }): void => {
    writeFileSync(
      join(slotPath, "state.md"),
      `# Session state\n\n## Pre-flight answers\n\n- Task: fix login\n- Spec document: ${SPEC_PATH}\n- Working tree: ${workingTreePath}\n`,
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
      expect(process.exitCode).toBe(1);
      expect(readDecisionRecords(slotPath, PR_KEY)["e2e-repair"].state).toBe(DecisionState.Open);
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

    it("asks in chat when the owner chose chat and someone is there, writing no record", () => {
      preferences[PreferenceKey.DecisionChannel] = "chat";
      decisionPostCommand(postFlags(), deps);
      expect(stdoutLines()).toEqual(["DECISION-CHAT id=e2e-repair"]);
      expect(pullRequest.postedBodies).toEqual([]);
      expect(existsSync(join(slotPath, "last_seen.json"))).toBe(false);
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

    it("keeps a spec decision open when its file cannot be read at the head", () => {
      recordSpecDocument();
      decisionPostCommand(postFlags(), deps);
      delete pullRequest.headFiles[SPEC_PATH];
      stdoutSpy.mockClear();
      nowEpochSeconds = NOW_EPOCH_SECONDS + 24 * 3600;
      decisionReadCommand(readFlags, deps);
      expect(stdoutLines()).toEqual(["DECISION id=e2e-repair state=open choice=none blocks=e2e-decision channel=spec"]);
      expect(stderrText()).toContain(`could not read ${SPEC_PATH} at the head of ${PR_KEY}`);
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
