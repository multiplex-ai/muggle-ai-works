import { mkdirSync, mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { describe, expect, it } from "vitest";
import { findWavePrUrls, parseWaveMembers } from "../../guardrails/wavePrs.js";

const WEB_TREE = "C:\\wt\\web-checkout";
const API_TREE = "C:\\wt\\api-checkout";
const LONE_TREE = "C:\\wt\\docs-fix";

// Each tree's origin and checked-out branch, as `git` would print them.
const trees: Record<string, { remote: string; branch: string }> = {
  [WEB_TREE]: { remote: "https://github.com/acme/web.git\n", branch: "users/me/checkout\n" },
  [API_TREE]: { remote: "git@github.com:acme/api.git\n", branch: "users/me/checkout\n" },
  [LONE_TREE]: { remote: "https://github.com/acme/docs.git\n", branch: "users/me/docs-fix\n" },
};

const gitOnly = {
  readTextFile: (): string | null => null,
  runGit: (args: string[], cwd: string): string | null => {
    const tree = trees[cwd];
    if (!tree) return null;
    return args[0] === "remote" ? tree.remote : tree.branch;
  },
};

const WAVE_STATE = [
  "# Session",
  "",
  "## Pre-flight answers",
  "",
  "- Repos: acme/web, acme/api",
  "- Wave: on",
  "- Wave members:",
  `  - acme/web → ${WEB_TREE} (branch users/me/checkout) → PR #12`,
  `  - \`acme/api\` → \`${API_TREE}\` (branch \`users/me/checkout\`) → https://github.com/acme/api/pull/40`,
  "  - acme/worker → C:\\wt\\worker (branch users/me/checkout)",
  "- Validation: local-e2e",
  "- Sibling changes:",
  "  - acme/docs → C:\\wt\\docs-fix (branch users/me/docs-fix) → PR #3",
].join("\n");

function writeSlot(sessionsDir: string, slug: string, slotFiles: Record<string, string>): void {
  const slotPath = join(sessionsDir, slug);
  mkdirSync(slotPath, { recursive: true });
  for (const [fileName, contents] of Object.entries(slotFiles)) writeFileSync(join(slotPath, fileName), contents);
}

function sessionsDirWith(slots: Record<string, Record<string, string>>): string {
  const sessionsDir = mkdtempSync(join(tmpdir(), "wave-prs-"));
  for (const [slug, slotFiles] of Object.entries(slots)) writeSlot(sessionsDir, slug, slotFiles);
  return sessionsDir;
}

describe("parseWaveMembers", () => {
  it("reads every member line under the header, with the PR number once it is recorded", () => {
    expect(parseWaveMembers(WAVE_STATE)).toEqual([
      { repo: "acme/web", branch: "users/me/checkout", prNumber: 12 },
      { repo: "acme/api", branch: "users/me/checkout", prNumber: 40 },
      { repo: "acme/worker", branch: "users/me/checkout", prNumber: undefined },
    ]);
  });

  it("reads no members from a slot whose wave is off", () => {
    expect(parseWaveMembers(WAVE_STATE.replace("- Wave: on", "- Wave: off — one repo cannot run locally"))).toEqual([]);
  });
});

describe("findWavePrUrls", () => {
  it("lists every member's open PR for a tree that belongs to a wave, from any member's tree", () => {
    const sessionsDir = sessionsDirWith({ checkout: { "state.md": WAVE_STATE } });
    const wavePrUrls = ["https://github.com/acme/web/pull/12", "https://github.com/acme/api/pull/40"];
    expect(findWavePrUrls(WEB_TREE, gitOnly, sessionsDir)).toEqual(wavePrUrls);
    expect(findWavePrUrls(API_TREE, gitOnly, sessionsDir)).toEqual(wavePrUrls);
  });

  it("lists none for a tree outside every wave, a sibling change included", () => {
    const sessionsDir = sessionsDirWith({ checkout: { "state.md": WAVE_STATE } });
    expect(findWavePrUrls(LONE_TREE, gitOnly, sessionsDir)).toEqual([]);
    expect(findWavePrUrls("C:\\wt\\unknown", gitOnly, sessionsDir)).toEqual([]);
  });

  it("ignores a stopped or finalized wave slot", () => {
    const sessionsDir = sessionsDirWith({
      "checkout.stopped": { "state.md": WAVE_STATE },
      "checkout-done": { "state.md": WAVE_STATE, "result.md": "# Result\n\n**Final state:** merged\n" },
    });
    expect(findWavePrUrls(WEB_TREE, gitOnly, sessionsDir)).toEqual([]);
  });

  it("lists each PR once when a watcher slot repeats the wave block", () => {
    const sessionsDir = sessionsDirWith({ checkout: { "state.md": WAVE_STATE }, "checkout-watch": { "state.md": WAVE_STATE } });
    expect(findWavePrUrls(WEB_TREE, gitOnly, sessionsDir)).toHaveLength(2);
  });

  it("lists none when the sessions dir does not exist", () => {
    expect(findWavePrUrls(WEB_TREE, gitOnly, join(tmpdir(), "wave-prs-missing-dir"))).toEqual([]);
  });
});
