/**
 * Static wiring lint for the watch-arming sequence. The user-facing
 * guarantees: the watch is explicitly visible while it polls (a persistent,
 * labeled monitor) and gone at terminal; it is named after the PR; the drain
 * precedes the watch; and every entry point arms the same way. arm-watcher.md
 * owns none of the decision semantics — those live in contract.md.
 */

import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const SKILLS = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../..",
  "plugin/skills",
);
const read = (rel: string) => fs.readFileSync(path.join(SKILLS, rel), "utf8");
const armWatcher = read("muggle-pr-followup/arm-watcher.md");

describe("pr-followup arming wiring", () => {
  it("labels the watch after the PR and keeps it visibly running until terminal", () => {
    expect(armWatcher).toContain("PR #<n> — <title>");
    expect(armWatcher).toMatch(/persistent/i);
    expect(armWatcher).toMatch(/visible/i);
    expect(armWatcher).toMatch(/terminal/i);
    // Surfaces that show the command instead of the label must still identify
    // the watch — the command is the slot's watch.sh path, never a script blob.
    expect(armWatcher).toMatch(/watch\.sh/);
  });

  // Drain-then-watch: the monitor compares against a watermark, so anything
  // not drained first is silently swallowed by a fresh watermark.
  it("drains before it watches — the tick precedes the monitor", () => {
    const tick = armWatcher.indexOf("contract.md");
    const watch = armWatcher.toLowerCase().indexOf("monitor");
    expect(tick).toBeGreaterThan(-1);
    expect(watch).toBeGreaterThan(-1);
    expect(tick).toBeLessThan(watch);
  });

  it("seeds the watermark outside the loop and advances it after every cycle", () => {
    expect(armWatcher).toMatch(/never let the loop capture its own baseline/i);
    expect(armWatcher).toMatch(/after a cycle/i);
    expect(armWatcher).toMatch(/watch-watermark/);
  });

  it("the loop reports by exiting and self-terminates, never unbounded", () => {
    expect(armWatcher).toMatch(/exits on its first report/i);
    expect(armWatcher).toMatch(/when the PR goes terminal/i);
    expect(armWatcher).toMatch(/self-terminating/i);
    expect(armWatcher).toMatch(/never\b.{0,15}while true.{0,15}unbounded/i);
  });

  // A Monitor stops reading after 30 minutes, so a watch under one costs a model
  // turn per PR every half hour to re-arm, quiet PR or not.
  it("runs the loop as a background shell, never under a Monitor", () => {
    expect(armWatcher).toMatch(/\*\*background shell command\*\*/);
    expect(armWatcher).toMatch(/never under a monitor/);
  });

  // Wake turns run the cycle inline in the owning session — a subagent only
  // knows its briefing plus disk/provider state, so session history (decisions,
  // review nuance) would be silently missing from the cycle.
  it("mandates running the wake's tick-and-cycle inline in the owning session", () => {
    expect(armWatcher).toMatch(/inline in the owning session/);
    expect(armWatcher).toMatch(/never in a subagent/);
    expect(armWatcher).not.toMatch(/fresh context/i);
  });

  it("every arming point routes through arm-watcher.md", () => {
    for (const rel of [
      "muggle-pr-followup/bootstrap.md",
      "muggle-pr-followup/auto-track.md",
      "do/respawn-watcher.md",
      "do/open-prs/forward.md",
    ]) {
      expect(read(rel), `${rel} does not arm via arm-watcher.md`).toMatch(
        /arm-watcher\.md/,
      );
    }
  });

  // Stage 8 once dispatched a recurring `/loop 1m` cron, which spends a model
  // turn per fire and disagreed with every other arming point.
  it("muggle-do Stage 8 arms per arm-watcher.md, never with a recurring /loop cron", () => {
    const forward = read("do/open-prs/forward.md");
    const stage8Start = forward.indexOf("## Stage 8 handoff");
    const stage8End = forward.indexOf("## Invariants");
    expect(stage8Start, "Stage 8 heading moved or was renamed").toBeGreaterThan(-1);
    expect(stage8End).toBeGreaterThan(stage8Start);
    expect(forward.slice(stage8Start, stage8End)).toMatch(/arm-watcher\.md/);
    expect(forward).not.toMatch(/\/loop\s+1m/);
  });

  it("owns none of the tick's decision semantics", () => {
    // Decision-ownership terms the monitor must never replicate — the budgets,
    // escalation sets, and watermark the tick alone acts on. Wake SIGNALS the
    // monitor legitimately references (behind_by for branch-standing, the CI
    // digest) are excluded: the monitor only signals that state moved, while the
    // tick still owns the conflict_resolve_attempts budget and the dispatch.
    const owned = ["isResolved", "isOutdated", "muggle-do:bot", "ci_fix_attempts",
      "ci_escalated_shas", "conflict_resolve_attempts", "conflict_escalated_keys",
      "escalated_review_ids", "mergeStateStatus", "lastBodyReviewId"];
    expect(owned.filter((term) => armWatcher.includes(term))).toEqual([]);
  });
});
