/**
 * Layer 1 of the skill-gate eval: static contract lint.
 *
 * Pins that every PR muggle-do opens is seeded and watched, a docs-only or
 * Markdown-only PR included. An agent that opened such a PR on a terse "pr"
 * request stopped at the URL: no `prs.json`, no watch, no stage-handoff tick,
 * so review comments went unanswered. The behavioral regression is the
 * agent-gate scenario `muggle-do.handoff / docs-only-pr-needs-watcher`.
 */

import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../..");
const SKILLS_DIR = path.join(REPO_ROOT, "plugin", "skills");
const MUGGLE_DO_SKILL_DOC = path.join(SKILLS_DIR, "muggle-do", "SKILL.md");
const FORWARD_OPEN_PRS_DOC = path.join(SKILLS_DIR, "do", "open-prs", "forward.md");

const read = (docPath: string): string => fs.readFileSync(docPath, "utf8");

const everyPrWatchedRule =
  read(MUGGLE_DO_SKILL_DOC)
    .split(/\n\s*\n/)
    .find((paragraph) => paragraph.startsWith("**Every PR is watched.**")) ?? "";

const seedAndArmStep = read(FORWARD_OPEN_PRS_DOC).match(/^6\.\s+\*\*Seed and arm the watch, held\.\*\*.*$/m)?.[0] ?? "";

describe("muggle-do's skill states that every PR it opens is watched", () => {
  it("has the rule", () => {
    expect(everyPrWatchedRule.length).toBeGreaterThan(100);
  });

  it("seeds the manifest and arms the watch in the same turn as the create", () => {
    expect(everyPrWatchedRule).toMatch(/seeded and armed in the same turn as its create/);
    expect(everyPrWatchedRule).toMatch(/Stage 5\.5 Step 6 writes `prs\.json` and `last_seen\.json` and arms the watch, held/);
  });

  it("ends with the stage-handoff tick, invoked as a skill", () => {
    expect(everyPrWatchedRule).toMatch(/invokes the `muggle-pr-followup` skill with `<slug> <n> --wake=stage-handoff`/);
    expect(everyPrWatchedRule).toMatch(/a skill invocation, never a shell command/);
  });

  it("exempts no docs-only, unit-only, trivial or terse-request PR", () => {
    expect(everyPrWatchedRule).toMatch(/Nothing exempts a PR/);
    for (const exemption of [/docs-only or Markdown-only diff/, /`unit-only` validation/, /a trivial design/, /a bare "pr" request/, /stages skipped earlier/]) {
      expect(everyPrWatchedRule).toMatch(exemption);
    }
  });

  it("never leaves the watch for the user to ask for", () => {
    expect(everyPrWatchedRule).toMatch(/The user never asks for the watch and is never offered it as an extra/);
  });

  it("runs Stages 6 through 8 straight after the arm when there is no E2E", () => {
    expect(everyPrWatchedRule).toMatch(/With no E2E to run, Stages 6–8 follow the arm at once/);
  });

  it("never withholds the create or the tick over a gap in the PR's content", () => {
    expect(everyPrWatchedRule).toMatch(/A gap in the PR's content — a stub, a placeholder, a finding the user never supplied — or doubt about its state never withholds the create or the tick/);
    expect(everyPrWatchedRule).toMatch(/Only a halt or an unmet Definition of Done line stops the create/);
  });

  it("fixes the order create, manifest, arm, tick, stage files read or not", () => {
    expect(everyPrWatchedRule).toMatch(/The order is fixed, and it holds when the stage files were never opened/);
    expect(everyPrWatchedRule).toMatch(/`gh pr create`, then `~\/\.muggle-ai\/muggle-do\/sessions\/<slug>\/prs\.json` written with the new PR's number, then the arm/);
    expect(everyPrWatchedRule).toMatch(/The tick never stands in for the seed or the arm/);
  });
});

const stageHandoffSection = read(FORWARD_OPEN_PRS_DOC).split(/^## Stage 8 handoff$/m)[1]?.split(/^## /m)[0] ?? "";

describe("Stage 8 runs the tick as a skill invocation", () => {
  it("invokes muggle-pr-followup, never a shell command", () => {
    expect(stageHandoffSection).toMatch(/invoke the `muggle-pr-followup` skill with `<slug> <n> --wake=stage-handoff` — a skill invocation, never a shell command/);
  });
});

const bodyChangesLine = read(FORWARD_OPEN_PRS_DOC).match(/^\s+- `## Changes` — .*$/m)?.[0] ?? "";

describe("Stage 5.5 Step 4 names a content gap in the body", () => {
  it("puts the gap under ## Changes instead of holding the PR", () => {
    expect(bodyChangesLine).toMatch(/any gap in that content/);
    expect(bodyChangesLine).toMatch(/never a reason to hold the PR back/);
  });
});

describe("Stage 5.5 Step 6 follows the create for every PR", () => {
  it("runs in the same turn as Step 5, docs-only included", () => {
    expect(seedAndArmStep).toMatch(/follows Step 5 in the same turn for every PR, docs-only and Markdown-only included/);
  });

  it("does not stop at the PR URL", () => {
    expect(seedAndArmStep).toMatch(/the PR URL in hand is not where the request ends/);
    expect(seedAndArmStep).toMatch(/never left for the user to ask for/);
  });
});
