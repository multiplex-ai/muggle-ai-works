import { mkdirSync, writeFileSync } from "fs";
import { join, resolve } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isCarriedByCycle } from "../../../guardrails/ownership/cycleSlots.js";
import { resolveWalkthroughScope } from "../../../guardrails/ownership/gateScope.js";
import type { ChangeIdentity, GuardrailState } from "../../../guardrails/types.js";
import { createHookHome, writeSessionSlotFiles } from "../hook-harness/hookHarness.js";

const TESTED: ChangeIdentity = { repo: "github.com/acme/web", branch: "tested" };
const OTHER: ChangeIdentity = { repo: "github.com/acme/web", branch: "other" };
const TESTED_PR = "https://github.com/acme/web/pull/1";
const OTHER_PR = "https://github.com/acme/web/pull/2";

let home: string;
beforeEach(() => {
  home = createHookHome("gr-gate-scope-");
  vi.stubEnv("HOME", home);
  vi.stubEnv("USERPROFILE", home);
});
afterEach(() => vi.unstubAllEnvs());

describe("resolveWalkthroughScope", () => {
  const state: GuardrailState = {
    sessionId: "s",
    prsHandled: [TESTED_PR, OTHER_PR],
    mugglePrs: [],
    prChanges: { [TESTED_PR]: TESTED, [OTHER_PR]: OTHER },
    e2eRun: true,
    e2eTestedChanges: [TESTED],
  };

  it("holds a hand-made PR for the walkthrough of its own tested change, and no other hand-made PR", () => {
    const scope = resolveWalkthroughScope(state, OTHER);
    expect(scope.isPrInScope(TESTED_PR)).toBe(true);
    expect(scope.isPrInScope(OTHER_PR)).toBe(false);
    expect(scope.isBranchPrInScope).toBe(false);
  });

  it("covers the working branch's PR when that branch was tested, or when no run could be tied to a change", () => {
    expect(resolveWalkthroughScope(state, TESTED).isBranchPrInScope).toBe(true);
    expect(resolveWalkthroughScope({ ...state, e2eTestedChanges: undefined }, undefined).isBranchPrInScope).toBe(true);
  });

  function saveWalkthroughPreference(savedValue: string): void {
    mkdirSync(join(home, ".muggle-ai"), { recursive: true });
    writeFileSync(
      join(home, ".muggle-ai", "preferences.json"),
      JSON.stringify({ version: 1, preferences: { postPRVisualWalkthrough: savedValue } }),
    );
  }

  it("covers every PR once the user's own file says always", () => {
    saveWalkthroughPreference("always");
    expect(resolveWalkthroughScope(state, OTHER).isPrInScope(OTHER_PR)).toBe(true);
  });

  it.each(["ask", "never"])("under %s covers Muggle's PR and the tested change's PR, and no other hand-made PR", (savedValue) => {
    saveWalkthroughPreference(savedValue);
    expect(resolveWalkthroughScope(state, OTHER).isPrInScope(OTHER_PR)).toBe(false);
    expect(resolveWalkthroughScope(state, OTHER).isPrInScope(TESTED_PR)).toBe(true);
    expect(resolveWalkthroughScope({ ...state, mugglePrs: [OTHER_PR] }, OTHER).isPrInScope(OTHER_PR)).toBe(true);
  });
});

describe("isCarriedByCycle", () => {
  const site = { directory: resolve("/work/web"), change: TESTED };
  const seedState = (slug: string, stateText: string): string => writeSessionSlotFiles(home, slug, { "state.md": stateText });

  it("matches a wave's branch line and a repo given as a path", () => {
    seedState("wave", "- **Branch:** `other` (api), tested (web)\n- Working tree: C:\\repos\\web\n");
    expect(isCarriedByCycle(site)).toBe(true);
  });

  it("does not match a branch or repo the slot's names merely contain", () => {
    seedState("near-miss", "- Branch: tested-more\n- Repos: acme/web\n");
    seedState("near-repo", "- Branch: tested\n- Repos: acme/web-admin\n");
    expect(isCarriedByCycle(site)).toBe(false);
  });

  it("goes by the working tree when the slot records no branch", () => {
    seedState("adopted", `- Working tree: ${site.directory}\n`);
    expect(isCarriedByCycle(site)).toBe(true);
    expect(isCarriedByCycle({ ...site, directory: resolve("/work/elsewhere") })).toBe(false);
  });

  it("drops a cycle its owner stopped or left untouched for a day", () => {
    seedState("web.stopped", "- Branch: tested\n- Repos: acme/web\n");
    expect(isCarriedByCycle(site)).toBe(false);
    seedState("web", "- Branch: tested\n- Repos: acme/web\n");
    expect(isCarriedByCycle(site)).toBe(true);
    expect(isCarriedByCycle(site, Date.now() + 25 * 60 * 60_000)).toBe(false);
  });
});
