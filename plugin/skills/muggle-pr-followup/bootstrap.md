# Bootstrap Procedure

The procedure for the **bootstrap mode** of `muggle-pr-followup` — invoked when a user dispatches the skill with a GitHub PR URL. Routing into this mode is documented in [`SKILL.md`](SKILL.md#routing).

Bootstrap seeds watcher state and dispatches the first tick. The watcher itself is generic: it follows one PR's reviews, CI, and merge state whether or not E2E applies. Validation context is **optional**, resolved here once so later ticks can run E2E without prompting; bootstrap never asks in the session ([`../_shared/never-block.md`](../_shared/never-block.md)). When the PR has a testable surface, bootstrap resolves that context from detection and every later tick reads it from `state.md`; a value detection cannot settle becomes a decision posted into the owner's channel. When there's no testable surface, or until that decision is answered, bootstrap seeds the watcher **poll-only** (no validation context), exactly like [`auto-track`](auto-track.md) — a watcher with no context yields a clean `SKIPPED` E2E verdict when `muggle-do` runs, not a failure.

## Turn preamble

```
**muggle-pr-followup bootstrap** — seeding state for <owner>/<repo>#<n>.
```

## Input

`$ARGUMENTS = <pr-url> [--slug=<name>] [--resume] [--forward-only]`

- `<pr-url>` matches `https?://github\.com/[^/]+/[^/]+/pull/\d+` — required.
- `--slug=<name>` overrides the default `<repo>-pr<n>` slug.
- `--resume` opts into refreshing an existing slot instead of refusing on conflict.
- `--forward-only` pins `lastBodyReviewId` past existing **body-only** reviews (skip history on those). It does **not** affect line-comment threads — those are always picked up from live thread state. Default is `0`.

## Procedure

### Step 1 — Parse the URL

Extract `<owner>`, `<repo>`, `<pr-number>`. On malformed input, exit with the malformed-URL abort from [`output-templates/bootstrap.md`](output-templates/bootstrap.md).

If the global kill file `~/.muggle-ai/muggle-do/polling.disabled` exists, delete it and say so in one line — a pasted PR URL is an explicit request to watch ([`stop.md`](stop.md)), and leaving the kill file in place would make every tick of the new watch absorb itself stillborn.

### Step 2 — Fetch PR metadata

Per [`../_shared/vcs/github/pr-metadata.md`](../_shared/vcs/github/pr-metadata.md).

If `state` is `MERGED` or `CLOSED`, exit with the terminal-PR abort. If the `gh` call fails (not found, auth missing), surface the underlying error verbatim and exit.

### Step 3 — Verify the working tree

Per [`../_shared/vcs/common/verify-working-tree.md`](../_shared/vcs/common/verify-working-tree.md). On any check failure, exit with the wrong-working-tree abort.

### Step 4 — Resolve the slug

Default: `<repo>-pr<n>` (e.g. `muggle-ai-works-pr154`). Override: `--slug=<name>`. Session dir is `~/.muggle-ai/muggle-do/sessions/<slug>/` (under the user's home, shared across repos; the slug's repo-pr<n> prefix keeps it unique).

### Step 5 — Idempotency check

**Legacy-slot migration.** Pre-move sessions lived at the repo-relative `.muggle-do/sessions/<slug>/` ([`state-schemas.md`](state-schemas.md#legacy-location)). If the new home-dir slot is absent but `<working-tree>/.muggle-do/sessions/<slug>/` exists (working tree from Step 3), move it to the new location first — this carries an in-flight watcher's cursor, `escalated_review_ids`, and `pushed_shas` across the upgrade. Bootstrap is the only stage that performs this: it is the one entry point that knows the old repo-relative path (the cwd), and it is the natural re-entry point after a plugin upgrade. A slot that fails to migrate loses nothing durable — GitHub holds the reviews, so a fresh bootstrap (cursor `0`) re-processes them.

If `~/.muggle-ai/muggle-do/sessions/<slug>/` exists (including a slot just migrated above):

- Without `--resume` → exit with the slot-conflict abort. Both remedies (delete + re-run, or pass `--resume`) are spelled out in the message.
- With `--resume` → refresh `prs.json[0].head_sha` to the current `headRefOid` from Step 2; leave `last_seen.json` untouched. If `state.md` already has a `## Pre-flight answers` block, skip to Step 8; if not (older session), run Step 6.5 to backfill it, then skip to Step 8.

### Step 6 — Resolve the body-only watermark

Line-comment threads need no seeding — the watcher derives them from live thread state on every tick, so existing unresolved threads are picked up on the first tick regardless of this step. This step only sets `lastBodyReviewId`, the narrow watermark for body-only reviews (a submitted review with no line comments).

- **Default (no `--forward-only`):** `lastBodyReviewId = 0`. The watcher picks up every existing body-only review on its first tick. Matches the common case — the user opened the PR, left feedback they want addressed, and is now bootstrapping.
- **With `--forward-only`:** fetch reviews per [`../_shared/vcs/github/submitted-reviews.md`](../_shared/vcs/github/submitted-reviews.md), then take `max(id)`. Body-only reviews at or below that id are treated as already-handled. This no longer hides existing line-comment threads — those are always picked up from thread state.

`lastConversationCommentId`, the watermark for top-level PR comments (GitHub only), follows the same rule: `0` by default, and under `--forward-only` the highest comment id from [`../_shared/vcs/github/conversation-comments.md`](../_shared/vcs/github/conversation-comments.md).

### Step 6.5 — Resolve the validation context (skip when there's nothing to E2E)

No prompt, ever. Run silent detection from [`../_shared/resolve-e2e-validation-context.md`](../_shared/resolve-e2e-validation-context.md) first. If it finds **no dev server / no testable surface** — a docs, config, skill, or library change, or a non-web repo — seed the watcher **poll-only**: no prompt, no `## Pre-flight answers` block, continue to Step 7 (same as [`auto-track`](auto-track.md)).

Detection just established why E2E does not apply, so record it on the PR before arming. If the PR's walkthrough comment is still the placeholder, run `echo "MUGGLE_E2E_SKIP: <CODE>: <detail>"` from Step 3's working tree: `NO_WEB_SURFACE` when the repo serves nothing to drive, `NO_APP_LOGIC_CHANGE` (detail opening with the PR's merge-base commit) when every changed path is docs, tests, lint or CI config, else `NOT_APPLICABLE` naming why no browser run reaches the change. Never `NO_PR` — the guardrail refutes it on a PR. Then run the foreground command the walkthrough gate's block names until it prints `{"settled":true}`. Left unsettled, the walkthrough check sits red with nothing in this watch able to clear it, and the PR can merge that way.

Otherwise resolve the context per that file: reuse an existing one (gated by `autoReuseValidationContext`), else take what detection settles; record Step 3's verified working tree as `Working tree`. Resolve each area the PR touches by [`project-resolution.md`](../_shared/decisions/project-resolution.md) and record the `Muggle Test projects:` lines per that file's persisted fields. When every field the strategy needs is settled, capture the context. An area the rule leaves with several projects or none is recorded as its `open:` line and does not block the capture: the other areas run, and Stage 6 posts its `e2e-project` decision. When another field is not settled — no recorded local URL, a tenant mismatch, expired auth — seed poll-only and owe the context decision (Step 7.5). Never abort the watcher over validation.

Capture any resolved fields for Step 7. Do **not** run E2E now — the first watcher tick that dispatches `muggle-do` does that.

### Step 7 — Seed state files

Identify the loop user once per [`../_shared/vcs/github/loop-user-identity.md`](../_shared/vcs/github/loop-user-identity.md); cache in `state.md`.

Write under `~/.muggle-ai/muggle-do/sessions/<slug>/`:

**`prs.json`** — see [`state-schemas.md`](state-schemas.md#prsjson). One entry, `state` = `"open"`, `head_sha` from Step 2's `headRefOid`.

**`last_seen.json`** — see [`state-schemas.md`](state-schemas.md#last_seenjson). One key (`"<owner>/<repo>#<n>"`), `lastBodyReviewId` and `lastConversationCommentId` from Step 6, `last_pushed_sha: null`, `idle_tick_count: 0`, `cycles_completed: 0`, `escalated_review_ids: []`, `escalated_conversation_comment_ids: []`, `pushed_shas: []`. Omit `blocked` — the watcher starts unblocked.

**`cron.json`** — see [`state-schemas.md`](state-schemas.md#cronjson). `cron_id: null` (bootstrap arms no cron; a tick running under one recorded by [`reconcile.md`](reconcile.md) self-records its id per [`record-cron-id.md`](record-cron-id.md)), `command: "muggle-pr-followup <slug> <n>"`, `interval: "1m"`, `recorded_at: <now>`.

**`state.md`** — see [`state-schemas.md`](state-schemas.md#statemd). `Bootstrapped from URL: yes`, `Branch:` from Step 2's `headRefName`. Cache the loop-user login. If Step 6.5 resolved a validation context, append the `## Pre-flight answers` block with its fields, per [`../_shared/resolve-e2e-validation-context.md`](../_shared/resolve-e2e-validation-context.md#persisted-fields). If it seeded poll-only, write **no** such block — a missing block is a clean E2E skip.

Do **not** write `cycle.json` or `requirements.md` — those files are no longer part of the session slot.

Create `iterations/` subdir (empty) for future caller use.

### Step 7.5 — Post the context decision

Only when Step 6.5 owes one. Post it before arming, so the arm watches it:

```bash
muggle decision post --slot <abs slot> --repo <owner/repo> --pr <n> --id bootstrap-context   --question "E2E context for this PR: <what detection found> — missing <fields>. How should the watcher validate it? (supply values with muggle other: local-e2e url=<url> project=<name>)"   --option "local-e2e — every cycle runs this PR's E2E tests in a real browser against your local dev server" --option "staging-replay — every cycle replays the saved E2E tests against the staging site" --option "unit-only — every cycle runs unit tests only; no browser tests run" --option "skip — no tests run; the watcher only handles reviews" --default 4 --blocks bootstrap-context
```

Act on the line `post` prints per [decision channels](../_shared/decision-channels.md). The watcher runs poll-only until it is answered.

#### Context decision answered

Reached from a tick's [`contract.md`](contract.md) Step 3.6. `local-e2e` or `staging-replay` with every required field now settled — from the answer's values plus detection — appends the `## Pre-flight answers` block to `state.md` per [`../_shared/resolve-e2e-validation-context.md`](../_shared/resolve-e2e-validation-context.md#persisted-fields); a field still missing posts `bootstrap-context-<n>` naming it, and the watcher stays poll-only. `unit-only` writes the block with `Validation: unit-only`. `skip` writes nothing — poll-only is already a clean skip.

### Step 8 — Arm the watch

Arm per [`arm-watcher.md`](arm-watcher.md) as the last action of the turn: one tick drains anything already actionable — this is the first tick Step 6 promises — then a background watch loop keeps watch — visible until the PR terminates. The cron path stays as the recovery substrate ([`reconcile.md`](reconcile.md)), so `cron.json` is still seeded in Step 7.

### Step 9 — Print the success summary

Use the success-summary template from [`output-templates/bootstrap.md`](output-templates/bootstrap.md). Print it **before** arming the watch so it's visible.

### Step 10 — Emit telemetry

Emit one event per [`../_shared/telemetry-events/pr-followup-bootstrap.md`](../_shared/telemetry-events/pr-followup-bootstrap.md). `caller = "user"` for direct invocation. Fire-and-forget per [`../_shared/telemetry-emit.md`](../_shared/telemetry-emit.md).

## Invariants

- Bootstrap never prompts in the session except in the owner's chat channel. A context detection cannot settle is a decision posted into the owner's channel (Step 7.5); until it is answered the watcher runs poll-only (no `## Pre-flight answers` block).
- All state writes happen in Steps 7 and 7.5. Only the earlier aborts (malformed URL, terminal PR, wrong working tree, slot conflict) leave nothing on disk.
- If Step 7 fails mid-write, surface the OS error and tell the user to `rm -rf <slot>` and re-run; do not dispatch the watcher.
- Bootstrap never retries.
