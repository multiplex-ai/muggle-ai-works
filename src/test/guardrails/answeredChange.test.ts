import { mkdirSync, mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { beforeEach, describe, expect, it } from "vitest";
import { isChangeAnsweredBySession } from "../../guardrails/answeredChange";
import type { ChangeIdentity, GuardrailState } from "../../guardrails/types";

const SESSION = "s1";
const TREE = "C:/wt/plugin";
const PLUGIN_PR = "https://github.com/acme/plugin/pull/7";
const pluginChange: ChangeIdentity = { repo: "github.com/acme/plugin", branch: "users/me/fix" };
const emptyState: GuardrailState = { sessionId: SESSION, prsHandled: [] };

const treeProbes = {
  readTextFile: () => null,
  runGit: (gitArgs: string[], cwd: string) =>
    cwd !== TREE ? null : gitArgs[0] === "remote" ? "https://github.com/acme/plugin.git" : "users/me/fix",
};

describe("isChangeAnsweredBySession", () => {
  let sessionsDir: string;
  beforeEach(() => {
    sessionsDir = mkdtempSync(join(tmpdir(), "answered-change-"));
  });

  function writeSlot(stateText: string, overrides: { owner?: string; prState?: string; slug?: string } = {}): void {
    const slotPath = join(sessionsDir, overrides.slug ?? "plugin-pr7");
    mkdirSync(slotPath);
    if (overrides.owner !== "") {
      writeFileSync(join(slotPath, "owner.json"), JSON.stringify({ session_id: overrides.owner ?? SESSION }));
    }
    writeFileSync(join(slotPath, "prs.json"), JSON.stringify([{ url: PLUGIN_PR, state: overrides.prState ?? "open" }]));
    writeFileSync(join(slotPath, "state.md"), stateText);
  }
  const isAnswered = (change: ChangeIdentity, state: GuardrailState = emptyState): boolean =>
    isChangeAnsweredBySession(state, change, treeProbes, sessionsDir);

  it("answers for the change of a PR the session opened, and no other", () => {
    const state = { ...emptyState, prsHandled: [PLUGIN_PR], prChanges: { [PLUGIN_PR]: pluginChange } };
    expect(isAnswered(pluginChange, state)).toBe(true);
    expect(isAnswered({ ...pluginChange, branch: "main" }, state)).toBe(false);
  });

  it.each(["- Branch: users/me/fix (from origin/main)", "**Branch:** `users/me/fix`", `- Working tree: ${TREE}`])(
    "answers for an owned slot recording %j",
    (stateLine) => {
      writeSlot(`# Session state\n${stateLine}\n`);
      expect(isAnswered(pluginChange)).toBe(true);
      expect(isAnswered({ ...pluginChange, branch: "main" })).toBe(false);
      expect(isAnswered({ ...pluginChange, repo: "github.com/acme/web" })).toBe(false);
    },
  );

  it("answers for every member of an owned wave", () => {
    writeSlot("- Wave: on\n- Wave members:\n  - acme/plugin → C:/wt/a (branch users/me/w)\n  - acme/web → C:/wt/b (branch users/me/w)\n");
    expect(isAnswered({ repo: "github.com/acme/web", branch: "users/me/w" })).toBe(true);
  });

  it.each([
    ["another session's", { owner: "s2" }],
    ["an unclaimed", { owner: "" }],
    ["a stopped", { slug: "plugin-pr7.stopped" }],
    ["a merged", { prState: "merged" }],
  ])("does not answer for %s slot", (_kind, overrides) => {
    writeSlot("- Branch: users/me/fix\n", overrides);
    expect(isAnswered(pluginChange)).toBe(false);
  });
});
