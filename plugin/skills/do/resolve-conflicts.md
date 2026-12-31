---
mandatoryStages:
  - ../_shared/session-state-writes.md
  - respawn-watcher.md
  - audit-trail.md
  - ../_shared/telemetry-events/muggle-do-cycle.md
---

# Rebase (watcher-dispatched)

Rebase a PR's branch onto its base — whether it's merely **behind** (out of date, no conflict) or actually **conflicting** — behind a verify-or-rollback gate, then force-push, so a PR doesn't sit stale or un-mergeable forever. A dumb-pipe dispatch like fix-ci: the watcher detects the branch is behind or conflicting and hands off; the executor owns the rebase (and any conflict resolution), never the decision to dispatch.

## Turn preamble

```
**muggle-do rebase** — rebasing <owner>/<repo>#<n> onto <base> to bring the branch up to date.
```

## Input

`$ARGUMENTS` carries a `github.com/.../pull/<n>` URL, `slug=<slug>`, and a `rebase` directive (no review ids, no failing check names). Parse all three.

## Inputs from disk

From `~/.muggle-ai/muggle-do/sessions/<slug>/`: `prs.json` (PR + branch + `head_sha`), `last_seen.json` (`conflict_resolve_attempts`, `conflict_escalated_keys`, `catch_up_rebases`, `pushed_shas`), `state.md` (worktree path, validation strategy, base branch).

## Procedure

### Step 1 — Re-attach

Materialize the PR branch in its worktree per [`../_shared/pr-branch-worktree.md`](../_shared/pr-branch-worktree.md) (or use `state.md`'s `worktreePath`). Capture `rebase_sha = prs.json[0].head_sha` and the base branch (`baseRefName` from [`../_shared/vcs/github/pr-metadata.md`](../_shared/vcs/github/pr-metadata.md)). Capture the base tip too — `.base_commit.sha` from that recipe's `compare` call — and form `rebase_key = "<rebase_sha>..<base_tip_sha>"`. Both budget fields below are keyed on that pair, matching the watcher's Step 5; writing a bare SHA instead leaves an entry the watcher ignores, and the rebase re-dispatches forever.

Then increment `last_seen.conflict_resolve_attempts[rebase_key]` — before rebasing, as a whole-file rewrite (Read → change field → Write) per [`../_shared/session-state-writes.md`](../_shared/session-state-writes.md), never the Edit tool. Every dispatched rebase is an attempt, including one that escalates on a conflict under `autoResolveConflicts=never` or fails verification. That count is the only record the watcher and its turn-end gate accept that this key was acted on; an entry in `conflict_escalated_keys` without it is ignored and the rebase is dispatched again ([`../muggle-pr-followup/state-schemas.md`](../muggle-pr-followup/state-schemas.md#last_seenjson)).

`autoRebase=always` makes this rebase binding. The CI or evals a force-push re-runs — however long they take — are never a reason to hold it; the only hold is the user's own message containing `HOLD WATCH #<pr-number>`.

### Step 2 — Rebase onto base (resolve conflicts if any)

Run the rebase from [`../_shared/sync-branch-with-base.md`](../_shared/sync-branch-with-base.md) against the base branch, taking its `always` path unconditionally — this programmatic mode never asks, so skip the `autoRebase` prompt (the watcher already decided a rebase is due).

- **Clean replay** — a behind-only branch (and any rebase that hits no conflicts) replays without intervention. Proceed to Step 3.
- **Conflicts** — handle per [`autoResolveConflicts`](../muggle-preferences/preference-gates/autoResolveConflicts.md):
  - `never` → abort and escalate per Step 5 (`kind: "rebase-conflict"`). The watcher keeps polling; the user answers on the PR.
  - `always` → resolve via [`../_shared/resolve-rebase-conflicts.md`](../_shared/resolve-rebase-conflicts.md); Steps 3 and 5 below are this mode's instance of the [`../_shared/verify-or-rollback-gate.md`](../_shared/verify-or-rollback-gate.md).

### Step 3 — Verify the resolution

Build (typecheck + lint on the changed surface) + unit suite must pass — that is the whole gate before the push. E2E is not part of it: the base's commits were tested on their own PRs, and a verified rebase held back for E2E leaves the PR behind or conflicting while the fix sits in the working tree. A rebase that does not verify is rolled back → escalate per Step 5. **Never push a rebase whose build or unit suite failed.**

### Step 4 — Force-push + respawn

Force-push per [`../_shared/vcs/common/push-to-branch.md`](../_shared/vcs/common/push-to-branch.md) (tool-agnostic instruction; handles the signing gate for rebased commits and directs to provider-specific force-push paths). Use `git push --force-with-lease` for the force operation. Append the new SHA to `last_seen.pushed_shas` and increment `last_seen.catch_up_rebases` (the per-key attempt was counted in Step 1) — both whole-file rewrites (Read → change field → Write) per [`../_shared/session-state-writes.md`](../_shared/session-state-writes.md), never the Edit tool. That counter is unkeyed on purpose: `rebase_key` carries the base tip, so it mints a fresh budget every time the base moves and cannot bound a PR on an active base. Increment it on every push here, including one that later escalates, or a branch that fails the same way twenty times reads as having spent nothing. Then respawn the watcher per [`respawn-watcher.md`](respawn-watcher.md), so the new head is watched while the tail below runs. Its next tick re-checks the branch against its base on the new head — the rebase is its own verify loop, bounded by the per-SHA attempt budget.

### Step 4a — Size and finish the tail

Size the rebase per [`cycle-size.md`](cycle-size.md) with `pre_cycle_sha = rebase_sha`, by the PR's own patch rather than what the base brought in: declare `MUGGLE_E2E_SKIP: NO_APP_LOGIC_CHANGE: <rebase_key> <what changed>` from the PR's working tree.

- **Accepted** — minor: the walkthrough settles on the last full run. The cycle is done.
- **Rejected** — full: the resolution changed the PR's own lines on an app-logic path. Run E2E per [`e2e-acceptance.md`](e2e-acceptance.md) on the pushed head, then repost the walkthrough — fire [`postPRVisualWalkthrough`](../muggle-preferences/preference-gates/postPRVisualWalkthrough.md), then [`../muggle-pr-visual-walkthrough/SKILL.md`](../muggle-pr-visual-walkthrough/SKILL.md) Mode A.

When that E2E cannot start — a peer holds the shared stack's lease, a readiness halt — the push stands and the run is owed: append `E2E owed: <head> (<reason>)` to `state.md`, arm the claim's background wait ([claim-stack](../muggle-test-prepare/steps/claim-stack.md)), and run it when that wait's grant wakes the session. A later cycle that runs E2E on this PR clears the line. A run that fails after the push goes to fix-ci like any red walkthrough on a pushed head.

### Step 5 — Escalate (can't resolve / budget spent)

When `autoResolveConflicts=never`, the resolution failed verification, or this is the key's second attempt (`conflict_resolve_attempts[rebase_key]` reached 2 in Step 1) and it did not push:

1. Add `rebase_key` to `last_seen.conflict_escalated_keys` so the watcher does not re-dispatch this head against this base. Step 1's attempt is what makes the entry count. If the base later moves, the key changes and the branch re-arms on its own — a conflict the user resolved upstream stops being this watcher's dead end.
2. Post one decision naming the conflicting files (or the failing verification, for a behind-only rebase that didn't verify) into the owner's channel; act on the line `post` prints per [decision channels](../_shared/decision-channels.md):
   ```bash
   muggle decision post --slot <abs slot> --repo <owner/repo> --pr <n> --id rebase-<short head>-<short base tip>      --question "Rebase of <short head> onto <base>@<short base tip> stopped: <conflicting files | failing check>. How should the cycle proceed?"      --option "resolve — muggle-do resolves the conflicts itself, checks the result and pushes the rebased branch (steer it with /muggle other: resolve <direction>)" --option "fix-myself — muggle-do changes nothing; the watcher picks up your own rebase when you push it" --option "stop — the watcher stops; the branch stays behind <base> until you rebase it" --default 2 --blocks rebase
   ```
3. Respawn the watcher per [`respawn-watcher.md`](respawn-watcher.md) — it keeps polling for the user's manual resolution or any new reviews.

### Step 5a — Escalate (per-PR catch-up budget spent)

When `catch_up_rebases` has reached [`maxCatchUpRebases`](../muggle-preferences/preference-gates/maxCatchUpRebases.md) (20 unless the user changed it), the PR is out of catch-up budget for good — a different escalation from Step 5, which retires one `rebase_key` and re-arms the moment the base moves.

1. Set `last_seen.rebase_budget_exhausted` to `true`. The watcher stops dispatching rebases for this PR outright, so no base advance re-arms it.
2. Post one decision naming the count, the cap, and `maxCatchUpRebases` as the standing way to raise it. Say what the owner has to decide — keep rebasing, rebase onto a different base, split the branch, or close it — because the harness has stopped trying and silence here reads as a healthy watcher. Act on the line `post` prints per [decision channels](../_shared/decision-channels.md):
   ```bash
   muggle decision post --slot <abs slot> --repo <owner/repo> --pr <n> --id rebase-budget-<catch_up_rebases>      --question "This PR spent its catch-up budget (<count> of <cap> rebases, maxCatchUpRebases). How should it proceed?"      --option "continue — the count starts over and the watcher keeps rebasing this PR onto <base> as it moves, up to <cap> more times" --option "fix-myself — muggle-do rebases this PR no more; you bring the branch up to date yourself" --option "stop — the watcher stops on this PR" --default 2 --blocks rebase
   ```
3. Respawn the watcher per [`respawn-watcher.md`](respawn-watcher.md); it keeps polling reviews and CI, and blocks with reason `rebase_budget_exhausted`.

### Answers

Dispatched as `muggle-do decision <id> choice=<n|other: text> blocks=rebase on <pr-url> slug=<slug>` once a Step 5 or 5a decision is answered on the PR. A Step 5 decision whose head or base tip no longer matches the PR is stale: respawn only.

- `resolve` (Step 5, or `other: resolve <direction>`) — drop `rebase_key` from `conflict_escalated_keys`, set `conflict_resolve_attempts[rebase_key]` to 0 (one whole-file rewrite), then run this procedure from Step 1, resolving conflicts as `autoResolveConflicts=always` for this run only, steered by the direction when given.
- `continue` (Step 5a) — set `catch_up_rebases` to 0 and `rebase_budget_exhausted` to `false` (one whole-file rewrite), then run this procedure from Step 1.
- `fix-myself` — nothing to run; respawn. The watch picks up the user's push.
- `stop` — stop the watch with `muggle-pr-followup stop <slug>`.

### Step 6 — Telemetry

Emit one `muggle-do:cycle` event ([`../_shared/telemetry-events/muggle-do-cycle.md`](../_shared/telemetry-events/muggle-do-cycle.md)) with `outcome: "rebased"` (a verified rebase pushed — behind-only or conflicts resolved), `"rebase-escalated"`, or `"rebase-budget-exhausted"` (Step 5a).

## Guardrails

- Max 2 rebase attempts per `rebase_key`, and `maxCatchUpRebases` (20 by default) across the PR's whole life; then escalate rather than churn. The per-key cap alone bounds nothing on an active base, since a base advance mints a new key.
- Never let an exhausted budget pass as silence — Step 5a reports on the PR. A watcher that stops without saying so is indistinguishable from one that has nothing to do.
- Never push a rebase whose build or unit suite failed — verify-or-rollback always. Never hold a verified one for E2E: the run follows the push.
- Never push unsigned commits — every push or force-push goes through the signing gate in [`../_shared/vcs/common/push-to-branch.md`](../_shared/vcs/common/push-to-branch.md).
- Resolve `autoResolveConflicts` from the configured preference (per the gate contract — don't assume a default): `always` resolves conflicts behind the verify-or-rollback gate, `never` escalates to the user. A clean behind-only rebase needs neither.
