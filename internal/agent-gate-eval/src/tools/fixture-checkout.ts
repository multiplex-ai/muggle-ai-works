import { evaluateCheckoutFreshness } from "../../../../packages/mcps/src/shared/checkout-freshness.js";
import type { ScriptedBashResponse } from "../types.js";

/** Use the production verdict only when a single static Git snapshot describes the default base. */
export async function fixtureCheckout(responses: ScriptedBashResponse[] = [], repo: string) {
  if (responses.some(({ commandContains }) => /reflog|merge-base|checkout-freshness/.test(commandContains))) return;
  const probe = (args: string) => {
    const entry = responses.find((item) => ("git " + args).includes(item.commandContains));
    if (!entry?.commandContains || entry.sequence || entry.afterCommandContains !== undefined || entry.run) return;
    return entry.response?.trim();
  };
  const remote = probe("remote get-url origin");
  const origin = probe("symbolic-ref --short refs/remotes/origin/HEAD");
  const branch = probe("branch --show-current");
  if (!origin?.startsWith("origin/") || !remote || !branch || probe("fetch origin") !== "") return;
  const base = origin.slice("origin/".length);
  const baseRef = "refs/remotes/" + origin;
  const head = probe("rev-parse HEAD");
  const tip = probe("rev-parse " + origin);
  const behind = probe("rev-list --count HEAD.." + origin);
  const sha = /^[a-f0-9]{40}$/;
  if (!base || !head || !tip || !sha.test(head) || !sha.test(tip) || !behind || !/^\d+$/.test(behind)) return;
  const git = new Map([
    ["rev-parse --show-toplevel", repo],
    ["remote get-url origin", remote],
    ["fetch --no-tags origin +refs/heads/" + base + ":" + baseRef, ""],
    ["rev-parse --verify --quiet " + baseRef + "^{commit}", tip],
    ["rev-parse --verify --quiet HEAD^{commit}", head],
    ["symbolic-ref --quiet --short HEAD", branch],
    ["rev-list --count " + head + ".." + tip, behind],
  ]);
  if (behind === "0") git.set("merge-base --is-ancestor " + tip + " " + head, "");
  const report = await evaluateCheckoutFreshness({
    cwd: repo, baseBranch: base, shouldFetchBase: true,
    runGit: async (args) => git.get(args.join(" ")) ?? null,
  });
  return { repo, base, remote, report };
}
