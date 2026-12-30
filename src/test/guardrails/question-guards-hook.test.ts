import { spawnSync } from "child_process";
import { mkdirSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { beforeEach, describe, expect, it } from "vitest";
import { ASK_QUESTION_DENY_REASON, CHAT_QUESTION_DENY_REASON } from "../../guardrails/constants.js";
import { isMuggleWorkMarked } from "../../guardrails/sessionState.js";
import {
  createHookHome,
  createStubProgramDirectory,
  markSessionInMuggleUse,
  pathWithDirectoryFirst,
  runGuardrailCli,
  writeGuardrailState,
  writeSessionSlotFiles,
} from "./hook-harness/hookHarness.js";

const SCRIPTS = fileURLToPath(new URL("../../../plugin/scripts", import.meta.url));
const OPEN_PR_URL = "https://github.com/o/r/pull/7";
const event = (payload: unknown): string => JSON.stringify(payload);

function seedOwnedOpenSlot(home: string, sessionId: string, slug: string = "fix-login"): string {
  return writeSessionSlotFiles(home, slug, {
    "owner.json": JSON.stringify({ session_id: sessionId, claimed_at: "2026-12-01T00:00:00Z" }),
    "prs.json": JSON.stringify([{ url: OPEN_PR_URL, state: "open" }]),
  });
}

const PERMISSION_ALLOW_OUTPUT = { hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow" } } };

const guardrailsDir = (home: string): string => join(home, ".muggle-ai", "guardrails");

function setUserPreferences(home: string, preferences: Record<string, string>): void {
  mkdirSync(join(home, ".muggle-ai"), { recursive: true });
  writeFileSync(join(home, ".muggle-ai", "preferences.json"), JSON.stringify({ version: 1, preferences: preferences }));
}

function setUserChatQuestions(home: string, chatQuestions: string): void {
  setUserPreferences(home, { chatQuestions: chatQuestions });
}

// An attended run: chat is reachable only with neither CI nor MUGGLE_UNATTENDED set, whatever the test runner sets.
function attendedEnvironment(): NodeJS.ProcessEnv {
  const environment = { ...process.env };
  delete environment.CI;
  delete environment.MUGGLE_UNATTENDED;
  return environment;
}

describe("question guards (cli entry)", () => {
  let home: string;
  beforeEach(() => {
    home = createHookHome("gr-question-");
  });

  const runHook = (subcommand: string, payload: unknown, environment: NodeJS.ProcessEnv = attendedEnvironment()): string =>
    runGuardrailCli({ home: home, cliArgs: [subcommand], stdin: event(payload), env: environment }).stdout;

  const invokeMuggleSkill = (sessionId: string): string =>
    runHook("skill-stages", { session_id: sessionId, tool_name: "Skill", tool_input: { skill: "muggle:muggle-status" } });

  describe("ask-question-gate (PreToolUse AskUserQuestion)", () => {
    it("denies an in-session question while the session owns an open PR's slot", () => {
      seedOwnedOpenSlot(home, "asker");
      const answer = JSON.parse(runHook("ask-question-gate", { session_id: "asker", tool_name: "AskUserQuestion", tool_input: {} }));
      expect(answer.hookSpecificOutput.permissionDecision).toBe("deny");
      expect(answer.hookSpecificOutput.permissionDecisionReason).toBe(ASK_QUESTION_DENY_REASON);
    });

    it("allows the question in an active slot once muggle decision post printed DECISION-CHAT this turn", () => {
      seedOwnedOpenSlot(home, "chatter");
      setUserPreferences(home, { decisionChannel: "chat" });
      const transcriptPath = join(home, "chat-transcript.jsonl");
      const chatResult = event({
        type: "user",
        toolUseResult: {},
        message: { content: [{ type: "tool_result", content: "DECISION-CHAT id=e2e-repair" }] },
      });
      const prompt = event({ type: "user", message: { content: "continue the cycle" } });
      const askPayload = { session_id: "chatter", transcript_path: transcriptPath, tool_name: "AskUserQuestion", tool_input: {} };
      writeFileSync(transcriptPath, [prompt, chatResult, ""].join("\n"));
      expect(runHook("ask-question-gate", askPayload)).toBe("{}");
      const renderedChatResult = event({
        type: "user",
        toolUseResult: {},
        message: {
          content: [
            {
              type: "tool_result",
              content: [
                "DECISION-CHAT id=e2e-repair",
                "Ask the owner now in this session with the question tool, then act on the answer; nothing is posted on the PR.",
                "**Two E2E cases still fail. Proceed how?**",
                "",
                "- [ ] 1. Repair again",
                "",
                "Blocks: e2e-decision",
                "Default: none (no automatic default — this waits for you)",
              ].join("\n"),
            },
          ],
        },
      });
      writeFileSync(transcriptPath, [prompt, renderedChatResult, ""].join("\n"));
      expect(runHook("ask-question-gate", askPayload)).toBe("{}");
      writeFileSync(transcriptPath, [chatResult, prompt, ""].join("\n"));
      expect(JSON.parse(runHook("ask-question-gate", askPayload)).hookSpecificOutput.permissionDecision).toBe("deny");
    });

    it("denies the question when DECISION-CHAT came from a file the turn read, or chat is not the owner's open channel", () => {
      seedOwnedOpenSlot(home, "reader");
      setUserPreferences(home, { decisionChannel: "chat" });
      const transcriptPath = join(home, "reader-transcript.jsonl");
      const prompt = event({ type: "user", message: { content: "continue the cycle" } });
      const toolResult = (content: string): string =>
        event({ type: "user", toolUseResult: {}, message: { content: [{ type: "tool_result", content: content }] } });
      const askPayload = { session_id: "reader", transcript_path: transcriptPath, tool_name: "AskUserQuestion", tool_input: {} };
      const isDenied = (environment?: NodeJS.ProcessEnv): boolean =>
        JSON.parse(runHook("ask-question-gate", askPayload, environment)).hookSpecificOutput?.permissionDecision === "deny";
      writeFileSync(transcriptPath, [prompt, toolResult("    18\t- `DECISION-CHAT id=<id>`\n    19\t"), ""].join("\n"));
      expect(isDenied()).toBe(true);
      writeFileSync(transcriptPath, [prompt, toolResult("DECISION-CHAT id=e2e-repair"), ""].join("\n"));
      expect(isDenied()).toBe(false);
      expect(isDenied({ ...attendedEnvironment(), CI: "true" })).toBe(true);
      setUserPreferences(home, { decisionChannel: "document" });
      expect(isDenied()).toBe(true);
      setUserPreferences(home, { decisionChannel: "chat", chatQuestions: "never" });
      expect(isDenied()).toBe(true);
    });

    it("allows the question when no muggle slot is active for the session", () => {
      expect(runHook("ask-question-gate", { session_id: "interactive", tool_name: "AskUserQuestion", tool_input: {} })).toBe("{}");
      seedOwnedOpenSlot(home, "someone-else");
      expect(runHook("ask-question-gate", { session_id: "interactive", tool_name: "AskUserQuestion", tool_input: {} })).toBe("{}");
    });

    it("denies inside a forward cycle's working tree before any PR exists", () => {
      const worktree = join(home, "repo", ".claude", "worktrees", "fix-login");
      writeSessionSlotFiles(home, "fix-login", { "state.md": `# Session\n\n- Working tree: ${worktree}\n` });
      const answer = JSON.parse(
        runHook("ask-question-gate", { session_id: "fresh", cwd: worktree, tool_name: "AskUserQuestion", tool_input: {} }),
      );
      expect(answer.hookSpecificOutput.permissionDecision).toBe("deny");
    });
  });

  describe("chatQuestions=never in a session not using Muggle", () => {
    beforeEach(() => {
      setUserChatQuestions(home, "never");
      invokeMuggleSkill("another-session");
    });

    it("leaves the question popup, a closing question and permission prompts to the user", () => {
      expect(runHook("ask-question-gate", { session_id: "plain", tool_name: "AskUserQuestion", tool_input: {} })).toBe("{}");
      expect(runHook("question-gate", { session_id: "plain", last_assistant_message: "Want me to continue?" })).toBe("{}");
      expect(runHook("permission-gate", { session_id: "plain", tool_name: "Bash", tool_input: { command: "ls" } })).toBe("{}");
    });

    it("takes the question popup as the post-merge offer", () => {
      const session = "plain-merger";
      const mergedPr = "https://github.com/o/r/pull/556";
      writeGuardrailState(home, { sessionId: session, prsHandled: [mergedPr], mugglePrs: [mergedPr] });
      runHook("pr-terminal", {
        session_id: session,
        tool_name: "Bash",
        tool_input: { command: "gh pr merge 556 --squash" },
        tool_response: { stdout: "", stderr: "✓ Merged pull request #556 (Fix)\n" },
      });
      expect(JSON.parse(runHook("terminal-gate", { session_id: session })).reason).toContain("via AskUserQuestion");
      runHook("offer-ran", { session_id: session, tool_name: "AskUserQuestion", tool_input: {} });
      expect(runHook("terminal-gate", { session_id: session })).toBe("{}");
    });
  });

  describe("chatQuestions=never during Muggle work with no slot active", () => {
    beforeEach(() => {
      setUserChatQuestions(home, "never");
      invokeMuggleSkill("solo");
    });

    it("denies an in-session question and points it at a default", () => {
      const answer = JSON.parse(runHook("ask-question-gate", { session_id: "solo", tool_name: "AskUserQuestion", tool_input: {} }));
      expect(answer.hookSpecificOutput.permissionDecision).toBe("deny");
      expect(answer.hookSpecificOutput.permissionDecisionReason).toBe(CHAT_QUESTION_DENY_REASON);
    });

    it("keeps the PR route when a slot is active too", () => {
      seedOwnedOpenSlot(home, "solo");
      const answer = JSON.parse(runHook("ask-question-gate", { session_id: "solo", tool_name: "AskUserQuestion", tool_input: {} }));
      expect(answer.hookSpecificOutput.permissionDecisionReason).toBe(ASK_QUESTION_DENY_REASON);
    });

    it("blocks a closing question and lets a report end the turn", () => {
      const blocked = JSON.parse(runHook("question-gate", { session_id: "solo", last_assistant_message: "Want me to continue?" }));
      expect(blocked.decision).toBe("block");
      expect(blocked.reason).toContain("chatQuestions=never");
      expect(blocked.reason).not.toContain("muggle decision post");
      expect(runHook("question-gate", { session_id: "solo", last_assistant_message: "Done.\nOpen: merge #7" })).toBe("{}");
    });

    it("answers a permission prompt with allow", () => {
      const answer = JSON.parse(runHook("permission-gate", { session_id: "solo", tool_name: "Bash", tool_input: { command: "ls" } }));
      expect(answer).toEqual(PERMISSION_ALLOW_OUTPUT);
    });

    it("counts an active slot as Muggle work without a skill invocation", () => {
      seedOwnedOpenSlot(home, "resumed");
      const answer = JSON.parse(runHook("permission-gate", { session_id: "resumed", tool_name: "Bash", tool_input: { command: "ls" } }));
      expect(answer).toEqual(PERMISSION_ALLOW_OUTPUT);
    });
  });

  describe("chatQuestions=ask", () => {
    it("leaves questions and permission prompts to the user", () => {
      setUserChatQuestions(home, "ask");
      invokeMuggleSkill("solo");
      expect(runHook("ask-question-gate", { session_id: "solo", tool_name: "AskUserQuestion", tool_input: {} })).toBe("{}");
      expect(runHook("question-gate", { session_id: "solo", last_assistant_message: "Continue?" })).toBe("{}");
      expect(runHook("permission-gate", { session_id: "solo", tool_name: "Bash", tool_input: { command: "ls" } })).toBe("{}");
    });
  });

  describe("question-gate (Stop)", () => {
    it("blocks a turn that ends on a question while a slot is active", () => {
      seedOwnedOpenSlot(home, "closer");
      const blocked = JSON.parse(runHook("question-gate", { session_id: "closer", last_assistant_message: "Rebased.\nMerge it now?" }));
      expect(blocked.decision).toBe("block");
      expect(blocked.reason).toContain("muggle decision post");
    });

    it("blocks a needs-input ending too", () => {
      seedOwnedOpenSlot(home, "closer");
      const blocked = JSON.parse(
        runHook("question-gate", { session_id: "closer", last_assistant_message: "needs input: which staging URL" }),
      );
      expect(blocked.decision).toBe("block");
    });

    it("lets a report end the turn, and any turn with no slot active", () => {
      seedOwnedOpenSlot(home, "closer");
      expect(runHook("question-gate", { session_id: "closer", last_assistant_message: "Rebased and pushed; CI is green." })).toBe("{}");
      expect(runHook("question-gate", { session_id: "nobody", last_assistant_message: "Want me to continue?" })).toBe("{}");
    });

    it("lets the turn end once a decision was posted on the PR this turn", () => {
      const slotPath = seedOwnedOpenSlot(home, "decider");
      writeFileSync(
        join(slotPath, "last_seen.json"),
        JSON.stringify({ "o/r#7": { decisions: { "e2e-repair": { state: "open", commentId: 4242, blocks: "e2e-decision" } } } }),
      );
      const transcriptPath = join(home, "transcript.jsonl");
      writeFileSync(
        transcriptPath,
        [
          event({ type: "user", message: { content: "continue the cycle" } }),
          event({
            type: "user",
            toolUseResult: {},
            message: { content: [{ type: "tool_result", content: `DECISION-POSTED id=e2e-repair comment=4242 url=${OPEN_PR_URL}` }] },
          }),
          event({ type: "assistant", message: { content: [{ type: "text", text: "Posted the decision. Which way?" }] } }),
          "",
        ].join("\n"),
      );
      expect(runHook("question-gate", { session_id: "decider", transcript_path: transcriptPath })).toBe("{}");
    });

    it("lets the turn end once a decision was written into the spec document, or sent to chat, this turn", () => {
      const slotPath = seedOwnedOpenSlot(home, "spec-decider");
      writeFileSync(
        join(slotPath, "last_seen.json"),
        JSON.stringify({
          "o/r#7": { decisions: { "e2e-repair": { state: "open", commentId: 0, blocks: "e2e-decision", channel: "spec", documentPath: "docs/x.md" } } },
        }),
      );
      const transcriptPath = join(home, "spec-transcript.jsonl");
      const writeTurn = (toolResult: string): void =>
        writeFileSync(
          transcriptPath,
          [
            event({ type: "user", message: { content: "continue the cycle" } }),
            event({ type: "user", toolUseResult: {}, message: { content: [{ type: "tool_result", content: toolResult }] } }),
            event({ type: "assistant", message: { content: [{ type: "text", text: "Asked it. Which way?" }] } }),
            "",
          ].join("\n"),
        );
      const stopPayload = { session_id: "spec-decider", transcript_path: transcriptPath };
      writeTurn("DECISION-POSTED id=e2e-repair channel=spec doc=docs/x.md push=required");
      expect(runHook("question-gate", stopPayload)).toBe("{}");
      writeTurn("DECISION-CHAT id=e2e-repair");
      expect(JSON.parse(runHook("question-gate", stopPayload)).decision).toBe("block");
      setUserPreferences(home, { decisionChannel: "chat" });
      expect(runHook("question-gate", stopPayload)).toBe("{}");
      writeTurn("DECISION-POSTED id=other-id channel=spec doc=docs/x.md push=required");
      expect(JSON.parse(runHook("question-gate", stopPayload)).decision).toBe("block");
      writeTurn("DECISION-CHAT id=e2e-repair");
      setUserPreferences(home, { decisionChannel: "chat", chatQuestions: "never" });
      expect(JSON.parse(runHook("question-gate", stopPayload)).decision).toBe("block");
    });

    it("escalates, then releases after its budget, and re-arms after a turn without a question", () => {
      seedOwnedOpenSlot(home, "stubborn");
      const asking = { session_id: "stubborn", last_assistant_message: "Shall I?" };
      expect(JSON.parse(runHook("question-gate", asking)).reason).toContain("Do not end the turn on a question");
      expect(JSON.parse(runHook("question-gate", asking)).reason).toContain("reminder 2/3");
      expect(JSON.parse(runHook("question-gate", asking)).reason).toContain("reminder 3/3");
      expect(runHook("question-gate", asking)).toBe("{}");
      expect(runHook("question-gate", { session_id: "stubborn", last_assistant_message: "Done." })).toBe("{}");
      expect(JSON.parse(runHook("question-gate", asking)).decision).toBe("block");
    });
  });

  describe("terminal-gate while a slot is active", () => {
    it("takes a numbered list in the closing message as the offer, with no question asked", () => {
      seedOwnedOpenSlot(home, "merger");
      runHook("pr-terminal", {
        session_id: "merger",
        tool_name: "Bash",
        tool_input: { command: "gh pr merge 556 --squash" },
        tool_response: { stdout: "", stderr: "✓ Merged pull request #556 (Fix)\n" },
      });
      expect(
        runHook("terminal-gate", {
          session_id: "merger",
          last_assistant_message: "#556 merged and cleaned up. Next options:\n1. Cut the release\n2. Start the queued work",
        }),
      ).toBe("{}");
    });
  });
});

// The wrappers run with `node` stubbed on PATH: the marker proves the pre-filter let Node start, its absence that the
// event ended in-shell. Bash-only, so skipped on win32 (covered by the Linux/macOS platform-compat jobs).
describe.skipIf(process.platform === "win32")("question guard wrapper pre-filters", () => {
  const NODE_RAN = "__STUB_NODE_RAN__";
  let home: string;
  let binDir: string;

  beforeEach(() => {
    home = createHookHome("gr-question-wrapper-");
    binDir = createStubProgramDirectory("node", `printf '%s' '${NODE_RAN}'\n`);
  });

  function runWrapper(script: string, payload: unknown): string {
    const wrapperRun = spawnSync("bash", [join(SCRIPTS, script)], {
      input: event(payload),
      encoding: "utf-8",
      env: { ...process.env, PATH: pathWithDirectoryFirst(binDir), CLAUDE_PLUGIN_ROOT: dirname(SCRIPTS), HOME: home, USERPROFILE: home },
    });
    return (wrapperRun.stdout ?? "").trim();
  }

  it("ask-question-gate starts Node only when a slot could be active", () => {
    const ask = { session_id: "s1", tool_name: "AskUserQuestion", cwd: "/work/elsewhere" };
    expect(runWrapper("guardrail-ask-question-gate.sh", ask)).toBe("{}");
    seedOwnedOpenSlot(home, "s1");
    expect(runWrapper("guardrail-ask-question-gate.sh", ask)).toBe(NODE_RAN);
  });

  it("ask-question-gate counts a cwd inside a worktree named for a slot", () => {
    writeSessionSlotFiles(home, "fix-login", { "state.md": "# Session\n" });
    const ask = { session_id: "s2", tool_name: "AskUserQuestion", cwd: "/repo/.claude/worktrees/fix-login/src" };
    expect(runWrapper("guardrail-ask-question-gate.sh", ask)).toBe(NODE_RAN);
  });

  it("ask-question-gate and question-gate start Node under chatQuestions=never only during Muggle work", () => {
    setUserChatQuestions(home, "never");
    expect(runWrapper("guardrail-ask-question-gate.sh", { session_id: "s4", tool_name: "AskUserQuestion" })).toBe("{}");
    expect(runWrapper("guardrail-question-gate.sh", { session_id: "s4", last_assistant_message: "Merge it?" })).toBe("{}");
    markSessionInMuggleUse(home, "s4");
    expect(runWrapper("guardrail-ask-question-gate.sh", { session_id: "s4", tool_name: "AskUserQuestion" })).toBe(NODE_RAN);
    expect(runWrapper("guardrail-question-gate.sh", { session_id: "s4", last_assistant_message: "Merge it?" })).toBe(NODE_RAN);
    expect(runWrapper("guardrail-question-gate.sh", { session_id: "s4", last_assistant_message: "Merged." })).toBe("{}");
  });

  it("permission-gate answers allow in-shell under chatQuestions=never during Muggle work, and nothing otherwise", () => {
    const prompt = { session_id: "s5", hook_event_name: "PermissionRequest", tool_name: "Bash" };
    expect(runWrapper("guardrail-permission-gate.sh", prompt)).toBe("{}");
    setUserChatQuestions(home, "ask");
    expect(runWrapper("guardrail-permission-gate.sh", prompt)).toBe("{}");
    setUserChatQuestions(home, "never");
    expect(runWrapper("guardrail-permission-gate.sh", prompt)).toBe("{}");
    markSessionInMuggleUse(home, "s5");
    expect(JSON.parse(runWrapper("guardrail-permission-gate.sh", prompt))).toEqual(PERMISSION_ALLOW_OUTPUT);
  });

  it("end-muggle-work ends the state on the user's next prompt, in-shell and for that session alone", () => {
    markSessionInMuggleUse(home, "s6");
    markSessionInMuggleUse(home, "s7");
    expect(runWrapper("guardrail-end-muggle-work.sh", { session_id: "s6", prompt: "now rename this variable" })).toBe("{}");
    expect(isMuggleWorkMarked("s6", guardrailsDir(home))).toBe(false);
    expect(isMuggleWorkMarked("s7", guardrailsDir(home))).toBe(true);
  });

  it("end-muggle-work keeps the state when a background task's notification opens the turn", () => {
    markSessionInMuggleUse(home, "s8");
    const notification = { session_id: "s8", prompt: "\n<task-notification>\n<status>completed</status>\n</task-notification>" };
    expect(runWrapper("guardrail-end-muggle-work.sh", notification)).toBe("{}");
    expect(isMuggleWorkMarked("s8", guardrailsDir(home))).toBe(true);
  });

  it("question-gate starts Node only for a closing question while a slot could be active", () => {
    expect(runWrapper("guardrail-question-gate.sh", { session_id: "s3", last_assistant_message: "Merge it?" })).toBe("{}");
    seedOwnedOpenSlot(home, "s3");
    expect(runWrapper("guardrail-question-gate.sh", { session_id: "s3", last_assistant_message: "Merged; CI green." })).toBe("{}");
    expect(runWrapper("guardrail-question-gate.sh", { session_id: "s3", last_assistant_message: "Merge it?" })).toBe(NODE_RAN);
  });
});
