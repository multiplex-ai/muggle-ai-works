# Push to branch (tool-agnostic)

The single instruction every commit/push site references — sites link here and never embed provider commands inline.

## Signing gate — never push unsigned commits

Resolve the provider per [`../detect-vcs.md`](../detect-vcs.md), then run its signed-commits recipe — the recipe owns the preflight and the actual commands:

- `github` → [`../github/signed-commits.md`](../github/signed-commits.md) — local signing working: commit and push normally; broken: create the commits server-signed (`createCommitOnBranch`) and skip the push (the remote already has them). Rebase/force-push follows the same recipe's replay path.
- `gitlab` → [`../gitlab/signed-commits.md`](../gitlab/signed-commits.md) — local signing working: commit and push normally; broken: stop and escalate (no server-side signing).

Never disable signing to make a push go through.

## Before the push

Integrate the remote head before pushing: fetch the branch and, when it moved, rebase or merge onto it per the recipe above, so a commit the owner or a reviewer pushed is kept. Never force-push over another author's commit.

## Brain check

Only when the slot's `state.md` has a `Brain:` other than `none`. Otherwise skip this section.

Before commits reach the remote, by push or by server-signed commit, run `muggle brain check --push` in the working tree. Before posting a title, body or comment, run `muggle brain check --repo <owner/repo> --text <file>`.

Exit 0 → publish. Anything else is a refusal, a check that could not finish included: publish nothing yet. Reword what it names, amending unpushed commits where it is in them, and run it again. Never skip the check, split the text to slip past it, or publish by another route. When rewording cannot clear it, leave the text unpublished and say why in the session, not on the PR.

## After the push

Capture the new head SHA — from the local branch, or from the mutation response on the server-signed path — and append it to `last_seen.pushed_shas[]` so resolve-reminder can recognize it.
