/**
 * Static contract lint for the end-to-end muggle-pr-followup experience — the
 * five steps a user actually sees when they hand a PR to the watcher:
 *
 *   1. init tracking on a PR                         (bootstrap)
 *   2. a comment — or a wave of comments — becomes    (tick, Step 3)
 *      the actionable set
 *   3. decide whether to trigger /muggle-do           (tick, Step 4)
 *      — the watcher is a dumb pipe; the *understanding* lives in /muggle-do
 *   4. after addressing, one reply per comment        (/muggle-do)
 *   5. keep polling until the PR is merged or closed  (tick, Step 2 + respawn)
 *
 * These read the prose contract; they do NOT execute the watcher (that judgment
 * lives in the LLM at runtime). Cadence/interval specifics are intentionally
 * out of scope — the blocked-cron lint owns those. What this guards is the
 * *shape of the experience*: init → detect → trigger → reply → poll-to-terminal,
 * and the watcher/executor split (watcher detects+triggers+polls; /muggle-do
 * understands+fixes+replies+respawns).
 *
 * Beyond the happy path, the later blocks guard the edges a real PR hits:
 *   - init states — the bootstrap variants (fresh / --resume / --forward-only /
 *     poll-only) and the aborts that seed nothing;
 *   - actionable vs non-actionable — the watcher's set is mechanical, the
 *     actionable-vs-ambiguous *judgment* is /muggle-do's;
 *   - race conditions — stale-fire, single-thread, orphan-safe cron id,
 *     atomic state writes;
 *   - consecutive comments / a wave arriving mid-cycle;
 *   - replies of replies — a human follow-up under a loop-marked thread;
 *   - comment kinds — file/line comments vs PR/body-only reviews.
 *
 * A regression that reworded or deleted any of these invariants trips a test,
 * which is the point: these lints exist to keep an edit to the contract from
 * silently breaking the flow.
 */

import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../..");
const SKILL_DIR = path.join(REPO_ROOT, "plugin", "skills", "muggle-pr-followup");
const DO_DIR = path.join(REPO_ROOT, "plugin", "skills", "do");
const HELPERS_DIR = path.join(
  REPO_ROOT,
  "plugin",
  "skills",
  "_shared",
  "pr-followup-helpers",
);
const GITHUB_VCS_DIR = path.join(
  REPO_ROOT,
  "plugin",
  "skills",
  "_shared",
  "vcs",
  "github",
);

function read(...segments: string[]): string {
  return fs.readFileSync(path.join(...segments), "utf8");
}

const LOOP_MARKER = "<!-- muggle-do:bot -->";

describe("Step 1 — init tracking on a PR (bootstrap)", () => {
  const bootstrap = read(SKILL_DIR, "bootstrap.md");

  it("takes a GitHub PR URL as its required first argument", () => {
    expect(bootstrap).toMatch(
      /https\?:\/\/github\\\.com\/\[\^\/]\+\/\[\^\/]\+\/pull\/\\d\+/,
    );
    // The URL is what distinguishes bootstrap from a tick — it must be required.
    expect(bootstrap).toMatch(/required/i);
  });

  it("seeds all four session-state files before it arms the watcher", () => {
    const seedStep = bootstrap.slice(bootstrap.indexOf("### Step 7"));
    for (const file of [
      "prs.json",
      "last_seen.json",
      "cron.json",
      "state.md",
    ]) {
      expect(
        seedStep.includes(file),
        `bootstrap Step 7 does not seed ${file}`,
      ).toBe(true);
    }
  });

  it("starts the tracker at tick zero and unblocked", () => {
    expect(bootstrap).toMatch(/idle_tick_count:\s*0/);
    // A fresh tracker has no durable human-block — the blocked object is omitted.
    expect(bootstrap).toMatch(/starts unblocked/i);
  });

  it("dispatches the first watcher as the last action of the turn", () => {
    // Interval is out of scope here; anchor on the dispatch shape, not the cadence.
    expect(bootstrap).toMatch(/muggle-pr-followup <slug> <n>/);
    expect(bootstrap).toMatch(/last action/i);
  });

  it("catches feedback that already exists on the PR (watermark defaults to 0)", () => {
    // The common case: the user left comments, THEN starts tracking. Default
    // lastBodyReviewId = 0 so the first tick picks up existing body-only reviews.
    expect(bootstrap).toMatch(/lastBodyReviewId\s*=\s*0/);
    // Line-comment threads are picked up from live state regardless of the flag.
    expect(bootstrap).toMatch(
      /does \*\*not\*\* affect line-comment threads.*live thread state/s,
    );
  });
});

describe("Step 2 — a comment, or a wave of comments, becomes the actionable set", () => {
  const contract = read(SKILL_DIR, "contract.md");
  const actionableStep = contract.slice(
    contract.indexOf("### Step 3"),
    contract.indexOf("### Step 4"),
  );

  it("derives the trigger from LIVE thread state, not a stored cursor", () => {
    expect(actionableStep).toMatch(
      /current provider state.*not a stored .*cursor/,
    );
    expect(actionableStep).toMatch(/from live thread state/i);
  });

  it("marks a thread actionable when unresolved and unanswered by the loop — outdated does NOT exclude", () => {
    expect(actionableStep).toMatch(/isResolved == false/);
    expect(actionableStep.includes(LOOP_MARKER)).toBe(true);
    // An outdated thread can still hold an unanswered question; the gate is
    // resolution + marker, never outdatedness.
    expect(actionableStep).not.toMatch(/isOutdated == false/);
    expect(actionableStep).toMatch(/[Oo]utdatedness is \*\*not\*\* a gate/);
  });

  it("classifies by the loop marker, never by the comment author", () => {
    // Classifying by author.login would mis-handle a human reply on a loop
    // thread and re-fire on the loop's own comments.
    expect(actionableStep).toMatch(/never\s+`author\.login`/);
  });

  it("unions two sources — line-comment threads AND body-only reviews", () => {
    expect(actionableStep).toMatch(/two sources, unioned/i);
    expect(actionableStep).toMatch(/\(a\)\s*Actionable threads/i);
    expect(actionableStep).toMatch(/\(b\)\s*Actionable body-only reviews/i);
  });

  it("collapses a wave into the dedup'd union of owning review ids", () => {
    // A wave of N comments on one review is still one dispatch: the watcher
    // decides *that* there is work, /muggle-do re-enumerates the threads.
    expect(actionableStep).toMatch(/dedup'?d union is the dispatch list/i);
    const dispatchStep = contract.slice(
      contract.indexOf("### Step 4"),
      contract.indexOf("### Step 5"),
    );
    expect(dispatchStep).toMatch(/decide \*?that\*? there is work/i);
  });
});

describe("Step 3 — decide whether to trigger /muggle-do (watcher triggers; understanding lives in mdo)", () => {
  const contract = read(SKILL_DIR, "contract.md");
  const addressReviews = read(DO_DIR, "address-reviews.md");

  it("the watcher is a dumb pipe — it dispatches and exits, never classifies/replies/escalates", () => {
    expect(contract).toMatch(
      /does not classify.*post replies.*escalate|does not classify, fix, resolve, rebase, amend requirements, post replies, run cycles, or escalate/s,
    );
  });

  it("a non-empty actionable set dispatches /muggle-do address-reviews", () => {
    const dispatchStep = contract.slice(
      contract.indexOf("### Step 4"),
      contract.indexOf("### Step 5"),
    );
    expect(dispatchStep).toMatch(/actionable set is non-empty.*dispatch/i);
    expect(dispatchStep).toMatch(
      /muggle-do address reviews .* on <pr-url> slug=<slug>/,
    );
  });

  it("reviews preempt CI — feedback is handled before the branch/CI checks", () => {
    const dispatchStep = contract.slice(
      contract.indexOf("### Step 4"),
      contract.indexOf("### Step 5"),
    );
    expect(dispatchStep).toMatch(/[Rr]eviews preempt CI/);
    // Ordering invariant: the dispatch step precedes the branch/CI steps.
    expect(contract.indexOf("### Step 4")).toBeLessThan(
      contract.indexOf("### Step 5"),
    );
    expect(contract.indexOf("### Step 5")).toBeLessThan(
      contract.indexOf("### Step 6"),
    );
  });

  it("single-thread: the watcher stops its own cron before dispatch so no tick overlaps a cycle", () => {
    const dispatchStep = contract.slice(
      contract.indexOf("### Step 4"),
      contract.indexOf("### Step 5"),
    );
    expect(dispatchStep).toMatch(/Stop this watcher \(single-thread\)/i);
    expect(dispatchStep).toMatch(/respawns the watcher/i);
  });

  it("the *understanding* (actionable vs ambiguous) is /muggle-do's job, and ambiguous escalates to the user", () => {
    expect(addressReviews).toMatch(/### Step 2 — Classify each review/);
    expect(addressReviews).toMatch(/actionable_review_ids/);
    expect(addressReviews).toMatch(/ambiguous_review_ids/);
    // Ambiguous is not silently dropped — it is escalated for the user to clarify.
    const ambiguousStep = addressReviews.slice(
      addressReviews.indexOf("### Step 3 — Handle ambiguous"),
      addressReviews.indexOf("### Step 4 — Handle actionables"),
    );
    expect(ambiguousStep).toMatch(/escalat/i);
    expect(ambiguousStep).toMatch(/user clarifies on GitHub/i);
  });
});

describe("Step 4 — after addressing, reply per comment", () => {
  const addressReviews = read(DO_DIR, "address-reviews.md");
  const perCommentReplies = read(DO_DIR, "per-comment-replies.md");
  const contract = read(SKILL_DIR, "contract.md");

  it("address-reviews posts replies via the per-comment step after the push", () => {
    expect(addressReviews).toMatch(/per-comment-replies\.md/);
    const replyStep = addressReviews.slice(
      addressReviews.indexOf("4f"),
    );
    expect(replyStep).toMatch(/One reply per comment|reply per comment/i);
  });

  it("each comment gets its own threaded reply — never a single per-review summary", () => {
    expect(perCommentReplies).toMatch(/One reply per line comment/);
    expect(perCommentReplies).toMatch(/No per-review summary reply/i);
  });

  it("every reply carries the loop marker (that is what makes the thread stop being actionable)", () => {
    expect(perCommentReplies.includes(LOOP_MARKER)).toBe(true);
    expect(perCommentReplies).toMatch(/marker.*identifies.*loop-authored/i);
    // Echo protection is intrinsic to the marker — assert the wiring exists.
    expect(fs.existsSync(path.join(HELPERS_DIR, "echo-skip.md"))).toBe(true);
    expect(read(HELPERS_DIR, "echo-skip.md").includes(LOOP_MARKER)).toBe(true);
    // The contract explains why: once the loop replies, the thread's newest
    // comment is the loop's own, so it drops out of the next tick's set.
    expect(contract).toMatch(/marker rule makes echo intrinsic/i);
  });

  it("a tick posts only decision receipts and a block's one reminder — replies are strictly /muggle-do's", () => {
    const output = contract.slice(contract.indexOf("## Output"));
    expect(output).toMatch(/On the PR, a tick posts only the receipt `muggle decision read` writes for an answered decision \(Step 3\.6\) and a block's one reminder when no decision comment stands in for it/);
    expect(output).toMatch(/Nothing else — never a question/);
  });

  it("Step 3.6 reads PR decisions and dispatches the blocks directive", () => {
    const decisionStep = contract.slice(
      contract.indexOf("### Step 3.6 — Decisions answered on the PR"),
      contract.indexOf("### Step 4 —"),
    );
    expect(decisionStep).toMatch(/muggle decision read --slot <abs slot> --repo <owner\/repo> --pr <n>/);
    expect(decisionStep).toMatch(/An unanswered decision blocks only its own work/);
    expect(decisionStep).toMatch(/\*\*due\*\* when its state is `answered` or `defaulted` and `followup\.log` has no `decision-dispatched id=<id>` line/);
    expect(decisionStep).toMatch(/`preflight` — nothing to dispatch/);
    expect(decisionStep).toMatch(/`bootstrap-context` — the watcher's own/);
    expect(decisionStep).toMatch(/\(`e2e-decision`, `e2e-project`, `owner-request`, `fix-ci`, `rebase`, `replies`, `reviews`\) — the first one dispatches, and the tick ends there/);
    expect(decisionStep).toMatch(/muggle-do decision <id> choice=<choice> blocks=<directive> on <pr-url> slug=<slug>/);
    expect(decisionStep).toMatch(/cancel its cron exactly as in Step 4/);
  });
});

describe("Step 5 — keep polling until the PR is merged or closed", () => {
  const contract = read(SKILL_DIR, "contract.md");
  const addressReviews = read(DO_DIR, "address-reviews.md");
  const respawnWatcher = read(DO_DIR, "respawn-watcher.md");

  it("a merged or closed PR finalizes the slot and stops future ticks", () => {
    const terminationStep = contract.slice(
      contract.indexOf("### Step 2 — Termination check"),
      contract.indexOf("### Step 2.5"),
    );
    expect(terminationStep).toMatch(/MERGED.*CLOSED|MERGED` or `CLOSED/s);
    expect(terminationStep).toMatch(/finalize\.md/i);
    expect(terminationStep).toMatch(/no future ticks fire/i);
  });

  it("an open PR keeps polling — every /muggle-do cycle respawns the watcher unless it went terminal", () => {
    // The respawn is the "keep polling" guarantee: terminal is the ONLY skip.
    expect(respawnWatcher).toMatch(/merged or closed/i);
    expect(respawnWatcher).toMatch(/every.{0,40}exit/i);
    // address-reviews routes its respawn through the shared helper, and every
    // exit path in the cycle lands there — so an open PR is never left un-watched.
    expect(addressReviews).toMatch(/respawn-watcher\.md/);
    const respawnStep = addressReviews.slice(
      addressReviews.indexOf("### Step 6 — Respawn"),
    );
    expect(respawnStep).toMatch(/[Ee]very.*exit path.*lands here/);
    expect(respawnStep).toMatch(/never left un-?watched/i);
  });

  it("an idle tick is not a stop — it re-fires and keeps watching", () => {
    const idleStep = contract.slice(contract.indexOf("### Step 7 — Idle"));
    // A transient idle increments the counter and the next tick fires again.
    expect(idleStep).toMatch(/idle_tick_count/);
    expect(idleStep).toMatch(/next tick fires/i);
  });
});

describe("Init states — the tracker seeds correctly across bootstrap variants", () => {
  const bootstrap = read(SKILL_DIR, "bootstrap.md");

  it("--resume refreshes the head SHA but preserves the cursor (never re-processes handled feedback)", () => {
    const idempotency = bootstrap.slice(
      bootstrap.indexOf("### Step 5"),
      bootstrap.indexOf("### Step 6"),
    );
    expect(idempotency).toMatch(/--resume/);
    expect(idempotency).toMatch(/refresh.*head_sha/i);
    expect(idempotency).toMatch(/leave `?last_seen\.json`? untouched/i);
  });

  it("--forward-only pins the body-only watermark but never hides live line-comment threads", () => {
    const watermarkStep = bootstrap.slice(
      bootstrap.indexOf("### Step 6"),
      bootstrap.indexOf("### Step 6.5"),
    );
    expect(watermarkStep).toMatch(/--forward-only/);
    expect(watermarkStep).toMatch(/max\(id\)|highest/i);
    // The forward-only flag must not suppress existing line-comment threads.
    expect(watermarkStep).toMatch(/always picked up from thread state/i);
  });

  it("a poll-only seed (no testable surface / unsettled context) is a clean E2E skip, never an abort", () => {
    // No web surface, or a context detection cannot settle, must NOT kill the watcher.
    const contextStep = bootstrap.slice(
      bootstrap.indexOf("### Step 6.5"),
      bootstrap.indexOf("### Step 7 —"),
    );
    expect(contextStep).toMatch(/No prompt, ever\./);
    expect(contextStep).toMatch(/seed poll-only and owe the context decision \(Step 7\.5\)/);
    expect(contextStep).toMatch(/Never abort the watcher over validation/);
    expect(bootstrap).toMatch(/missing block is a clean E2E skip/i);
    expect(bootstrap).not.toMatch(/question[ -]tool/);
  });

  it("an unsettled context becomes a bootstrap-context decision posted before arming", () => {
    const decisionStep = bootstrap.slice(
      bootstrap.indexOf("### Step 7.5"),
      bootstrap.indexOf("### Step 8"),
    );
    expect(decisionStep).toMatch(/Post it before arming, so the arm watches it/);
    expect(decisionStep).toMatch(/muggle decision post .*--id bootstrap-context .*--option "local-e2e — [^"]+" --option "staging-replay — [^"]+" --option "unit-only — [^"]+" --option "skip — [^"]+" --default 4 --blocks bootstrap-context/s);
    expect(decisionStep).toMatch(/The watcher runs poll-only until it is answered/);
    const invariants = bootstrap.slice(bootstrap.indexOf("## Invariants"));
    expect(invariants).toMatch(/Bootstrap never prompts in the session/);
  });

  it("the terminal/slot-conflict/malformed aborts seed nothing on disk", () => {
    const invariants = bootstrap.slice(bootstrap.indexOf("## Invariants"));
    // A refused init leaves no half-written slot behind.
    expect(invariants).toMatch(/malformed URL/i);
    expect(invariants).toMatch(/terminal PR/i);
    expect(invariants).toMatch(/slot conflict/i);
    expect(invariants).toMatch(/leave nothing on disk/i);
  });
});

describe("Actionable vs non-actionable comments — the watcher's set is mechanical; the judgment is /muggle-do's", () => {
  const contract = read(SKILL_DIR, "contract.md");
  const stateSchemas = read(SKILL_DIR, "state-schemas.md");
  const addressReviews = read(DO_DIR, "address-reviews.md");

  it("the watcher's 'actionable' is purely mechanical — unresolved AND unmarked (outdated does NOT exclude)", () => {
    const actionableStep = contract.slice(
      contract.indexOf("### Step 3"),
      contract.indexOf("### Step 4"),
    );
    // Resolved or loop-marked comments are non-actionable to the watcher;
    // outdatedness is deliberately not a gate — the moved line still carries
    // the unanswered question.
    expect(actionableStep).toMatch(/isResolved == false/);
    expect(actionableStep.includes(LOOP_MARKER)).toBe(true);
    expect(actionableStep).not.toMatch(/isOutdated == false/);
  });

  it("the smart part — actionable vs ambiguous — is decided inside /muggle-do, not the watcher", () => {
    // "let mdo do the smart part": the watcher hands over ids; mdo classifies.
    expect(addressReviews).toMatch(/### Step 2 — Classify each review/);
    expect(addressReviews).toMatch(/- \*\*Actionable\*\*/);
    expect(addressReviews).toMatch(/- \*\*Ambiguous\*\*/);
  });

  it("a non-actionable (ambiguous) review is escalated once and never re-dispatched", () => {
    // The watcher excludes escalated_review_ids so the user isn't re-pestered.
    expect(stateSchemas).toMatch(
      /escalated_review_ids.*never re-dispatched/s,
    );
    const bodyOnly = contract.slice(
      contract.indexOf("**(b) Actionable body-only reviews"),
    );
    expect(bodyOnly).toMatch(/∉ .*escalated_review_ids/);
    // /muggle-do routes ambiguous to the user, who clarifies with a new review.
    expect(addressReviews).toMatch(/user clarifies on GitHub/i);
  });
});

describe("Edge case — race conditions (no overlap, no lost update, no orphan)", () => {
  const contract = read(SKILL_DIR, "contract.md");

  it("a stale (queued) tick after finalize is a no-op stale-tick, never a re-dispatch", () => {
    const guard = contract.slice(
      contract.indexOf("### Step 0"),
      contract.indexOf("### Step 1"),
    );
    // Cron fires can drain after cancellation; a terminal slot must not re-act.
    expect(guard).toMatch(/already `?merged`? or `?closed`?/i);
    expect(guard).toMatch(/stale-tick/);
    expect(guard).toMatch(/Do not re-fetch or re-finalize/i);
  });

  it("single-thread: the watcher cancels its own cron before dispatch so no tick overlaps a cycle", () => {
    expect(contract).toMatch(/no tick overlaps a running cycle/i);
    expect(contract).toMatch(/exactly one cron ever/i);
  });

  it("every tick self-records the cron id so a job-list-blind orphan stays deletable", () => {
    const guard = contract.slice(
      contract.indexOf("### Step 0"),
      contract.indexOf("### Step 1"),
    );
    expect(guard).toMatch(/record-cron-id\.md/);
    expect(guard).toMatch(/every tick/i);
    expect(guard).toMatch(/blinds the job list/i);
  });

  it("session JSON is a whole-file atomic write, never a partial Edit (no torn/dropped update)", () => {
    const writing = contract.slice(
      contract.indexOf("## Writing state"),
      contract.indexOf("## Procedure"),
    );
    expect(writing).toMatch(/whole-file rewrite/i);
    expect(writing).toMatch(/[Nn]ever.*Edit tool/);
    expect(writing).toMatch(/silently fails|drops the update/i);
  });
});

describe("Edge case — consecutive comments / a wave arriving mid-cycle", () => {
  const contract = read(SKILL_DIR, "contract.md");
  const addressReviews = read(DO_DIR, "address-reviews.md");

  it("each tick re-derives the actionable set from live state, so a comment landing during a cycle is caught next tick", () => {
    const actionableStep = contract.slice(
      contract.indexOf("### Step 3"),
      contract.indexOf("### Step 4"),
    );
    // No stored cursor to fall behind — the set is recomputed from provider state.
    expect(actionableStep).toMatch(/current provider state/);
    expect(actionableStep).toMatch(/from live thread state/i);
  });

  it("/muggle-do re-derives the threads itself, so the watcher's dispatch list need not be exhaustive", () => {
    const dispatchStep = contract.slice(
      contract.indexOf("### Step 4"),
      contract.indexOf("### Step 5"),
    );
    expect(dispatchStep).toMatch(/re-derives the unresolved threads itself/i);
    // address-reviews treats live unresolved-thread state as the authority.
    expect(addressReviews).toMatch(
      /unresolved thread state, not any review-id watermark, is the authority/i,
    );
  });

  it("a dispatch resets idle_tick_count so bursty activity restarts the responsive cadence", () => {
    const dispatchStep = contract.slice(
      contract.indexOf("### Step 4"),
      contract.indexOf("### Step 5"),
    );
    expect(dispatchStep).toMatch(/Reset `?last_seen\.idle_tick_count`? to 0/);
  });
});

describe("Edge case — replies of replies (thread follow-ups re-open a thread)", () => {
  const contract = read(SKILL_DIR, "contract.md");
  const addressReviews = read(DO_DIR, "address-reviews.md");

  it("classification keys on the NEWEST comment — a human reply under a loop-marked thread re-opens it", () => {
    const actionableStep = contract.slice(
      contract.indexOf("### Step 3"),
      contract.indexOf("### Step 4"),
    );
    // newest lacks marker → actionable again; newest is the loop's → not.
    expect(actionableStep).toMatch(/newest comment lacks the loop marker/i);
    expect(actionableStep).toMatch(/newest comment is the loop's own/i);
  });

  it("/muggle-do addresses that marker-less follow-up from thread state, not a review-id watermark", () => {
    expect(addressReviews).toMatch(
      /how a human thread follow-up \(a marker-less reply\) gets addressed/i,
    );
  });

  it("the loop's own reply is the newest → the thread drops out (no self-recursion)", () => {
    const actionableStep = contract.slice(
      contract.indexOf("### Step 3"),
      contract.indexOf("### Step 4"),
    );
    expect(actionableStep).toMatch(/no self-recursion/i);
  });
});

describe("Edge case — comment kinds (file/line comments vs PR/body-only reviews)", () => {
  const contract = read(SKILL_DIR, "contract.md");
  const perCommentReplies = read(DO_DIR, "per-comment-replies.md");
  const addressReviews = read(DO_DIR, "address-reviews.md");

  it("file/line comments are derived from live thread state and replied to inline in-thread", () => {
    const actionableStep = contract.slice(
      contract.indexOf("### Step 3"),
      contract.indexOf("### Step 4"),
    );
    expect(actionableStep).toMatch(/unresolved review threads/i);
    // The reply is a nested reply on the line comment, in context. The endpoint
    // itself lives in the shared recipe the step delegates to.
    expect(perCommentReplies).toMatch(/nested reply on the line comment/i);
    expect(read(GITHUB_VCS_DIR, "reply-line-comment.md")).toMatch(
      /comments\/<comment-id>\/replies/,
    );
  });

  it("PR/body-only reviews are gated by the narrow watermark and answered via a top-level reference", () => {
    const bodyOnly = contract.slice(
      contract.indexOf("**(b) Actionable body-only reviews"),
    );
    expect(bodyOnly).toMatch(/no line comments/i);
    expect(bodyOnly).toMatch(/id > last_seen\.lastBodyReviewId/);
    // GitHub has no reply endpoint for a review body → top-level reference comment.
    const bodyReplyStep = perCommentReplies.slice(
      perCommentReplies.indexOf("### Step 3"),
    );
    expect(bodyReplyStep).toMatch(/top-level/i);
    expect(bodyReplyStep).toMatch(/Re: review #<review_id>/);
  });

  it("both comment kinds fold into one dispatch and one /muggle-do batch", () => {
    const assemble = addressReviews.slice(
      addressReviews.indexOf("### Step 1"),
      addressReviews.indexOf("### Step 2"),
    );
    expect(assemble).toMatch(/combined into one batch|one combined batch/i);
  });
});

describe("Ambiguous feedback — a decision on the PR the owner's answer resumes", () => {
  const addressReviews = read(DO_DIR, "address-reviews.md").replace(/\r\n/g, "\n");
  const inputRouting = read(DO_DIR, "input-routing.md").replace(/\r\n/g, "\n");
  const classify = read(HELPERS_DIR, "classify.md").replace(/\r\n/g, "\n");
  const unresolvedThreads = read(GITHUB_VCS_DIR, "unresolved-threads.md").replace(/\r\n/g, "\n");
  const stateSchemas = read(SKILL_DIR, "state-schemas.md").replace(/\r\n/g, "\n");
  const decisionChannels = read(REPO_ROOT, "plugin", "skills", "_shared", "decision-channels.md").replace(/\r\n/g, "\n");
  const blockedReminder = read(SKILL_DIR, "output-templates", "blocked-reminder.md").replace(/\r\n/g, "\n");
  const escalation = read(SKILL_DIR, "output-templates", "escalation.md").replace(/\r\n/g, "\n");
  const ambiguousStep = addressReviews.slice(
    addressReviews.indexOf("### Step 3 — Handle ambiguous"),
    addressReviews.indexOf("### Step 4 — Handle actionables"),
  );
  const resumeSection = addressReviews.slice(
    addressReviews.indexOf("## Resuming on an answer"),
    addressReviews.indexOf("## Design-adjustment escalation"),
  );

  it("posts one pinned PR decision per ambiguous review, copied into its threads, with leave as is and no default", () => {
    expect(ambiguousStep).toContain("--id review-<review id> --channel pr");
    expect(ambiguousStep).toContain("--thread <line comment id>");
    expect(ambiguousStep).toContain("--blocks reviews");
    expect(ambiguousStep).toContain('--option "leave as is');
    const postCommand = ambiguousStep.slice(ambiguousStep.indexOf("```sh"), ambiguousStep.indexOf("```", ambiguousStep.indexOf("```sh") + 5));
    expect(postCommand).not.toContain("--default");
    expect(ambiguousStep).toContain("It has no `--default`");
    expect(ambiguousStep).toContain("--id conversation-<comment id>");
    expect(ambiguousStep).toContain("MUGGLE_REPLY_SKIP: <comment-id> decision review-<review id> posted");
  });

  it("keeps GitLab on the session-only path, the decision CLI being GitHub-only", () => {
    expect(ambiguousStep).toMatch(/\*\*`gitlab`\*\* — the decision CLI is GitHub-only/);
    expect(escalation).toContain("- review-<id> — review #<id> from <login>: <decision-url>");
  });

  it("routes a reviews answer to the resume section, which no-ops a stale answer and always respawns", () => {
    expect(inputRouting).toContain("`reviews` → [`address-reviews.md`](address-reviews.md#resuming-on-an-answer)");
    expect(resumeSection).toMatch(/no longer in `last_seen\.escalated_review_ids`.*stale.*do no work: go to Step 6/s);
    expect(resumeSection).toMatch(/\*\*Leave as is\*\*/);
    expect(resumeSection).toMatch(/Each reply names the interpretation it acted on/);
    expect(resumeSection).toMatch(/every path above ends there/);
  });

  it("clears an escalated review once a later round answers one of its threads", () => {
    expect(addressReviews).toMatch(/`last_seen\.escalated_review_ids` loses every id whose thread this round answered/);
    expect(stateSchemas).toMatch(/an id leaves the list when that decision's answer is handled, or when a later round answers a thread the review owns/);
  });

  it("treats a thread reply rejecting the loop's own proposal as actionable, and narrows the ambiguous example", () => {
    expect(classify).toMatch(/A thread reply's target includes the loop's newest reply in that thread/);
    expect(classify).toContain("Not feeling like the right fix. Fixing one problem while creating new.");
    expect(classify).toMatch(/"this is wrong" with no target or direction — nothing in its thread either/);
  });

  it("reads a thread answer command as a decision answer, never as thread feedback", () => {
    expect(unresolvedThreads).toMatch(/\*\*Awaiting a decision's answer\*\*/);
    expect(addressReviews).toMatch(/a thread whose newest comment is a decision-answer command/);
    expect(decisionChannels).toMatch(/A decision posted with `--thread` also takes `\/muggle <n>`/);
    expect(stateSchemas).toContain('"threadCommentIds": [<int>, ...]');
    expect(stateSchemas).toMatch(/`reviews`, `bootstrap-context` or `preflight`/);
    expect(blockedReminder).toContain("answer the decision on the PR or in its thread. → <decision-url>");
  });
});
