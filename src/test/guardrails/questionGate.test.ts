import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { describe, expect, it } from "vitest";
import { MAX_QUESTION_GATE_BLOCKS } from "../../guardrails/constants.js";
import { findActiveMuggleSlots, slotWorkingTrees } from "../../guardrails/muggleSlotActivity.js";
import { closingMessageOffersNextOptions } from "../../guardrails/prTerminal.js";
import {
  closingMessageEndsOnQuestion,
  decisionCommentIdsPostedThisTurn,
  hasOpenDecisionAmong,
  hasOpenImDecisionAmong,
  hasOpenSpecDecisionAmong,
  imDecisionIdsPostedThisTurn,
  isChatDecisionThisTurn,
  isDecisionCarriedThisTurn,
  questionGateDecision,
  specDecisionsPostedThisTurn,
} from "../../guardrails/questionGate.js";
import { QuestionGateAction } from "../../guardrails/types.js";

const SESSION_ID = "session-a";
const NOW_MS = Date.parse("2026-12-01T12:00:00Z");

function createSessionsDir(): string {
  return mkdtempSync(join(tmpdir(), "question-gate-"));
}

function writeSlot(sessionsDir: string, slug: string, slotFiles: Record<string, string>): string {
  const slotPath = join(sessionsDir, slug);
  mkdirSync(join(slotPath, "iterations"), { recursive: true });
  for (const [fileName, contents] of Object.entries(slotFiles)) writeFileSync(join(slotPath, fileName), contents);
  return slotPath;
}

const ownedBy = (sessionId: string): string => JSON.stringify({ session_id: sessionId, claimed_at: "2026-12-01T00:00:00Z" });
const prsWith = (state: string): string => JSON.stringify([{ url: "https://github.com/o/r/pull/7", state: state }]);

describe("findActiveMuggleSlots", () => {
  it("finds a slot the session owns with an open PR", () => {
    const sessionsDir = createSessionsDir();
    const slotPath = writeSlot(sessionsDir, "fix-login", { "owner.json": ownedBy(SESSION_ID), "prs.json": prsWith("open") });
    expect(findActiveMuggleSlots(SESSION_ID, undefined, NOW_MS, sessionsDir)).toEqual([slotPath]);
  });

  it("finds none for another session's slot, a merged PR, a finalized slot or a stopped one", () => {
    const sessionsDir = createSessionsDir();
    writeSlot(sessionsDir, "foreign", { "owner.json": ownedBy("other"), "prs.json": prsWith("open") });
    writeSlot(sessionsDir, "merged", { "owner.json": ownedBy(SESSION_ID), "prs.json": prsWith("merged"), "state.md": "Stage 8 done" });
    writeSlot(sessionsDir, "finalized", { "owner.json": ownedBy(SESSION_ID), "prs.json": prsWith("open"), "result.md": "# Result\n\n**Final state:** merged\n" });
    writeSlot(sessionsDir, "parked.stopped", { "owner.json": ownedBy(SESSION_ID), "prs.json": prsWith("open") });
    expect(findActiveMuggleSlots(SESSION_ID, undefined, NOW_MS, sessionsDir)).toEqual([]);
  });

  it("finds a forward cycle before Stage 8 whose working tree holds the cwd", () => {
    const sessionsDir = createSessionsDir();
    const worktree = join(sessionsDir, "repo", ".claude", "worktrees", "fix-login");
    const slotPath = writeSlot(sessionsDir, "fix-login", { "state.md": `# Session\n\n- Working tree: ${worktree}\n` });
    writeFileSync(join(slotPath, "iterations", "001.md"), "Stage 3 done — build clean\n");
    expect(findActiveMuggleSlots("", join(worktree, "src"), Date.now(), sessionsDir)).toEqual([slotPath]);
    expect(findActiveMuggleSlots("", join(sessionsDir, "elsewhere"), Date.now(), sessionsDir)).toEqual([]);
  });

  it("drops a forward cycle once Stage 8 is marked, or once it has gone untouched past the window", () => {
    const sessionsDir = createSessionsDir();
    const worktree = join(sessionsDir, "wt");
    const handedOff = writeSlot(sessionsDir, "handed-off", { "state.md": `- Worktree: ${worktree}\n` });
    writeFileSync(join(handedOff, "iterations", "001.md"), "Stage 8 done — watcher armed\n");
    expect(findActiveMuggleSlots("", worktree, Date.now(), sessionsDir)).toEqual([]);

    const abandoned = writeSlot(createSessionsDir(), "abandoned", { "state.md": `- Worktree: ${worktree}\n` });
    const longAgo = new Date(Date.now() - 3 * 24 * 60 * 60_000);
    utimesSync(join(abandoned, "state.md"), longAgo, longAgo);
    expect(findActiveMuggleSlots("", worktree, Date.now(), join(abandoned, ".."))).toEqual([]);
  });

  it("reads the working trees state.md names, in either spelling", () => {
    expect(
      slotWorkingTrees("- Working tree: C:\\repo\\wt\n- Worktree: /home/me/wt (from origin/main)\n- Worktree: yes, per autoUseWorktree"),
    ).toEqual(["C:\\repo\\wt", "/home/me/wt"]);
  });

  it("reads a backticked working tree without its quotes", () => {
    expect(slotWorkingTrees("- **Working tree:** `C:\\wt` (branch x)\n- Worktree: `/home/me/wt`")).toEqual(["C:\\wt", "/home/me/wt"]);
  });

  it("owns nothing when the sessions dir is missing", () => {
    expect(findActiveMuggleSlots(SESSION_ID, "/x", NOW_MS, join(createSessionsDir(), "absent"))).toEqual([]);
  });
});

describe("closingMessageEndsOnQuestion", () => {
  it("catches a closing question or a needs-input line", () => {
    expect(closingMessageEndsOnQuestion("Done with the rebase.\n\nShould I merge it?")).toBe(true);
    expect(closingMessageEndsOnQuestion("Report.\n**Which option do you want?**\n\n")).toBe(true);
    expect(closingMessageEndsOnQuestion("Report.\nNeeds input: the staging URL")).toBe(true);
  });

  it("lets a report through, even one that asks something mid-way", () => {
    expect(closingMessageEndsOnQuestion("Why did CI fail? A flaky test. Re-ran it; green now.")).toBe(false);
    expect(closingMessageEndsOnQuestion("")).toBe(false);
  });
});

describe("decisionCommentIdsPostedThisTurn", () => {
  const entry = (record: unknown): string => JSON.stringify(record);
  const prompt = entry({ type: "user", message: { content: "go" } });
  const postedResult = entry({
    type: "user",
    toolUseResult: {},
    message: { content: [{ type: "tool_result", content: "DECISION-POSTED id=e2e comment=4242 url=https://x" }] },
  });

  it("reads the comment ids posted since the turn opened", () => {
    expect(decisionCommentIdsPostedThisTurn([prompt, postedResult, ""].join("\n"))).toEqual([4242]);
  });

  it("reads a post that names its pr channel", () => {
    const channelResult = postedResult.replace("id=e2e comment=4242", "id=e2e channel=pr comment=4242 url=https://x fallback-from=spec");
    expect(decisionCommentIdsPostedThisTurn([prompt, channelResult].join("\n"))).toEqual([4242]);
  });

  it("ignores a post from an earlier turn", () => {
    expect(decisionCommentIdsPostedThisTurn([postedResult, prompt].join("\n"))).toEqual([]);
  });
});

describe("decisions posted this turn beyond PR comments", () => {
  const entry = (record: unknown): string => JSON.stringify(record);
  const prompt = entry({ type: "user", message: { content: "go" } });
  const toolResult = (content: string): string =>
    entry({ type: "user", toolUseResult: {}, message: { content: [{ type: "tool_result", content: content }] } });
  const specResult = toolResult("DECISION-POSTED id=e2e channel=spec doc=docs/x.md push=required fallback-from=chat");
  const chatResult = toolResult("DECISION-CHAT id=e2e");

  it("reads the spec-document decisions and a chat decision posted since the turn opened", () => {
    expect(specDecisionsPostedThisTurn([prompt, specResult].join("\n"))).toEqual([{ decisionId: "e2e", documentPath: "docs/x.md" }]);
    expect(specDecisionsPostedThisTurn([specResult, prompt].join("\n"))).toEqual([]);
    expect(decisionCommentIdsPostedThisTurn([prompt, specResult].join("\n"))).toEqual([]);
    expect(isChatDecisionThisTurn([prompt, chatResult].join("\n"))).toBe(true);
    expect(isChatDecisionThisTurn([chatResult, prompt].join("\n"))).toBe(false);
  });

  it("reads a DECISION-CHAT line followed by the rendered question as one tool result, and nothing the question quotes", () => {
    const renderedQuestionResult = toolResult(
      [
        "DECISION-CHAT id=e2e-repair",
        "Ask the owner now in this session with the question tool, then act on the answer; nothing is posted on the PR.",
        "**Two E2E cases still fail. Proceed how?**",
        "",
        "- [ ] 1. Repair again",
        "- [ ] 2. Ship with [E2E FAILING]",
        "",
        "Blocks: e2e-decision",
        "Default: 2 — Ship with [E2E FAILING] (taken automatically after 2026-12-02T10:00:00.000Z)",
      ].join("\n"),
    );
    const questionOnly = toolResult("**Which one?**\n- [ ] 1. a");
    expect(isChatDecisionThisTurn([prompt, renderedQuestionResult].join("\n"))).toBe(true);
    expect(isChatDecisionThisTurn([renderedQuestionResult, prompt].join("\n"))).toBe(false);
    expect(isChatDecisionThisTurn([prompt, questionOnly].join("\n"))).toBe(false);
    expect(specDecisionsPostedThisTurn([prompt, renderedQuestionResult].join("\n"))).toEqual([]);
    expect(decisionCommentIdsPostedThisTurn([prompt, renderedQuestionResult].join("\n"))).toEqual([]);
  });

  it("reads a spec document path with spaces, and a tool result given as text parts", () => {
    const spacedResult = entry({
      type: "user",
      toolUseResult: {},
      message: {
        content: [
          { type: "tool_result", content: [{ type: "text", text: "DECISION-POSTED id=e2e channel=spec doc=docs/fix login.md push=required\r\n" }] },
        ],
      },
    });
    expect(specDecisionsPostedThisTurn([prompt, spacedResult].join("\n"))).toEqual([{ decisionId: "e2e", documentPath: "docs/fix login.md" }]);
  });

  it("never takes a DECISION-CHAT the turn read from the rule file, quoted inside a line, or wrote itself", () => {
    const ruleLines = ["- `DECISION-POSTED id=<id> channel=spec doc=<path> push=required`", "- `DECISION-CHAT id=<id>`"];
    const readRuleFile = toolResult(ruleLines.map((line, index) => `    ${index + 17}\t${line}`).join("\n"));
    const catRuleFile = toolResult(ruleLines.join("\n"));
    const quotedExample = toolResult("When `post` prints DECISION-CHAT id=e2e-repair, ask in chat.");
    const assistantProse = entry({ type: "assistant", message: { content: [{ type: "text", text: "DECISION-CHAT id=e2e" }] } });
    for (const turnEntry of [readRuleFile, catRuleFile, quotedExample, assistantProse]) {
      expect(isChatDecisionThisTurn([prompt, turnEntry].join("\n"))).toBe(false);
      expect(specDecisionsPostedThisTurn([prompt, turnEntry].join("\n"))).toEqual([]);
    }
  });

  it("matches an open spec decision by its id and document, and lets a chat decision carry the question only while chat is open", () => {
    const decisions = {
      e2e: { state: "open", commentId: 0, question: "q", options: ["a"], blocks: "fix-ci", channel: "spec", documentPath: "docs/x.md" },
      done: { state: "answered", commentId: 0, question: "q", options: ["a"], blocks: "fix-ci", channel: "spec", documentPath: "docs/x.md" },
    };
    const slotPath = writeSlot(createSessionsDir(), "s", { "last_seen.json": JSON.stringify({ "o/r#7": { decisions: decisions } }) });
    expect(hasOpenSpecDecisionAmong([slotPath], [{ decisionId: "e2e", documentPath: "docs/x.md" }])).toBe(true);
    expect(hasOpenSpecDecisionAmong([slotPath], [{ decisionId: "e2e", documentPath: "docs/other.md" }])).toBe(false);
    expect(hasOpenSpecDecisionAmong([slotPath], [{ decisionId: "done", documentPath: "docs/x.md" }])).toBe(false);
    expect(isDecisionCarriedThisTurn([slotPath], [prompt, specResult].join("\n"), false)).toBe(true);
    expect(isDecisionCarriedThisTurn([], [prompt, chatResult].join("\n"), true)).toBe(true);
    expect(isDecisionCarriedThisTurn([], [prompt, chatResult].join("\n"), false)).toBe(false);
    expect(isDecisionCarriedThisTurn([slotPath], prompt, true)).toBe(false);
  });

  it("lets an open Slack decision posted this turn carry the question, as a pr or spec one does", () => {
    const imResult = toolResult("DECISION-POSTED id=im-q channel=im url=https://acme.slack.com/archives/C01/p1");
    const linklessImResult = toolResult("DECISION-POSTED id=im-q channel=im url=");
    const decisions = {
      "im-q": { state: "open", commentId: 0, question: "q", options: ["a"], blocks: "fix-ci", channel: "im", slackDecisionId: "sd-1" },
      "im-done": { state: "answered", commentId: 0, question: "q", options: ["a"], blocks: "fix-ci", channel: "im", slackDecisionId: "sd-2" },
    };
    const slotPath = writeSlot(createSessionsDir(), "s", { "last_seen.json": JSON.stringify({ "o/r#7": { decisions: decisions } }) });
    expect(imDecisionIdsPostedThisTurn([prompt, imResult].join("\n"))).toEqual(["im-q"]);
    expect(imDecisionIdsPostedThisTurn([prompt, linklessImResult].join("\n"))).toEqual(["im-q"]);
    expect(imDecisionIdsPostedThisTurn([imResult, prompt].join("\n"))).toEqual([]);
    expect(imDecisionIdsPostedThisTurn([prompt, toolResult("- `DECISION-POSTED id=<id> channel=im url=<permalink>`")].join("\n"))).toEqual([]);
    expect(hasOpenImDecisionAmong([slotPath], ["im-q"])).toBe(true);
    expect(hasOpenImDecisionAmong([slotPath], ["im-done"])).toBe(false);
    expect(isDecisionCarriedThisTurn([slotPath], [prompt, imResult].join("\n"), false)).toBe(true);
    expect(isDecisionCarriedThisTurn([slotPath], [prompt, imResult.replace("im-q", "im-done")].join("\n"), false)).toBe(false);
  });
});

describe("hasOpenDecisionAmong", () => {
  it("matches an open decision by its comment id only", () => {
    const sessionsDir = createSessionsDir();
    const decisions = {
      open: { state: "open", commentId: 4242, question: "q", options: ["a"], blocks: "fix-ci" },
      answered: { state: "answered", commentId: 5151, question: "q", options: ["a"], blocks: "fix-ci" },
    };
    const slotPath = writeSlot(sessionsDir, "s", { "last_seen.json": JSON.stringify({ "o/r#7": { decisions: decisions } }) });
    expect(hasOpenDecisionAmong([slotPath], [4242])).toBe(true);
    expect(hasOpenDecisionAmong([slotPath], [5151])).toBe(false);
    expect(hasOpenDecisionAmong([slotPath], [])).toBe(false);
  });
});

describe("questionGateDecision", () => {
  const asking = { isSlotActive: true, isChatQuestionBarred: false, isQuestionEnding: true, isDecisionPostedThisTurn: false };
  const base = { sessionId: SESSION_ID, prsHandled: [] };

  it("blocks a closing question while a slot is active, escalating the count", () => {
    expect(questionGateDecision(base, asking)).toEqual({ action: QuestionGateAction.Block, blockCount: 1 });
    expect(questionGateDecision({ ...base, questionGateBlockCount: 1 }, asking).blockCount).toBe(2);
  });

  it("blocks a closing question under chatQuestions=never with no slot active", () => {
    const barredByPreference = { ...asking, isSlotActive: false, isChatQuestionBarred: true };
    expect(questionGateDecision(base, barredByPreference)).toEqual({ action: QuestionGateAction.Block, blockCount: 1 });
  });

  it("allows the turn with no slot, no question, or a decision posted this turn, and resets the count", () => {
    const counted = { ...base, questionGateBlockCount: 2 };
    for (const evidence of [
      { ...asking, isSlotActive: false },
      { ...asking, isQuestionEnding: false },
      { ...asking, isDecisionPostedThisTurn: true },
    ]) {
      expect(questionGateDecision(counted, evidence)).toEqual({ action: QuestionGateAction.None, blockCount: 0 });
    }
  });

  it("releases once the budget is spent", () => {
    const spent = { ...base, questionGateBlockCount: MAX_QUESTION_GATE_BLOCKS };
    expect(questionGateDecision(spent, asking).action).toBe(QuestionGateAction.Release);
  });
});

describe("closingMessageOffersNextOptions", () => {
  it("accepts a numbered list of options without a question", () => {
    expect(closingMessageOffersNextOptions("#7 merged. Next:\n1. Cut the release\n2. Start the queued work")).toBe(true);
    expect(closingMessageOffersNextOptions("#7 merged. Next: which one?")).toBe(true);
  });

  it("rejects a bare report", () => {
    expect(closingMessageOffersNextOptions("#7 merged.\n1. Cleaned up the worktree.")).toBe(false);
    expect(closingMessageOffersNextOptions(undefined)).toBe(false);
  });
});
