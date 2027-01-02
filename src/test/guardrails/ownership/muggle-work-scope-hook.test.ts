import { mkdirSync, writeFileSync } from "fs";
import { join } from "path";
import { beforeEach, describe, expect, it } from "vitest";
import {
  completeOnboarding,
  resolveBlanketPreferences,
} from "../../../../packages/mcps/src/shared/onboarding/onboarding-service.js";
import { DEFAULT_PREFERENCES } from "../../../../packages/mcps/src/shared/preferences-constants.js";
import { removeSeededDefaults } from "../../../../packages/mcps/src/shared/preferences-service.js";
import { OnboardingBlanketChoice } from "../../../../packages/mcps/src/shared/onboarding/onboarding-types.js";
import { readState } from "../../../guardrails/sessionState.js";
import { ProviderPrState, type GuardrailState } from "../../../guardrails/types.js";
import { PLUGIN_ROOT } from "../footprint/constants.js";
import {
  createHookHome,
  runGuardrailCli,
  writeSessionSlotFiles,
  writeWatchPrStateScan,
} from "../hook-harness/hookHarness.js";

const SESSION = "scope-session";
const PR_URL = "https://github.com/acme/web/pull/7";
const CYCLE_BRANCH = "users/me/fix-login";
const HAND_WRITTEN_REPORT = 'gh pr comment 7 --body "## E2E acceptance results: 3 passed, 1 failed"';
const FALSE_LOGIN_CLAIM = "The magic link login can't be tested end to end in e2e.";

describe("which work each guardrail hook acts on", () => {
  let home: string;
  let ordinaryTree: string;
  let cycleTree: string;

  function createCheckout(name: string, branch: string): string {
    const checkout = join(home, name);
    mkdirSync(join(checkout, ".git"), { recursive: true });
    writeFileSync(join(checkout, ".git", "HEAD"), `ref: refs/heads/${branch}\n`);
    writeFileSync(join(checkout, ".git", "config"), '[remote "origin"]\n\turl = https://github.com/acme/web.git\n');
    return checkout;
  }

  beforeEach(() => {
    home = createHookHome("gr-scope-");
    ordinaryTree = createCheckout("ordinary", "hand-made");
    cycleTree = createCheckout("cycle", CYCLE_BRANCH);
  });

  const sessionState = (): GuardrailState => readState(SESSION, join(home, ".muggle-ai", "guardrails"));

  function runHook(subcommand: string, payload: Record<string, unknown>): string {
    return runGuardrailCli({
      home: home,
      cliArgs: [subcommand],
      stdin: JSON.stringify({ session_id: SESSION, cwd: ordinaryTree, ...payload }),
      env: { ...process.env, CLAUDE_PLUGIN_ROOT: PLUGIN_ROOT },
    }).stdout;
  }

  function setUserPreferences(preferences: Record<string, string>): void {
    mkdirSync(join(home, ".muggle-ai"), { recursive: true });
    writeFileSync(join(home, ".muggle-ai", "preferences.json"), JSON.stringify({ version: 1, preferences: preferences }));
  }

  // Claude Code runs guardrail-end-muggle-work.sh on the prompt, which empties the marker in-shell.
  function userTypesUnrelatedPrompt(): void {
    writeFileSync(join(home, ".muggle-ai", "guardrails", `${SESSION}.muggle-work.json`), "");
  }

  const invokeSkill = (skill: string, skillArguments?: string): string =>
    runHook("skill-stages", { tool_name: "Skill", tool_input: { skill: skill, args: skillArguments } });

  const shellCall = (command: string, stdout: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    tool_name: "Bash",
    tool_input: { command: command },
    tool_response: { stdout: stdout, stderr: "" },
    ...extra,
  });

  const openPr = (command: string = "gh pr create --fill", extra: Record<string, unknown> = {}): string =>
    runHook("pr-opened", shellCall(command, `${PR_URL}\n`, extra));
  const passUnitTests = (command: string = "pnpm test", extra: Record<string, unknown> = {}): string =>
    runHook("record-tests", shellCall(command, "Tests  18 passed", extra));
  const mergePr = (mergedPr: string = "acme/web#7"): string =>
    runHook("pr-terminal", shellCall("gh pr merge 7 --squash", `✓ Merged pull request ${mergedPr} (Fix login)`));
  const endTurn = (gate: string, closingMessage: string = "Done."): string =>
    runHook(gate, { hook_event_name: "Stop", last_assistant_message: closingMessage });
  const readForwardEntryStage = (): string =>
    runHook("record-stage-read", {
      tool_name: "Read",
      tool_input: { file_path: join(PLUGIN_ROOT, "skills", "do", "pre-flight.md") },
      tool_response: { type: "text" },
    });
  const reportPrOpen = (): void => writeWatchPrStateScan(home, SESSION, { [PR_URL]: ProviderPrState.Open });

  describe("a session that never invokes Muggle", () => {
    it("ends the turn after an ordinary build prompt with no PR, though the routing advice was given", () => {
      expect(runHook("build-router", { prompt: "implement the export button" })).toContain("autoRouteBuildToMuggleDo");
      expect(endTurn("build-followthrough-gate")).toBe("{}");
    });

    it("passes unit tests, opens a PR and merges it without a word", () => {
      passUnitTests();
      expect(endTurn("e2e-gate")).toBe("{}");
      expect(openPr()).toBe("{}");
      reportPrOpen();
      for (const gate of ["e2e-gate", "watch-gate", "walkthrough-gate", "build-followthrough-gate"]) {
        expect(endTurn(gate), gate).toBe("{}");
      }
      expect(mergePr()).toBe("{}");
      expect(endTurn("terminal-gate")).toBe("{}");
    });

    it("may post its own test report and say a login cannot be tested", () => {
      expect(runHook("report-gate", { tool_name: "Bash", tool_input: { command: HAND_WRITTEN_REPORT } })).toBe("{}");
      expect(endTurn("capability-claim-gate", FALSE_LOGIN_CLAIM)).toBe("{}");
    });

    it("is still refused a draft PR and a thread resolve", () => {
      const refusalOf = (gate: string, command: string): string =>
        runHook(gate, { tool_name: "Bash", tool_input: { command: command } });
      expect(refusalOf("draft-pr-gate", "gh pr create --draft --fill")).toContain('"deny"');
      expect(refusalOf("resolve-gate", "gh api graphql -f query='mutation { resolveReviewThread }'")).toContain('"deny"');
    });
  });

  describe("the user's own preferences", () => {
    it("autoE2ETest=always extends only the E2E hold", () => {
      setUserPreferences({ autoE2ETest: "always" });
      passUnitTests();
      expect(openPr()).toBe("{}");
      reportPrOpen();
      expect(endTurn("e2e-gate")).toContain('"block"');
      expect(endTurn("watch-gate")).toBe("{}");
    });

    it("autoWatchPR=always extends only the watch request and hold", () => {
      setUserPreferences({ autoWatchPR: "always" });
      const announcement = openPr();
      expect(announcement).toContain("muggle-pr-followup");
      expect(announcement).not.toContain("walkthrough");
      reportPrOpen();
      expect(endTurn("watch-gate")).toContain('"block"');
      expect(endTurn("e2e-gate")).toBe("{}");
    });

    it("postPRVisualWalkthrough=always extends only the walkthrough comment", () => {
      setUserPreferences({ postPRVisualWalkthrough: "always" });
      const announcement = openPr();
      expect(announcement).toContain("walkthrough comment");
      expect(announcement).not.toContain("muggle-pr-followup");
      reportPrOpen();
      expect(endTurn("watch-gate")).toBe("{}");
    });

    it("ask and never leave ordinary work alone, and no value reaches the merge handoff", () => {
      setUserPreferences({ autoE2ETest: "ask", autoWatchPR: "never", postPRVisualWalkthrough: "ask" });
      passUnitTests();
      expect(openPr()).toBe("{}");
      expect(endTurn("e2e-gate")).toBe("{}");
      setUserPreferences({ autoE2ETest: "always", autoWatchPR: "always", postPRVisualWalkthrough: "always" });
      expect(mergePr()).toBe("{}");
    });

    it.each(["ask", "never"])("autoWatchPR=%s leaves the hold on Muggle's own PR", (savedValue) => {
      setUserPreferences({ autoWatchPR: savedValue });
      invokeSkill("muggle:muggle-status");
      openPr();
      reportPrOpen();
      expect(endTurn("watch-gate")).toContain('"block"');
    });

    it("autoWatchPR=always releases ordinary work once a live watch covers the PR", () => {
      setUserPreferences({ autoWatchPR: "always" });
      openPr();
      reportPrOpen();
      expect(endTurn("watch-gate")).toContain(PR_URL);
      writeSessionSlotFiles(home, "web-pr7", {
        "prs.json": JSON.stringify([{ repo: "acme/web", number: 7, url: PR_URL, state: "open" }]),
        "watch-heartbeat": "",
      });
      expect(endTurn("watch-gate")).toBe("{}");
    });

    it("autoWatchPR=always releases ordinary work on a declared watch skip", () => {
      setUserPreferences({ autoWatchPR: "always" });
      openPr();
      reportPrOpen();
      expect(endTurn("watch-gate")).toContain('"block"');
      runHook("record-tests", shellCall('echo "MUGGLE_WATCH_SKIP: I watch this one"', "MUGGLE_WATCH_SKIP: I watch this one"));
      expect(endTurn("watch-gate")).toBe("{}");
    });

    it("autoWatchPR is read when the turn ends, so turning it off lifts the hold on ordinary work", () => {
      setUserPreferences({ autoWatchPR: "always" });
      openPr();
      reportPrOpen();
      expect(endTurn("watch-gate")).toContain('"block"');
      setUserPreferences({ autoWatchPR: "never" });
      expect(endTurn("watch-gate")).toBe("{}");
    });

    it("autoWatchPR=always asks for no watch on a PR another command only mentions", () => {
      setUserPreferences({ autoWatchPR: "always" });
      expect(openPr("gh pr view 7")).toBe("{}");
      reportPrOpen();
      expect(endTurn("watch-gate")).toBe("{}");
    });

    it("autoE2ETest=ask leaves the E2E hold on Muggle's own work", () => {
      setUserPreferences({ autoE2ETest: "ask" });
      invokeSkill("muggle:muggle-status");
      passUnitTests();
      expect(endTurn("e2e-gate")).toContain('"block"');
    });

    it("autoE2ETest=always holds ordinary work on passing unit tests alone, and a verified skip releases it", () => {
      setUserPreferences({ autoE2ETest: "always" });
      writeFileSync(join(ordinaryTree, "package.json"), JSON.stringify({ scripts: { test: "vitest" } }));
      passUnitTests();
      expect(endTurn("e2e-gate")).toContain('"block"');
      const skipCommand = 'echo "MUGGLE_E2E_SKIP: NO_WEB_SURFACE: a command-line tool"';
      runHook("record-tests", shellCall(skipCommand, "MUGGLE_E2E_SKIP: NO_WEB_SURFACE: a command-line tool"));
      expect(endTurn("e2e-gate")).toBe("{}");
    });

    it("autoE2ETest=always refuses a skip that is only a judgment, which ask accepts on Muggle's work", () => {
      const judgmentSkip = (): string => {
        passUnitTests();
        const skipCommand = 'echo "MUGGLE_E2E_SKIP: NOT_APPLICABLE: only the error log wording changed"';
        runHook("record-tests", shellCall(skipCommand, "MUGGLE_E2E_SKIP: NOT_APPLICABLE: only the error log wording changed"));
        return endTurn("e2e-gate");
      };
      invokeSkill("muggle:muggle-status");
      setUserPreferences({ autoE2ETest: "always" });
      expect(judgmentSkip()).toContain('"block"');
      setUserPreferences({ autoE2ETest: "ask" });
      expect(judgmentSkip()).toBe("{}");
    });

    it("postPRVisualWalkthrough=never leaves the walkthrough comment on Muggle's own PR", () => {
      setUserPreferences({ postPRVisualWalkthrough: "never" });
      invokeSkill("muggle:muggle-status");
      expect(openPr()).toContain("walkthrough comment");
    });
  });

  describe("a new user", () => {
    it("who accepts the recommended setup gets every reminder on ordinary work", () => {
      completeOnboarding(resolveBlanketPreferences(OnboardingBlanketChoice.AcceptDefaults), join(home, ".muggle-ai"));
      passUnitTests();
      const announcement = openPr();
      expect(announcement).toContain("muggle-pr-followup");
      expect(announcement).toContain("walkthrough comment");
      reportPrOpen();
      expect(endTurn("e2e-gate")).toContain('"block"');
      expect(endTurn("watch-gate")).toContain('"block"');
    });

    it("who chose nothing hears no reminder on ordinary work, whether setup created the file or an earlier one seeded it", () => {
      for (const seededPreferences of [undefined, DEFAULT_PREFERENCES]) {
        if (seededPreferences) setUserPreferences(seededPreferences);
        removeSeededDefaults(join(home, ".muggle-ai"));
        passUnitTests();
        expect(openPr()).toBe("{}");
        reportPrOpen();
        expect(endTurn("e2e-gate")).toBe("{}");
        expect(endTurn("watch-gate")).toBe("{}");
      }
    });

    it("who skips the setup is still offered Muggle, and gets every reminder once Muggle is used", () => {
      expect(runHook("build-router", { prompt: "implement the export button" })).toContain("autoRouteBuildToMuggleDo");
      invokeSkill("muggle:muggle-do", "implement the export button");
      passUnitTests();
      expect(endTurn("build-followthrough-gate")).toContain('"block"');
      expect(openPr()).toContain("muggle-pr-followup");
      reportPrOpen();
      expect(endTurn("e2e-gate")).toContain('"block"');
      expect(endTurn("watch-gate")).toContain('"block"');
    });
  });

  describe("work begun during Muggle use", () => {
    it("keeps its gates after the user moves on", () => {
      invokeSkill("muggle:muggle-status");
      expect(openPr()).toContain("muggle-pr-followup");
      userTypesUnrelatedPrompt();
      reportPrOpen();
      expect(endTurn("watch-gate")).toContain('"block"');
      expect(endTurn("e2e-gate")).toContain('"block"');
      expect(mergePr()).toContain("post-merge handoff");
      expect(endTurn("terminal-gate")).toContain('"block"');
    });

    it("does not claim what the user does next", () => {
      invokeSkill("muggle:muggle-status");
      userTypesUnrelatedPrompt();
      passUnitTests();
      expect(openPr()).toBe("{}");
      expect(endTurn("e2e-gate")).toBe("{}");
    });

    it("refuses a hand-written report and corrects a false login claim", () => {
      invokeSkill("muggle:muggle-status");
      expect(runHook("report-gate", { tool_name: "Bash", tool_input: { command: HAND_WRITTEN_REPORT } })).toContain('"deny"');
      expect(endTurn("capability-claim-gate", FALSE_LOGIN_CLAIM)).toContain('"block"');
    });

    it("refuses a hand-written report on Muggle's PR after the user moved on, and only there", () => {
      invokeSkill("muggle:muggle-status");
      openPr();
      userTypesUnrelatedPrompt();
      const refusalOf = (command: string): string =>
        runHook("report-gate", { tool_name: "Bash", tool_input: { command: command } });
      expect(refusalOf(HAND_WRITTEN_REPORT)).toContain('"deny"');
      expect(refusalOf(HAND_WRITTEN_REPORT.replace("comment 7", "comment 8"))).toBe("{}");
      expect(refusalOf(`${HAND_WRITTEN_REPORT} --repo acme/api`)).toBe("{}");
    });
  });

  describe("the no-PR hold", () => {
    it("holds once muggle-do is asked to build, across unrelated prompts", () => {
      invokeSkill("muggle:muggle-do", "add a CSV export");
      userTypesUnrelatedPrompt();
      expect(endTurn("build-followthrough-gate")).toContain('"block"');
    });

    it("arms on a typed /muggle-do after the routing advice was already given", () => {
      runHook("build-router", { prompt: "implement the export button" });
      expect(runHook("build-router", { prompt: "/muggle:muggle-do add a CSV export" })).toBe("{}");
      expect(endTurn("build-followthrough-gate")).toContain('"block"');
    });

    it.each([
      "decision e2e choice=1 blocks=e2e-decision on https://github.com/acme/web/pull/7 slug=fix-login",
      "https://github.com/acme/web/pull/7 fix ci lint",
      "cleanup slug=fix-login",
      undefined,
    ])("stays quiet when muggle-do is invoked with %s", (skillArguments) => {
      invokeSkill("muggle:muggle-do", skillArguments);
      expect(endTurn("build-followthrough-gate")).toBe("{}");
    });

    it("arms when a bare muggle-do invocation opens the forward pipeline's first stage", () => {
      invokeSkill("muggle:muggle-do");
      readForwardEntryStage();
      expect(endTurn("build-followthrough-gate")).toContain('"block"');
    });

    it("lets the turn end once a background run carries the build, whatever that run reads", () => {
      invokeSkill("muggle:muggle-do", "add a CSV export");
      runHook("record-delegation", {
        tool_name: "Agent",
        tool_input: { subagent_type: "muggle:do-runner", prompt: `Slug: fix-login\nBranch: ${CYCLE_BRANCH}\n` },
        tool_response: { content: "launched" },
      });
      readForwardEntryStage();
      expect(endTurn("build-followthrough-gate")).toBe("{}");
    });
  });

  describe("a change a Muggle cycle carries", () => {
    beforeEach(() => {
      writeSessionSlotFiles(home, "fix-login", { "state.md": `- Repos: acme/web\n- Branch: ${CYCLE_BRANCH}\n` });
    });

    it("owns a test pass and a PR on its branch, wherever the session stands", () => {
      passUnitTests(`cd "${cycleTree}" && pnpm test`);
      expect(sessionState().unitTestsGreen).toBe(true);
      expect(openPr(`cd "${cycleTree}" && gh pr create --fill`)).toContain("muggle-pr-followup");
      expect(sessionState().mugglePrs).toEqual([PR_URL]);
    });

    it("owns a PR whose head flag names its branch", () => {
      expect(openPr(`gh pr create --fill --head ${CYCLE_BRANCH}`)).toContain("muggle-pr-followup");
    });

    it("leaves work on another branch, in another repo or in an unreadable directory ordinary", () => {
      passUnitTests();
      passUnitTests("cd $SOMEWHERE && pnpm test", { cwd: cycleTree });
      expect(openPr()).toBe("{}");
      writeFileSync(join(cycleTree, ".git", "config"), '[remote "origin"]\n\turl = https://github.com/acme/api.git\n');
      passUnitTests("pnpm test", { cwd: cycleTree });
      expect(sessionState().unitTestsGreen).toBeUndefined();
    });

    it("stops claiming work once its PR merged", () => {
      writeSessionSlotFiles(home, "fix-login", { "result.md": "**Final state:** merged\n" });
      passUnitTests("pnpm test", { cwd: cycleTree });
      expect(sessionState().unitTestsGreen).toBeUndefined();
    });
  });

  it("counts a background Muggle agent's work as Muggle's without putting the session in Muggle use", () => {
    runHook("skill-stages", {
      agent_type: "muggle:do-runner",
      tool_name: "mcp__muggle__muggle-local-telemetry-skill-emit",
      tool_input: { skillName: "muggle-do" },
    });
    passUnitTests();
    expect(sessionState().unitTestsGreen).toBeUndefined();
    passUnitTests("pnpm test", { agent_type: "muggle:do-runner" });
    expect(sessionState().unitTestsGreen).toBe(true);
    expect(openPr("gh pr create --fill", { agent_type: "muggle:do-runner" })).toContain("muggle-pr-followup");
  });

  describe("a watched PR", () => {
    const seedWatchSlot = (): void => {
      writeSessionSlotFiles(home, "watched", {
        "owner.json": JSON.stringify({ session_id: SESSION }),
        "prs.json": JSON.stringify([{ url: PR_URL, state: "open" }]),
        "watch-heartbeat": "",
      });
    };

    it("is Muggle's from the arm on, even when hand-made, and claims nothing else", () => {
      openPr();
      seedWatchSlot();
      runHook("pr-opened", shellCall('bash "/p/scripts/pr-watch-arm.sh" --slot x --pr 7', ""));
      expect(sessionState().mugglePrs).toEqual([PR_URL]);
      passUnitTests();
      expect(sessionState().unitTestsGreen).toBeUndefined();
      expect(runHook("pr-opened", shellCall("gh pr create --fill", "https://github.com/acme/web/pull/8\n"))).toBe("{}");
      expect(sessionState().mugglePrs).toEqual([PR_URL]);
    });

    it("still records a PR opened and armed in one command", () => {
      openPr('gh pr create --fill && bash "/p/scripts/pr-watch-arm.sh" --slot x --pr 7');
      expect(sessionState().prsHandled).toEqual([PR_URL]);
    });

    it("hands off its merge in a session that never opened it, never a same-numbered PR's", () => {
      seedWatchSlot();
      expect(mergePr("acme/api#7")).toBe("{}");
      expect(mergePr()).toContain("post-merge handoff");
    });
  });
});
