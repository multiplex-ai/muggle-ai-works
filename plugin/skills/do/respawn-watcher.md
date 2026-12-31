# Respawn the watcher

The single, guaranteed watcher restart shared by every watcher-dispatched `muggle-do` mode — address-reviews, fix-ci, and rebase. Dispatch ends the active watch ([`../muggle-pr-followup/contract.md`](../muggle-pr-followup/contract.md) Steps 4 / 5 / 6), so for the duration of the cycle nothing watches this PR. Respawning is what arms the next watch. This is a runtime dispatch of the watcher's arming, not a doc dependency on its caller — allowed per the one-way rule in [`../CLAUDE.md`](../CLAUDE.md).

## The guarantee

Respawn is the **last action on every exit path that leaves the PR open** — the happy path *and* every escalation, early-exit, or abort. Any open-PR exit that skips respawn leaves the slot with nothing watching: the PR sits silent until a session restart or a reconcile sweep re-arms it. That silent stop is the exact failure this file exists to prevent, so treat "did I respawn on this branch?" as a checklist item on every exit, not only the success case.

## Procedure

As the final action of the turn, settle the watch per [`../muggle-pr-followup/arm-watcher.md`](../muggle-pr-followup/arm-watcher.md): its drain tick finalizes a terminal PR (merged or closed — the monitor exits on its own at terminal), dispatches a follow-on cycle if feedback arrived while this one ran, or advances the watermark — arming a fresh monitor only if none is alive.

A cycle is not finished while its per-comment replies are unposted. A reply GitHub refuses — e.g. 422 while the reviewer's own pending review is open — becomes a decision posted into the owner's channel ([decision channels](../_shared/decision-channels.md)):

1. Record each refused reply in `state.md` under `## Unposted replies` — comment id, review id, the reply body.
2. Add their review ids to `last_seen.escalated_review_ids` (whole-file rewrite) and run `echo "MUGGLE_REPLY_SKIP: <comment-id> reply refused — decision replies-<review id>"`, so the watch does not re-dispatch the same threads while the decision stands.
3. Post the decision and act on the line `post` prints per [decision channels](../_shared/decision-channels.md), then arm as below — the watch is what reads the answer:
   ```bash
   muggle decision post --slot <abs slot> --repo <owner/repo> --pr <n> --id replies-<review id>      --question "GitHub refused <count> reply(ies) to review <review id> (<status>: <message>). Submit or discard your pending review, then pick."      --option "retry — muggle-do posts the refused replies again; submit or discard your pending review first" --option "drop — the refused replies are discarded and those review threads get no reply from muggle-do" --default 1 --default-after 24h --blocks replies
   ```

**On the answer** (`blocks=replies`): `retry` posts each recorded reply per [`per-comment-replies.md`](per-comment-replies.md); the ones that land leave `## Unposted replies` and their review ids leave `escalated_review_ids`. A reply refused again is posted as a new decision, `replies-<review id>-<n>`. `drop` clears the block and leaves the review ids escalated. Either way, respawn.

Arm before you write anything closing. The cycle's closing message is the text after the watch is armed, and it opens with the [audit trail](audit-trail.md). Printing the block does not end the cycle: a cycle that printed it and never armed has stranded its PR.

## Recovery net

This helper guarantees respawn on the paths that reach it, but a cycle that crashes or errors out *before* its exit path can still drop the respawn. [`../muggle-pr-followup/reconcile.md`](../muggle-pr-followup/reconcile.md) is the backstop: it re-arms any open slot whose watcher went silent (no tick within the staleness window), recovering a dropped respawn on the next sweep.
