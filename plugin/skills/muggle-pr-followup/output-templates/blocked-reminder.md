# Blocked reminder

The watcher's one-line nudge to the loop owner, emitted **once**, on the tick that flags the block ([`../contract.md`](../contract.md) Step 7); later blocked ticks stay silent. It goes to the session and, once, to the PR: when the block has an open decision comment (`last_seen.decisions`), that comment already is the PR's copy and nothing more is posted; otherwise post the line as one top-level comment signed with `--mode loop` per [`../../_shared/vcs/github/top-level-comment.md`](../../_shared/vcs/github/top-level-comment.md). Keep it to **one line**: the pending act plus a reference to trace back to the decision context. It never asks for an answer in the session.

## Shape

```
⏳ <owner>/<repo>#<n> awaiting you (<duration>): <pending act>. → <reference>
```

- `<duration>` — how long the block has stood, from `last_seen.blocked.since` (e.g. `2h`, `1d`).
- `<pending act>` — the one thing the owner must do, keyed by `reason`.
- `<reference>` — where to trace the decision back to: the decision comment when one is open, else the review, the PR checks, or the blocked SHA.

## By reason

- **`reviews_escalated`** — an ambiguous review awaits your direction. Its `review-<id>` decision is the PR's copy:
  ```
  ⏳ acme/widget#142 awaiting you (2h): pick an interpretation of review #<id> from <login> — answer the decision on the PR or in its thread. → <decision-url>
  ```
  On GitLab, where no decision is posted, the reference is the discussion: `→ reply on the discussion: <discussion-url>`.
- **`conflict_escalated`** — a rebase the loop gave up on:
  ```
  ⏳ acme/widget#142 awaiting you (2h): rebase conflict on <short-sha> — answer the decision on the PR (resolve | fix-myself | stop). → <decision-url>
  ```
- **`ci_escalated`** — the CI fix budget is spent:
  ```
  ⏳ acme/widget#142 awaiting you (2h): the failing checks on <short-sha> need your call — answer the decision on the PR (retry | fix-myself | stop). → <decision-url>
  ```
- **`ci_escalated` with `last_seen.e2e_decision` on this head** — E2E cases the repair loop could not fix. Name every case with its bucket and failing step, then the four options; never the generic CI line, which hides the decision:
  ```
  ⏳ acme/widget#142 awaiting you (2h): E2E on <short-sha> — Billing debit shows tokens (test-precondition, step 4), Checkout (agent-course, step 2) — answer the decision on the PR: repair | feedback | waive | stop. → <decision-url>
  ```
  Every case `waived: true` → the user already decided; say so instead of asking again:
  ```
  ⏳ acme/widget#142 awaiting you (2h): muggle-walkthrough stays red on <short-sha> only for cases you waived (Checkout) — merge past it, or re-run E2E. → <pr-url>/checks
  ```
- **`ci_escalated` with `last_seen.ci_wait` on this head** — the E2E repair waits on a temporary blocker and resumes on its own at `retry_at`. Say so; nothing is asked of the owner:
  ```
  ⏳ acme/widget#142 waiting (2h): E2E repair on <short-sha> paused on Anthropic usage limit — resumes automatically at 2026-11-16 09:00 UTC. → <pr-url>/checks
  ```

The block clears the moment the fingerprint moves (a push, a new review, a CI/deploy change, or a new conversation comment) or its decision is answered; a block flagged again later is a new block with its own single reminder.
