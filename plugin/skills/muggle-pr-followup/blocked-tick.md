# Blocked-tick procedure

The watcher's conditional path for a PR **blocked pending a human** — a durable block only the user can clear (an escalated rebase or CI budget spent, or an ambiguous review awaiting direction). Entered from [`contract.md`](contract.md) Step 7 (flag), then driven on each subsequent tick by Step 2.5 (resume gate). None of this runs on a normal tick: when `last_seen.blocked` is absent, the watcher skips straight through.

A block is entered only on a `block-*` verdict from the Step 6 verdict script. An escalation entry no cycle attempted is not a block — the verdict dispatches the work instead — and neither is the cost of running it.

**Governing rule — one reminder per block, and the watch never stops.** The tick that flags the block reminds the owner once; every later blocked tick is silent. The watch keeps standing — the loop stays visible, and ticks still run at their normal cadence (historically `1m`) whenever a wake or recovery cron fires — with fingerprint-based auto-resume clearing the block the moment external state moves. No repeat nagging, no cadence swap, no separate `reminded` flag: `blocked` present means the reminder has already been sent.

## The fingerprint

The external state a block is waiting on. Recompute from live state each blocked tick:

- `head_sha` — from the tick's [`contract.md`](contract.md) Step 1 refresh.
- `latest_review_id` — `max(id)` over submitted reviews per [`../_shared/vcs/github/submitted-reviews.md`](../_shared/vcs/github/submitted-reviews.md) (`0` if none).
- `ci_digest` — the CI rollup digest for `head_sha`: each check's `name:state` from [`../_shared/vcs/github/pr-checks.md`](../_shared/vcs/github/pr-checks.md), sorted by name and joined with `,`. This is the signature the watch loop computes (the last field of [`../../scripts/pr-watch-state.jq`](../../scripts/pr-watch-state.jq)), so the loop's live digest equals the fingerprint until CI actually moves; any other shape wakes the loop on every arm.
- `latest_conversation_comment_id` — `max(id)` over conversation comments fetched per [`../_shared/vcs/github/conversation-comments.md`](../_shared/vcs/github/conversation-comments.md) that muggle did not post and no bot wrote (`0` if none; always `0` under GitLab). The same id the loop's `CONV` floor tracks (the last field of [`../../scripts/pr-watch-state.jq`](../../scripts/pr-watch-state.jq)), so the comment that woke the loop is the one that moves it.

Any component moving means the block may have cleared — a new push (`head_sha`, which also clears the per-SHA escalation sets), a new review (`latest_review_id`), a CI/deploy state change (`ci_digest`, which is how an external staging deploy is caught), or the owner answering on the Conversation tab (`latest_conversation_comment_id`, which Step 3 then dispatches).

A stored fingerprint with no `latest_conversation_comment_id` was flagged before the component existed: compare against `last_seen.lastConversationCommentId` in its place, or treat the component as unchanged when that key is absent too. A block is flagged only on an idle tick, when every human conversation comment already sits at or below that dispatch watermark, so the absent field never clears a block on its own, and a comment that arrived since still does.

## Flag the block (from Step 7)

When an idle tick is a durable human-block and `last_seen.blocked` is not already set:

1. Increment `last_seen.idle_tick_count`.
2. Write `last_seen.blocked = { reason, since: <now>, fingerprint }` (reuse the `latest_review_id` / `ci_digest` / `latest_conversation_comment_id` already fetched this tick). Mirror the fingerprint's `ci_digest` into the watch-watermark's `BLOCKED_CIDIGEST` ([`state-schemas.md`](state-schemas.md#watch-watermarkenv)) — a whole-file rewrite of `watch-watermark.env` that leaves the other floors untouched. That non-empty value is what arms the loop's blocked-resume probe, so a block resumes on any CI move ([`arm-watcher.md`](arm-watcher.md)), not just red — without it the probe stays dormant.
3. **Remind the owner** — emit the one-line reminder per [`output-templates/blocked-reminder.md`](output-templates/blocked-reminder.md): the pending act plus a reference back to the decision context. This is the block's **only** reminder. Post it once on the PR too, unless an open decision comment for this block already stands there (that template says how). Print it as the first line of the tick's final message, after [`contract.md`](contract.md) Step 7.5 has armed the loop and cancelled any cron — printed earlier, it scrolls away under the steps that follow, and the final message is what the owner reads.
4. Append a `blocked reason=<reason>` line to `followup.log` per [`output-templates/watcher-log.md`](output-templates/watcher-log.md); emit a `tick` event with `idle: true`, `blocked: true`, and the same other fields as a transient idle. Exit.

## Remind or resume (the Step 2.5 gate)

Every subsequent tick while `last_seen.blocked` is present: recompute the fingerprint and compare to `last_seen.blocked.fingerprint`.

- **Unchanged** → run [`contract.md`](contract.md) Step 3.6; a dispatched decision ends the tick there. Otherwise still blocked. Stay **silent** — the reminder went out when the block was flagged. Increment `last_seen.idle_tick_count`, append a `blocked reason=<reason>` line to `followup.log`, emit a `tick` event with `idle: true`, `blocked: true`. Exit.
`reason: "rebase_budget_exhausted"` is the one exception to the gate: treat it as **Unchanged** whatever the fingerprint says. The budget was spent by the base advancing, so resuming on a fingerprint move would hand the PR straight back into the unbounded rebase loop the cap exists to end. It clears only when the owner raises [`maxCatchUpRebases`](../muggle-preferences/preference-gates/maxCatchUpRebases.md) or the PR goes terminal.

A `ci_escalated` block whose head carries a `last_seen.ci_wait` ([`state-schemas.md`](state-schemas.md#last_seenjson)) waits on a temporary blocker, not on the owner: once its `retry_at` has passed, treat the tick as **Changed** whatever the fingerprint says. The loop's retry wake brings that tick on time, and the verdict then dispatches the repair.

- **Changed** → clear `last_seen.blocked`, clear the watch-watermark's `BLOCKED_CIDIGEST` to empty (whole-file rewrite — disarms the loop's blocked-resume probe now that the watch is unblocked), and **fall through to [`contract.md`](contract.md) Step 3** to re-evaluate against the moved state this same tick: a dispatch hands the PR to the cycle (its exit settles the watch); a transient idle changes nothing; idling back into a block re-flags per Step 7 — a new block, which sends its own single reminder (and re-arms `BLOCKED_CIDIGEST` afresh).

## Invariants

- One reminder per block — sent when flagged, never repeated while the same block holds. A re-flag after a resume is a new block and sends its own single reminder.
- The watch never stops — a blocked PR stays visibly watched at the normal `1m` cadence; only a terminal PR or an explicit teardown ends it.
- The block clears the instant any fingerprint component moves, caught at the next wake or tick — except `rebase_budget_exhausted`, which only the owner clears. A repair wait clears it on its own when its `retry_at` passes.
- The blocked path posts at most one PR comment per block — the reminder — and none when the block's decision comment already stands on the PR.
- An answered decision clears its block: the tick that dispatches it ([`contract.md`](contract.md) Step 3.6) clears `last_seen.blocked` and `BLOCKED_CIDIGEST` like a **Changed** fingerprint.
