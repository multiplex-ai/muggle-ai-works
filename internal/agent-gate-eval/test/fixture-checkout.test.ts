import { describe, expect, it } from "vitest";
import { UNSCRIPTED_BASH_RESPONSE } from "../src/constants.js";
import { fixtureCheckout } from "../src/tools/fixture-checkout.js";
import { createBashResponder } from "../src/tools/scripted-replies.js";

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
