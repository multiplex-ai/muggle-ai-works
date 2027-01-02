---
mandatoryStages:
  - respawn-watcher.md
  - audit-trail.md
  - ../_shared/telemetry-events/muggle-do-cycle.md
---

# Address-Reviews Orchestrator

The entry procedure for `muggle-do`'s **address-reviews** mode — invoked by the watcher loop ([`../muggle-pr-followup/contract.md`](../muggle-pr-followup/contract.md)) when new submitted reviews or PR conversation comments land on a PR. Orchestrates the cycle: read reviews → classify → execute work on actionables → escalate ambiguous → push and refresh PR → reply per comment → resolve-reminder → respawn watcher.

## Turn preamble

```
**muggle-do address-reviews** — handling <count> review(s) on <owner>/<repo>#<n>.
```

## Input

`$ARGUMENTS` carries:
- PR URL: `<owner>/<repo>#<n>` derivable from the URL.
- Session slug: `<slug>`.
- Owning review ids: zero or more integers (the reviews whose actionable threads or body-only feedback the watcher flagged).
- Conversation comment ids (GitHub only): zero or more integers after the keyword `conversation` — top-level PR comments the watcher flagged. At least one of the two lists is non-empty.

Exact phrasing comes from the watcher's dispatch (see [`../muggle-pr-followup/contract.md`](../muggle-pr-followup/contract.md)). Parse all four out of the directive text.

## Inputs from disk

Read from `~/.muggle-ai/muggle-do/sessions/<slug>/`:

- `prs.json` — to locate the PR's local checkout path (the `repo` field maps to a configured local repo) and capture `head_sha_before`.
- `last_seen.json` — for `pushed_shas[]` (used by the resolve-reminder stage) and to update `lastBodyReviewId` and `lastConversationCommentId`.
- `state.md` — for the cached `loop_user` login (used by resolve-reminder thread classification).

## Procedure

### Step 0 — Track the default branch

Before assembling work, rebase onto the latest default branch so the cycle addresses reviews against current master, not a stale base. Run [`../_shared/sync-branch-with-base.md`](../_shared/sync-branch-with-base.md) — gated by [`autoRebase`](../muggle-preferences/preference-gates/autoRebase.md), fires only when `behind > 0`. Conflict handling follows [`autoResolveConflicts`](../muggle-preferences/preference-gates/autoResolveConflicts.md), resolved from the configured preference rather than an assumed default: `always` resolves behind the verify-or-rollback gate; `never` aborts and escalates (`kind: "rebase-conflict"`). If the rebase escalates, stop the cycle — do not push, do not address reviews — but **skip to Step 6 to respawn the watcher**. Escalating the rebase does not end the PR; the poller must keep running (it will remind on the `conflict_escalated` block), so skipping respawn here is exactly the silent-stop bug [`respawn-watcher.md`](respawn-watcher.md) exists to prevent.

### Step 1 — Assemble the work set

Resolve the provider per [`../_shared/vcs/detect-vcs.md`](../_shared/vcs/detect-vcs.md), then assemble.

**`github`** — three sources, combined into one batch (dedupe by comment id within each id space):

**(a) The dispatched reviews.** For each review id in the input:

- Fetch reviews per [`../_shared/vcs/github/submitted-reviews.md`](../_shared/vcs/github/submitted-reviews.md) (no watermark; filter to the specific id).
- Fetch its line comments per [`../_shared/vcs/github/line-comments-for-review.md`](../_shared/vcs/github/line-comments-for-review.md).

**(b) Unaddressed comments on every unresolved thread.** Fetch unresolved threads per [`../_shared/vcs/github/unresolved-threads.md`](../_shared/vcs/github/unresolved-threads.md). For each thread classified **unaddressed human comment** — newest comment lacks the loop marker `<!-- muggle-do:bot -->` ([`loop-signature.md`](../_shared/pr-followup-helpers/loop-signature.md)) and post-dates the loop's last marked reply — add it to the batch — unresolved thread state, not any review-id watermark, is the authority here. This is how a human thread follow-up (a marker-less reply) gets addressed. **Exclude** comments whose review id is in `last_seen.escalated_review_ids` — paused awaiting the user, not re-work — and a thread whose newest comment is a decision-answer command (`/muggle <n>`, `/muggle other: <text>` or the id-qualified form): it answers the decision copied into that thread, and Step 3.6 of the tick settles it.

**(c) Conversation comments.** Fetch top-level PR comments per [`../_shared/vcs/github/conversation-comments.md`](../_shared/vcs/github/conversation-comments.md) and add every actionable one — past `last_seen.lastConversationCommentId`, not escalated, not muggle's own or a bot's, author in the allow-list. The dispatched conversation ids are a subset; a comment landing after the watcher's read is swept in the same way. Record the highest id this read returned as `conversation_snapshot_id` — the wave's snapshot for Step 5 and the watermark advance, captured before any reply is posted.

Group (a), (b) and (c) into one combined batch.

**Claim each thread in the batch.** Claiming is what records that this round took the thread as work; the reply gate settles from claims, not from whether a push happened. Release the claims when the round ends. A claim whose holder died is not a claim — the entry reads unprocessed again and the next round re-claims it — so a crashed round leaves nothing to clean up.

**`gitlab`** — single source (no review-id watermark; discussion state is the sole authority). Fetch unresolved discussions per [`../_shared/vcs/gitlab/unresolved-discussions.md`](../_shared/vcs/gitlab/unresolved-discussions.md) (drop to [`../_shared/vcs/gitlab/mr-discussions.md`](../_shared/vcs/gitlab/mr-discussions.md) for raw notes where classification needs them). The input ids are discussion ids; the batch is every discussion classified **unaddressed human comment** — newest note lacks the marker and post-dates the loop's last marked note. **Exclude** discussions whose id is in `last_seen.escalated_review_ids`. A discussion is the unit of work in place of GitHub's review + line-comment pair.

### Step 2 — Classify each review

Apply the user's [artifact taste](../_shared/artifact-taste.md) to every change and reply; it shapes how each comment is answered.

Apply the classify rule in [`../_shared/pr-followup-helpers/classify.md`](../_shared/pr-followup-helpers/classify.md). Two outcomes per review:

- **Actionable** — at least one concrete change request, or an answerable question with a target.
- **Ambiguous** — no actionable signal.

Build two sets: `actionable_review_ids` and `ambiguous_review_ids`. Their union is the input list.

Classify each **conversation comment** on its own, as a body-only review, with one more outcome from [`classify.md`](../_shared/pr-followup-helpers/classify.md#conversation-comments): **informational** — nothing asked of the PR (thanks, approval, a status note, an exchange between other people). Build `actionable_conversation_ids`, `ambiguous_conversation_ids` and `informational_conversation_ids`. An informational comment gets no reply and no escalation; Step 5 folds it into the watermark.

### Step 3 — Handle ambiguous (if any)

**`github`** — each ambiguous review and conversation comment becomes one decision on the PR, posted with `--channel pr` whatever the owner's `decisionChannel`: the reviewer spoke on the PR, and the question stays where they can see it. It has no `--default`: the interpretation is the one thing the round could not guess, so nothing applies one on a timer.

For each id in `ambiguous_review_ids`:

1. Append it to `last_seen.escalated_review_ids` so the watcher won't re-dispatch it.
2. Post its decision, one `--thread` per line comment the review left (none for a body-only review):
   ```sh
   muggle decision post --slot <abs slot> --repo <owner/repo> --pr <n> --id review-<review id> --channel pr \
     --thread <line comment id> [--thread <line comment id> ...] \
     --question "Review <review id> from <login> reads two ways: \"<quoted comment>\". Which did you mean?" \
     --option "<interpretation 1> — muggle-do <what it changes>" \
     --option "<interpretation 2> — muggle-do <what it changes>" \
     --option "leave as is — muggle-do replies that nothing changes" \
     --blocks reviews
   ```
   The options are the competing interpretations, each saying what the round will change, then **leave as is**, always last. `--thread` copies the question into each thread, loop-signed, so the reviewer sees it where they commented and the owner can answer there.
3. Run `echo "MUGGLE_REPLY_SKIP: <comment-id> decision review-<review id> posted"` naming its comment ids. The copy is posted by the CLI, which the reply gate does not see, so it would otherwise hold the turn open waiting on a reply. The deferral is recorded against those comments durably, so it still holds after this session ends; a marker naming no tracked comment falls back to a session-wide skip.

For each id in `ambiguous_conversation_ids`, append it to `last_seen.escalated_conversation_comment_ids` and post its decision the same way, `--id conversation-<comment id>`, the question quoting and linking the comment, with no `--thread`. No reply-skip marker is needed: the reply gate tracks review threads, not conversation comments.

Act on each `post` line per [`../_shared/decision-channels.md`](../_shared/decision-channels.md). A post that fails leaves its id escalated; name the failure in the session message.

**`gitlab`** — the decision CLI is GitHub-only. Append each ambiguous discussion id to `last_seen.escalated_review_ids` and run the reply-skip marker naming its discussion ids, as above, with reason `deferred to the user`.

Emit **one** terminal escalation message (not one per ambiguous review or comment) per [`../muggle-pr-followup/output-templates/escalation.md`](../muggle-pr-followup/output-templates/escalation.md) (ambiguous template): one line per posted decision on GitHub, the full listing on GitLab. Emit an event with `kind: "ambiguous-review"` per [`../_shared/telemetry-events/muggle-do-escalation.md`](../_shared/telemetry-events/muggle-do-escalation.md).

The user clarifies on GitHub: by answering the decision, which resumes here at [Resuming on an answer](#resuming-on-an-answer), or by submitting a new review or conversation comment, which the next watcher tick picks up. An unanswered decision blocks only its own review or comment; the rest of the batch goes on to Step 4.

### Step 4 — Handle actionables (if any)

If `actionable_review_ids` and `actionable_conversation_ids` are both empty, skip the rest of Step 4, apply Step 5's watermark writes, then proceed to Step 5.5 (resolve-reminder) and Step 6. Otherwise:

Before any edits, ensure the PR's branch workspace is the working directory. If `state.md` carries a `worktreePath` (forward-mode session), use it. Otherwise materialize the PR branch per [`../_shared/pr-branch-worktree.md`](../_shared/pr-branch-worktree.md) — the single owner of checking out a PR branch in isolation — so a bootstrap or auto-track watcher never edits the user's live checkout. If the resolved tree is dirty with unrelated work, escalate per Step 7 rather than editing it.

#### 4a. Flatten the work

The actionable reviews and conversation comments together carry a flat list of change items, one per line comment plus any directive in a review body or conversation comment. Each item is design, code logic, or test in nature; the cycle does **not** treat each item as a separate cycle iteration — it plans them together and runs the work **once** for the whole batch.

#### 4b. Apply design + code-logic changes

Record `pre_cycle_sha` per [`cycle-size.md`](cycle-size.md) before the first edit. Invoke [`build.md`](build.md) with the review-derived requirements: for each comment, what to change and where. `build.md` makes the edits in the working tree but does not commit.

If `build.md` reports that the requested work requires rethinking the design (e.g. the requested change conflicts with a load-bearing invariant), exit early per Step 7 (design-adjustment escalation).

#### 4c. Size the cycle

Invoke [`impact-analysis.md`](impact-analysis.md) with `pre_cycle_sha` — the forward pipeline's Stage 4, plus the cycle's own diff. Its `cycleSize` picks the tail per [`cycle-size.md`](cycle-size.md): **minor** runs 4d → 4f → 4g, **full** runs 4d → 4e → 4f → 4g, and an empty `cycleFiles` goes straight to 4g. The Step 2 classification never sizes the cycle — a one-line comment can need the full tail and a long review the minor one.

#### 4d. Create or update unit tests

Invoke [`unit-tests.md`](unit-tests.md). Cover the surface that just changed; respect existing test conventions.

#### 4e. Run ONE E2E acceptance pass (full cycle only)

Invoke [`e2e-acceptance.md`](e2e-acceptance.md). One pass over the `e2eScope` impact analysis emitted in 4c, not one per comment. When `state.md` records `Wave: on`, the pass runs against the wave stack — siblings started from their PRs' current heads — and the refreshed walkthrough goes to every sibling too, per [`wave-e2e.md`](wave-e2e.md#later-cycles-on-one-wave-pr). The stage reads the persisted validation context (seeded by pre-flight or by bootstrap Step 6.5); a poll-only session with no context (e.g. auto-track) is reported `SKIPPED`. The persisted `Validation` strategy is the standing decision — no per-tick `autoE2ETest` prompt. See [`e2e-acceptance.md`](e2e-acceptance.md) Step 0 and [`../_shared/resolve-e2e-validation-context.md`](../_shared/resolve-e2e-validation-context.md). A minor cycle skips this step, wave or not.

#### 4f. Create or update the PR

Invoke [`open-prs/update.md`](open-prs/update.md) (pass the PR URL + slug + existing PR number, the cycle size, and `pre_cycle_sha`). It pushes, refreshes title/description on state change, settles the walkthrough comment — a fresh walkthrough for a full cycle, the `NO_APP_LOGIC_CHANGE` skip for a minor one — and appends the new SHA to `last_seen.pushed_shas[]`. Capture the new `head_sha`.

#### 4g. Post per-comment inline replies

Invoke [`per-comment-replies.md`](per-comment-replies.md) with the actionable reviews (`gitlab`: discussions), the actionable conversation comments, and the new SHA. One reply per comment, in its own thread, describing what was done for it; a conversation comment, which has no thread, gets one signed top-level comment that names it. The reply is the whole of it — neither provider's threads get resolved by the loop.
After the replies, record each addressed comment as a taste signal: `muggle-local-taste-signal-append` with `kind: "ReviewComment"`, the `discipline` of what the comment is about ([`taste-signal-discipline.md`](../_shared/taste-signal-discipline.md)), the comment's text, `classification` from Step 2, `sourceRef` the comment's web URL (`github`: `html_url`; `gitlab`: `<MR URL>#note_<note id>`), by which a comment counts once, and the session's Muggle Test `projectId` when known. A failed append never blocks the round.
(The resolve-reminder runs once per round in Step 5.5 below — not only after a push — so a round that pushed nothing still nudges addressed-but-unresolved threads.)

### Step 5 — Update session state

Apply each field write below as a whole-file rewrite (Read → change field → Write) per [`../_shared/session-state-writes.md`](../_shared/session-state-writes.md) — never the Edit tool.

- `last_seen.cycles_completed` += 1
- `last_seen.last_pushed_sha` = the new head SHA (update.md already wrote this; verify)
- `last_seen.lastBodyReviewId` = max(body-only input review ids ∪ last_seen.lastBodyReviewId) — line-comment threads need no watermark; they fall out of the actionable set once the per-comment reply carries the loop marker.
- `last_seen.escalated_review_ids` loses every id whose thread this round answered with a loop-marked reply: a reviewer who follows up in the thread instead of answering the decision is giving new feedback under a new review id, and once the round answers it the escalation is done. The decision left open goes stale; [Resuming on an answer](#resuming-on-an-answer) makes a later answer to it a no-op.
- `last_seen.lastConversationCommentId` = max(`conversation_snapshot_id`, last_seen.lastConversationCommentId) — but never past an actionable conversation comment whose reply failed: stop just below the lowest such id, so the next tick re-dispatches it. Replied, informational and escalated comments are all handled. The slot's `CONV` floor in `watch-watermark.env` advances to the same value ([`../muggle-pr-followup/arm-watcher.md`](../muggle-pr-followup/arm-watcher.md)).

### Step 5.5 — Resolve-reminder (runs every round)

Invoke [`resolve-reminder.md`](resolve-reminder.md) once, regardless of whether this round pushed. It scans unresolved threads, finds those whose newest comment is loop-marked (addressed, awaiting resolve), and posts one top-level PR comment nudging the reviewer to resolve them — or stays silent if there are none. Threads with a newer human comment were already pulled into this round's work set in Step 1(b).

### Step 6 — Respawn the watcher

Respawn per [`respawn-watcher.md`](respawn-watcher.md): refresh PR state, finalize (write `result.md`, no respawn) if the PR is now merged or closed, otherwise restart the single live watcher as the turn's last action. **Every** exit path in this procedure lands here — the actionable-and-pushed happy path, the ambiguous-only branch (Step 3), the design-adjustment escalation, the Step 0 rebase-escalation, and every path of [Resuming on an answer](#resuming-on-an-answer) — so an open PR is never left un-watched.

### Step 7 — Telemetry

Emit one event per [`../_shared/telemetry-events/muggle-do-cycle.md`](../_shared/telemetry-events/muggle-do-cycle.md). `outcome` is one of:

- `"pushed"` — actionables ran and at least one push succeeded.
- `"escalated"` — only ambiguous; no push.
- `"mixed"` — both branches ran.
- `"no-op"` — every input id was already in `escalated_review_ids` (the watcher shouldn't have dispatched, but defensive coverage), or a `reviews` answer was stale.

Emit additional events as Steps fired them (escalation event in Step 3; resolve-reminder event in Step 5.5).

## Resuming on an answer

Entered from a *decision* directive with `blocks=reviews` ([`input-routing.md`](input-routing.md) mode 0), dispatched when the owner answers a Step 3 decision: `decision <id> choice=<n|other: text> blocks=reviews on <pr-url> slug=<slug>`.

1. **Parse the id.** `review-<review id>` names a review, `conversation-<comment id>` a conversation comment. When that id is no longer in `last_seen.escalated_review_ids` / `escalated_conversation_comment_ids`, the decision is stale — a later round already addressed it — so do no work: go to Step 6.
2. **Clear the escalation.** Remove the id from its list (whole-file rewrite per [`../_shared/session-state-writes.md`](../_shared/session-state-writes.md)).
3. **Leave as is** (the last option) → one loop-marked reply per thread of the review saying nothing changes and why, per [`per-comment-replies.md`](per-comment-replies.md) with no SHA to cite; top-level for a body-only review or a conversation comment. Fold a body-only review id into `lastBodyReviewId`. Step 5.5, then Step 6.
4. **An interpretation, or `other: <text>`** → run Step 0, Step 1 for that review or comment alone, then Steps 4–7 with it as the whole work set, classified actionable, the chosen interpretation (or the free text) as its requirement. Each reply names the interpretation it acted on.
5. **Respawn** per Step 6 — every path above ends there.

A reviewer who replies in the thread with free text instead is giving feedback, not answering: the thread turns actionable under the new review id, and the round addresses it with the thread's history (Step 5 then clears the original id). A decision-answer command in the thread (`/muggle <n>` and its forms) is the answer: `muggle decision read` settles the decision from it.

## Design-adjustment escalation (Step 4b early exit)

When `build.md` returns `failed: design-adjustment`:

1. Append the affected review ids to `last_seen.escalated_review_ids`.
2. Emit one terminal message per [`../muggle-pr-followup/output-templates/escalation.md`](../muggle-pr-followup/output-templates/escalation.md) (design-adjustment template).
3. Emit the `escalation` telemetry event with `kind: "design-adjustment"`.
4. Skip to Step 6 (respawn watcher). The watcher continues polling — the user can override the design conflict by submitting a new review.

Do **not** push, do **not** post replies, do **not** run resolve-reminder. The cycle ended on a design conflict; the work was not applied.

## Invariants

- One `muggle-do` invocation = at most one push and one resolve-reminder, regardless of how many reviews are in the batch.
- Every input review id ends up either handled (its thread answered with a loop-marked reply, or — for a body-only review — folded into `lastBodyReviewId`) or in `escalated_review_ids` with its decision posted on the PR (GitHub) — never both, never neither.
- Every conversation comment in the batch ends up answered by exactly one loop-marked top-level comment, informational, or in `escalated_conversation_comment_ids` — and below `lastConversationCommentId` only once one of those holds.
- The watcher is respawned exactly when the PR is still open at the end of the cycle.
