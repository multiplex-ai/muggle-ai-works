import { readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { decisionPostCommand, decisionReadCommand } from "../../cli/decision.js";
import type { DecisionPostFlags } from "../../cli/decision-types.js";
import { readDecisionRecords } from "../../pr-decision/decisionStore.js";
import { DecisionState, type DecisionDeps } from "../../pr-decision/types.js";
import {
  createFakePullRequest,
  createSlotDirectory,
  fakeGhRunner,
  FAKE_PR_NUMBER,
  FAKE_REPO,
  type FakePullRequest,
} from "./fakeGithub.js";

const PR_KEY = `${FAKE_REPO}#${FAKE_PR_NUMBER}`;
const NOW_EPOCH_SECONDS = Date.parse("2026-12-01T10:00:00Z") / 1000;

describe("muggle decision", () => {
  let pullRequest: FakePullRequest;
  let slotPath: string;
  let deps: DecisionDeps;
  let nowEpochSeconds: number;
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
    deps = { runGh: fakeGhRunner(pullRequest), nowEpochSeconds: () => nowEpochSeconds };
    stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    process.exitCode = undefined;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.exitCode = undefined;
  });

  describe("post", () => {
    it("posts the comment, records it open, and prints DECISION-POSTED", () => {
      writeFileSync(join(slotPath, "last_seen.json"), JSON.stringify({ [PR_KEY]: { forward_stages_in_flight: true } }));
      decisionPostCommand(postFlags(), deps);
      expect(stdoutLines()).toEqual([
        `DECISION-POSTED id=e2e-repair comment=1000 url=https://github.com/${FAKE_REPO}/pull/${FAKE_PR_NUMBER}#issuecomment-1000`,
      ]);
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
      });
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
      expect(stdoutLines()).toEqual(["DECISION id=e2e-repair state=open choice=none blocks=e2e-decision"]);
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
        "DECISION id=e2e-repair state=answered choice=1 blocks=e2e-decision",
        "DECISION id=e2e-repair state=answered choice=1 blocks=e2e-decision",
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
      expect(stdoutLines()).toEqual(["DECISION id=e2e-repair state=answered choice=other blocks=e2e-decision"]);
      expect(pullRequest.postedBodies[1]).toContain("Decision e2e-repair: chose other — try staging. Resuming.");
    });

    it("takes the default after its deadline", () => {
      nowEpochSeconds = NOW_EPOCH_SECONDS + 24 * 3600;
      decisionReadCommand(readFlags, deps);
      expect(stdoutLines()).toEqual(["DECISION id=e2e-repair state=defaulted choice=2 blocks=e2e-decision"]);
    });

    it("keeps a decision open when its receipt cannot be posted, so the next read retries", () => {
      pullRequest.comments.push({ id: 1001, body: "/muggle 2", author_association: "OWNER", user: { login: "owner" } });
      pullRequest.isPostRefused = true;
      decisionReadCommand(readFlags, deps);
      expect(stdoutLines()).toEqual(["DECISION id=e2e-repair state=open choice=none blocks=e2e-decision"]);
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
});
