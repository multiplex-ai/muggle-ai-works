/**
 * Static contract lint for the post-merge build decision watch.
 *
 * Under `autoBuildAfterDesign=ask` cleanup posts "start the build?" on the merged
 * design PR. The merged PR's watch used to end at the merge, so nobody polled
 * that decision and ticking an answer started nothing. Cleanup now keeps the
 * merged PR watched for that decision alone, and settles it: a start dispatches
 * the build as `always` does and finishes teardown, any other answer or the
 * watch expiring records the build not started and finishes teardown.
 */

import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { headingAnchors, sectionBody } from "./helpers/markdown-sections";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKILLS_DIR = path.resolve(__dirname, "../../../plugin/skills");
const readSkillFile = (relativePath: string): string => fs.readFileSync(path.join(SKILLS_DIR, relativePath), "utf8");

const CLEANUP = readSkillFile("do/cleanup.md");
const PROCEDURE = sectionBody(CLEANUP, /^## Procedure$/m);
const BUILD_HAND_OFF = sectionBody(CLEANUP, /^## Build hand-off$/m);
const WATCH = sectionBody(CLEANUP, /^## Build decision watch$/m);
const SETTLE = WATCH.slice(WATCH.indexOf("**Settle it**"));
const CONTRACT = readSkillFile("muggle-pr-followup/contract.md");
const POST_MERGE_TICK = sectionBody(CONTRACT, /^### Step 0\.5 — Post-merge build decision watch$/m);
const SCHEMAS = readSkillFile("muggle-pr-followup/state-schemas.md");
const RECONCILE = readSkillFile("muggle-pr-followup/reconcile.md");
const ROUTING = readSkillFile("do/input-routing.md");
const GATE = readSkillFile("muggle-preferences/preference-gates/autoBuildAfterDesign.md");

const settleStep = (stepNumber: number): string => SETTLE.match(new RegExp(String.raw`^${stepNumber}\. .*(?:\r?\n {3}.*)*`, "m"))?.[0] ?? "";

describe("cleanup keeps a merged PR watched for its open build decision", () => {
  it("starts the watch under ask, after posting the decision", () => {
    expect(PROCEDURE).toMatch(/^4\.5\. .*Under `ask`.*start the \[build decision watch\]\(#build-decision-watch\)/m);
    expect(WATCH).toContain('"build_decision_watch": { "decisions": [<each id posted>], "expires_at": <now + watcherLifetime> }');
    expect(WATCH).toContain("arm the PR's watch per");
  });

  it("bounds the watch by watcherLifetime, null only under never", () => {
    expect(WATCH).toMatch(/`1d` or `7d` past now as ISO-8601, `null` under `never`/);
  });

  it("defers teardown only while the watch holds the slot, so a merged PR with no open decision tears down as today", () => {
    const teardownStep = PROCEDURE.match(/^5\. \*\*Teardown \(`merged` only\)\.\*\*.*$/m)?.[0] ?? "";
    expect(teardownStep).toMatch(/Skipped while step 4\.5 started a build decision watch/);
    expect(teardownStep).toMatch(/Otherwise, when the PR is `merged`, run \[`\.\.\/_shared\/post-merge-cleanup\.md`\]/);
  });

  it("records the deferred teardown in the terminal record", () => {
    expect(CLEANUP).toContain("`deferred — build decision open`");
  });

  it("points the ask branch of the hand-off at the watch", () => {
    expect(BUILD_HAND_OFF).toMatch(/`ask` → .*polled by the \[build decision watch\]\(#build-decision-watch\)/);
  });
});

describe("cleanup settles the build decision", () => {
  it("records a Start the build answer as started before anything else, as always does", () => {
    expect(settleStep(2)).toMatch(/`choice=1` \(`Start the build`\) → set the entry's `startedAt` to now, as \[Build hand-off\]\(#build-hand-off\) `always` does/);
  });

  it("dispatches a started build exactly as the always hand-off does, after teardown", () => {
    expect(settleStep(4)).toMatch(/\*\*None remain\*\* → finish the teardown: run step 5/);
    expect(settleStep(5)).toMatch(/exactly as \[Build hand-off\]\(#build-hand-off\) `always` starts them/);
    expect(settleStep(5)).toContain("`resume slug=<build-slug>`");
    expect(settleStep(5)).toContain("`build design <PR url> spec=<spec path> slug=<build-slug>`");
  });

  it("records any other answer as declined and still finishes teardown", () => {
    expect(settleStep(2)).toMatch(/Any other choice, `other:` included → set `notStarted` to `declined`/);
    expect(settleStep(3)).toMatch(/Remove the settled ids from `build_decision_watch\.decisions`, deleting the key with the last one/);
  });

  it("records an expired watch as not started and tears down without starting a build", () => {
    expect(settleStep(2)).toMatch(/`choice=expired` → set `notStarted` to `expired` on each covered entry/);
    expect(WATCH).toMatch(/An expired watch never starts a build/);
  });

  it("keeps watching while another spec's decision is still open", () => {
    expect(settleStep(4)).toMatch(/\*\*Ids remain\*\* → re-arm the watch.*teardown waits for the last one/);
  });
});

describe("the watch tick and routing", () => {
  it("runs the post-merge tick on a finalized merged slot instead of a stale-tick exit", () => {
    expect(CONTRACT).toMatch(/already `merged` and `last_seen\[<pr>\]` holds a `build_decision_watch`.*run \[Step 0\.5\]\(#step-05--post-merge-build-decision-watch\)/);
    expect(headingAnchors(CONTRACT).has("step-05--post-merge-build-decision-watch")).toBe(true);
  });

  it("takes the state from the verdict script and dispatches only the build decision", () => {
    expect(POST_MERGE_TICK).toContain('pr-watch-verdict.mjs" post-merge-watch --pr-key');
    expect(POST_MERGE_TICK).toContain("`decision <id> choice=<choice> blocks=build-after-design on <pr-url> slug=<slug>`");
    expect(POST_MERGE_TICK).toContain("`decision <first listed id> choice=expired blocks=build-after-design on <pr-url> slug=<slug>`");
    expect(POST_MERGE_TICK).toMatch(/dispatches no address-reviews, rebase or fix-ci/);
    expect(POST_MERGE_TICK).toMatch(/`polling` — .*exit through \[Step 7\.5\]/);
  });

  it("routes a build-after-design answer to the cleanup settle", () => {
    expect(ROUTING).toContain("`build-after-design` → [`cleanup.md`](cleanup.md#build-decision-watch)");
    expect(headingAnchors(CLEANUP).has("build-decision-watch")).toBe(true);
  });

  it("re-arms an owned watching slot after a restart through reconcile", () => {
    expect(RECONCILE).toMatch(/finalized slot whose `last_seen\.json` holds a `build_decision_watch`.*is kept, not skipped/);
    expect(RECONCILE).toMatch(/So is a finalized merged slot with a `build_decision_watch`/);
  });
});

describe("the documented state and the gate", () => {
  it("documents build_decision_watch in last_seen.json", () => {
    expect(SCHEMAS).toContain('"build_decision_watch": { "decisions": ["<decisionId>", ...], "expires_at": "<ISO-8601-or-null>" }');
    expect(SCHEMAS).toMatch(/^- `build_decision_watch`: the one state in which a \*\*merged\*\* PR stays watched/m);
    for (const state of ["polling", "settle", "expired", "none"]) expect(SCHEMAS).toContain(`\`${state}\``);
  });

  it("describes the watch under ask and drops the no-watcher caveat", () => {
    const askSection = sectionBody(GATE, /^## Under `ask`$/m);
    expect(askSection).toMatch(/The merged PR's watch keeps polling, for that decision's answer alone/);
    expect(GATE).not.toMatch(/has no watcher/);
  });
});
