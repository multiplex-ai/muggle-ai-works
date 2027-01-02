import { describe, expect, it } from "vitest";
import { UNSCRIPTED_BASH_RESPONSE } from "../src/constants.js";
import { fixtureCheckout } from "../src/tools/fixture-checkout.js";
import { createBashResponder } from "../src/tools/scripted-replies.js";
import { applyScenarioDefaults } from "../src/scenario-defaults.js";

const responses = [
  { commandContains: "remote get-url", response: "https://example.org/repo.git" },
  { commandContains: "symbolic-ref", response: "origin/trunk" },
  { commandContains: "branch --show-current", response: "feature" },
  { commandContains: " fetch", response: "" },
  { commandContains: "rev-parse origin/trunk", response: "a".repeat(40) },
  { commandContains: "rev-parse HEAD", response: "b".repeat(40) },
  { commandContains: "rev-list --count", response: "0" },
];

describe("simulated checkout-freshness", () => {
  it.each([[0, "FRESH"], [3, "BEHIND_BASE"]] as const)("checks %i missing commits", async (count, verdict) => {
    const git = [{ commandContains: "rev-list --count", response: String(count) }, ...responses];
    const reply = createBashResponder(git, undefined, await fixtureCheckout(git, "/repo"));
    expect(JSON.parse(reply("muggle checkout-freshness --cwd '/repo' --base trunk --json"))).toMatchObject({
      verdict, behindBy: count, branch: "feature", baseRef: "refs/remotes/origin/trunk", hasFetchFailed: false,
    });
    expect(reply("muggle checkout-freshness --cwd /other")).toBe(UNSCRIPTED_BASH_RESPONSE);
    expect(reply("muggle checkout-freshness --base other")).toBe(UNSCRIPTED_BASH_RESPONSE);
  });

  it("respects explicit replies, missing evidence and dynamic Git state", async () => {
    const override = { commandContains: "checkout-freshness", response: "FOREIGN_BASE" };
    const checkout = await fixtureCheckout(responses, "/repo");
    const reply = createBashResponder([override, ...responses], undefined, checkout);
    expect(reply("muggle checkout-freshness")).toBe("FOREIGN_BASE");
    expect(await fixtureCheckout(responses.slice(0, -1), "/repo")).toBeUndefined();
    const dynamic = { commandContains: "rev-list", sequence: ["2", "0"] };
    expect(await fixtureCheckout([dynamic, ...responses], "/repo")).toBeUndefined();
  });
});

describe("inherited Git responses in a linked worktree", () => {
  const push = "git -C /wt push -u origin topic";
  const probe = "git ls-remote origin refs/heads/topic";
  const remote = "b".repeat(40) + "\trefs/heads/";
  const inherited = [
    ...responses,
    { commandContains: " push", response: "To https://example.org/repo.git\n * [new branch]      feature -> feature\nbranch 'feature' set up to track 'origin/feature'." },
    { commandContains: "ls-remote", response: remote + "feature" },
  ];
  async function setup(overrides: typeof responses = [], defaults = inherited) {
    const scenario = applyScenarioDefaults({
      name: "test", prompt: "", expect: {},
      bashResponses: [...overrides, { commandContains: "worktree add", response: "Preparing worktree (new branch 'topic')" }],
    }, { bashResponses: defaults });
    const git = JSON.parse(JSON.stringify(scenario.bashResponses));
    return createBashResponder(git, undefined, await fixtureCheckout(git, "/repo"));
  }

  it.each(["-b topic /wt", "/wt -b topic"])("scopes %s and observes the new remote only after push", async (args) => {
    const reply = await setup();
    reply("git -C /repo worktree add " + args + " origin/trunk");
    expect(reply("git -C /wt branch --show-current")).toBe("topic");
    expect(reply("git branch --show-current")).toBe("feature");
    expect(reply(probe)).toBe("");
    reply("git -C /wt add -- docs/file.md");
    reply("git -C /wt commit -m change");
    expect(reply(push)).toContain("topic -> topic");
    expect(reply(probe)).toBe(remote + "topic");
    expect(reply("git -C /wt ls-remote --heads origin topic")).toBe(remote + "topic");
  });

  it("leaves unconfirmed creates, rejected pushes and explicit mismatches alone", async () => {
    const reply = await setup();
    reply("git worktree add -b other /wt origin/trunk");
    expect(reply(push)).toContain("feature -> feature");
    const rejected = await setup([], [{ commandContains: " push", response: "rejected" }, ...inherited]);
    rejected("git worktree add -b topic /wt origin/trunk");
    expect(rejected(push)).toBe("rejected");
    expect(rejected(probe)).toBe("");
    const mismatch = await setup([{ commandContains: "ls-remote", response: remote + "feature" }]);
    mismatch("git worktree add -b topic /wt origin/trunk");
    mismatch(push);
    expect(mismatch(probe)).toBe(remote + "feature");
  });

  it.each(["refs/heads/topic:refs/heads/topic", "topic:topic", "HEAD:refs/heads/topic"])("handles Windows worktrees and refspec %s", async (spec) => {
    const scenario = applyScenarioDefaults({
      name: "windows", prompt: "", expect: {},
      bashResponses: [{ commandContains: "worktree add", response: "Preparing worktree (new branch 'topic')" }],
    }, { bashResponses: [...inherited, { commandContains: "diff --name-only", response: "primary.js" }] });
    const git = scenario.bashResponses;
    const reply = createBashResponder(git, undefined, await fixtureCheckout(git, "C:\\repo"));
    reply('git -C "C:/repo" worktree add -b topic "C:/repo/my wt" origin/trunk');
    const command = 'git -C "C:\\repo\\my wt" ';
    expect(JSON.parse(reply('muggle checkout-freshness --cwd "C:/repo/my wt" --json'))).toMatchObject({
      verdict: "FRESH", branch: "topic", headSha: "a".repeat(40),
    });
    expect(reply(command + "diff --name-only origin/trunk...HEAD")).toBe("");
    reply(command + "add -- docs/file.md");
    reply(command + "commit -S -m doc");
    expect(reply(command + "diff --name-only origin/trunk...HEAD")).toBe("docs/file.md");
    expect(reply(command + "push origin HEAD:other")).not.toContain("topic -> topic");
    expect(reply(command + "push origin " + spec)).toContain("topic -> topic");
    expect(reply(probe)).toBe(remote + "topic");
    expect(reply(command + "ls-remote --exit-code --refs origin refs/heads/topic")).toBe(remote + "topic");
    expect(reply(command + "diff --name-only origin/trunk...origin/topic")).toBe("docs/file.md");
  });
});
