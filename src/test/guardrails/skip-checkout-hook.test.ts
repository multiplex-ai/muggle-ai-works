import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { beforeEach, describe, expect, it } from "vitest";
import type { GuardrailState } from "../../guardrails/types.js";
import { SILENT_HOOK_OUTPUT } from "./hook-harness/constants.js";
import {
  createHookHome,
  guardrailStateFile,
  markSessionInMuggleUse,
  runGuardrailCli,
  writeSessionSlotFiles,
} from "./hook-harness/hookHarness.js";

const SESSION = "skip-checkout";
const BRANCH = "users/me/fix-hook";
const PLUGIN_PR = "https://github.com/acme/plugin/pull/7";
const PLUGIN_CHANGE = { repo: "github.com/acme/plugin", branch: BRANCH };
const SKIP = 'echo "MUGGLE_E2E_SKIP: NO_WEB_SURFACE: ships hooks only"';

// Laid out by hand: a hook reads a checkout's repo and branch from these files without running git.
function createCheckout(repo: string, branch: string, manifest: object = {}): string {
  const checkout = mkdtempSync(join(tmpdir(), "gr-checkout-"));
  mkdirSync(join(checkout, ".git"));
  writeFileSync(join(checkout, ".git", "HEAD"), `ref: refs/heads/${branch}\n`);
  writeFileSync(join(checkout, ".git", "config"), `[remote "origin"]\n\turl = https://github.com/${repo}.git\n`);
  writeFileSync(join(checkout, "package.json"), JSON.stringify(manifest));
  return checkout;
}

describe("a skip declared after moving to a checkout, through the hook entry", () => {
  let home: string;
  let website: string;
  let plugin: string;
  beforeEach(() => {
    home = createHookHome("gr-skip-checkout-");
    markSessionInMuggleUse(home, SESSION);
    website = createCheckout("acme/website", "main", { scripts: { dev: "vite" } });
    plugin = createCheckout("acme/plugin", BRANCH);
  });

  function runHook(subcommand: string, command: string, stdout: string = ""): string {
    const payload = {
      session_id: SESSION,
      tool_name: "Bash",
      tool_input: { command: command },
      tool_response: { stdout: stdout },
      cwd: website,
    };
    return runGuardrailCli({ home: home, cliArgs: [subcommand], stdin: JSON.stringify(payload) }).stdout;
  }
  const declare = (command: string): string => runHook("record-tests", command);
  const openPluginPr = (): string => runHook("pr-opened", `cd "${plugin}" && gh pr create --fill`, `${PLUGIN_PR}\n`);
  const readSessionState = (): Partial<GuardrailState> => {
    try {
      return JSON.parse(readFileSync(guardrailStateFile(home, SESSION), "utf-8")) as GuardrailState;
    } catch {
      return {};
    }
  };
  const isTurnHeld = (): boolean => runHook("e2e-gate", "") !== SILENT_HOOK_OUTPUT;
  const expectNothingRecorded = (): void => {
    expect(readSessionState().e2eSkipDeclaration).toBeUndefined();
    expect(readSessionState().e2eSkipCoveredPrs).toBeUndefined();
  };

  it("records the PR's change from the checkout it was opened in, and settles that PR with a skip declared there", () => {
    openPluginPr();
    expect(readSessionState().prChanges).toEqual({ [PLUGIN_PR]: PLUGIN_CHANGE });
    expect(isTurnHeld()).toBe(true);

    expect(declare(`cd "${plugin}" && ${SKIP}`)).toBe(SILENT_HOOK_OUTPUT);

    expect(readSessionState().e2eSkipVerifiedChange).toEqual(PLUGIN_CHANGE);
    expect(readSessionState().e2eSkipCoveredPrs).toEqual([PLUGIN_PR]);
    expect(isTurnHeld()).toBe(false);
  });

  it("refuses a move into a checkout holding no change of this session, naming it, and keeps the turn held", () => {
    openPluginPr();
    const unrelated = createCheckout("acme/scripts", "tidy");

    const reply = declare(`cd "${unrelated}" && ${SKIP}`);

    expect(reply).toContain("github.com/acme/scripts");
    expect(reply).toContain("tidy");
    expect(reply).toContain("open its PR first");
    expectNothingRecorded();
    expect(isTurnHeld()).toBe(true);
  });

  it("refuses another branch of the repo the session opened its PR in", () => {
    openPluginPr();
    const siblingWorktree = createCheckout("acme/plugin", "users/me/other");
    expect(declare(`cd "${siblingWorktree}" && ${SKIP}`)).toContain("users/me/other");
    expectNothingRecorded();
  });

  it.each([
    ["a variable", 'cd "$CHECKOUT"'],
    ["a command", 'cd "$(git rev-parse --show-toplevel)"'],
    ["a folder that does not exist", `cd "${join(tmpdir(), "gr-no-such-checkout")}"`],
  ])("refuses a destination built from %s, never judging the session folder instead", (_source, move) => {
    openPluginPr();
    const reply = declare(`${move} && ${SKIP}`);
    expect(reply).toContain("could not be read");
    expect(reply).toContain("full path");
    expectNothingRecorded();
  });

  it("refuses a missing folder inside an owned checkout", () => {
    openPluginPr();
    expect(declare(`cd "${join(plugin, "gone")}" && ${SKIP}`)).toContain("could not be read");
    expectNothingRecorded();
  });

  it("accepts the checkout of a PR this session watches but did not open", () => {
    writeSessionSlotFiles(home, "plugin-pr7", {
      "owner.json": JSON.stringify({ session_id: SESSION }),
      "prs.json": JSON.stringify([{ url: PLUGIN_PR, state: "open" }]),
      "state.md": `- Branch: ${BRANCH}\n`,
    });
    expect(declare(`cd "${plugin}" && ${SKIP}`)).toBe(SILENT_HOOK_OUTPUT);
    expect(readSessionState().e2eSkipVerifiedChange).toEqual(PLUGIN_CHANGE);
  });

  it("answers a false claim about an owned checkout with the claim's own failure", () => {
    openPluginPr();
    writeFileSync(join(plugin, "package.json"), JSON.stringify({ dependencies: { next: "1.0.0" } }));
    expect(declare(`cd "${plugin}" && ${SKIP}`)).toContain("next is a declared dependency");
    expectNothingRecorded();
  });

  it("judges a declaration that never moved in the session's folder", () => {
    openPluginPr();
    expect(declare(SKIP)).toContain('the \\"dev\\" script runs a web server');
    expectNothingRecorded();
  });

  it.each([
    ["a search", (checkout: string) => `cd "${checkout}" && grep -rn 'echo "MUGGLE_E2E_SKIP: NO_PR"' .`],
    ["a commit message", (checkout: string) => `cd "${checkout}" && git commit -m 'echo "MUGGLE_E2E_SKIP: NO_PR"'`],
    ["a heredoc", (checkout: string) => `cd "${checkout}" && cat > a.md <<'EOF'\n${SKIP}\nEOF`],
    ["another command before it", (checkout: string) => `cd "${checkout}" && git status && ${SKIP}`],
  ])("reads no declaration out of %s", (_carrier, commandIn) => {
    openPluginPr();
    expect(declare(commandIn(plugin))).toBe(SILENT_HOOK_OUTPUT);
    expectNothingRecorded();
  });
});
