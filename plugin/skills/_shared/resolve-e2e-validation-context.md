# Resolving the E2E Validation Context

**How-to procedure.** Followed by any seeder that prepares a session for unattended Stage 6 (E2E acceptance) runs.

**Goal:** resolve once everything Stage 6 needs to run without further prompts (validation strategy, local URL, backend status, the Muggle Test project of each touched area, test credentials, auth), and persist it to `state.md` so every later non-interactive run reads it instead of asking.

The sections below are the steps in order: reuse an existing context if one is on disk, else detect what's resolvable silently, put the rest to the user once, and write the result. The final [`## Persisted fields`](#persisted-fields) section doubles as the schema the cycle reads back.

## Reuse an existing context

If a `## Pre-flight answers` block already exists for this working tree — the current session slot, or the most recent sibling session under `~/.muggle-ai/muggle-do/sessions/*` — fire the [`autoReuseValidationContext`](../muggle-preferences/preference-gates/autoReuseValidationContext.md) gate before gathering anything:

- `always` → copy the existing block into this session; skip the questionnaire.
- `never` → ignore it; run the full gather below.
- `ask` → prompt reuse-vs-re-gather; a caller with a PR in play reuses without asking.

Run the gather only when no block exists or the user chose to re-gather.

## Silent detection

Resolve without prompting; use as questionnaire defaults:

1. Dev server + backend health — per [`dev-server-readiness.md`](dev-server-readiness.md).
2. Muggle Test MCP auth — `muggle-remote-auth-status`. An API-key `credentialSource` counts as signed in, for local and cloud runs alike.
3. Candidate projects — resolved per area by [`project-resolution.md`](decisions/project-resolution.md) from the PR's changed files (`muggle-remote-project-list`, paged until `hasMore` is false).
4. Existing test-user secrets — `muggle-remote-secret-list` per candidate project (`managed_profile_email` / `managed_profile_password`).
5. Auth0 tenant for local dev — grep the repo env file for `*AUTH0_DOMAIN*`.
6. E2E run instructions — read `~/.muggle-ai/e2e-instructions/<key>.md` when it exists, keyed on this stack's identity. It records startup order, manual steps, and local gotchas. Treat it as read-only input: surface its gotchas rather than re-deriving them, and never re-ask what it already answers. Absent is normal — proceed without it.
7. Test targets — run [`test-preflight.md`](test-preflight.md) with `--unattended` and the PR's changed files. Never judge the app type or the location another way.

## Questions

The validation subset, detected values as defaults, with the same intent as the matching pre-flight item; the caller supplies the exact option wording:

- Validation strategy — pre-flight item 4
- Local URL — pre-flight item 5 (defers to [`autoSelectLocalHost`](../muggle-preferences/preference-gates/autoSelectLocalHost.md))
- Backend reachable — pre-flight item 6
- Muggle Test project per area — pre-flight item 7 (defers to [`autoSelectProject`](../muggle-preferences/preference-gates/autoSelectProject.md)); an area the rule leaves unsettled goes in the one decision comment, and is recorded as an `open:` line by a caller with nothing to carry the question
- Test-user credentials — pre-flight item 8
- Re-auth Muggle Test MCP — pre-flight item 10

An interactive caller with no PR in play asks them in one question-tool call. A caller with a PR in play — a watch being seeded, a cycle — never asks in the session except in the owner's chat channel ([`never-block.md`](never-block.md)): it takes what detection settles and posts what remains as one decision with `muggle decision post` into the owner's channel ([decision channels](decision-channels.md)).

The chosen **validation strategy is the standing decision for every cycle** — no per-tick re-prompt. It subsumes the [`autoE2ETest`](../muggle-preferences/preference-gates/autoE2ETest.md) gate (pre-flight item 13), meaningless in a loop: `local-e2e` runs Stage 6 each cycle; `unit-only` / `skip` stands down. The gate's `always` default makes `local-e2e` the default when a dev server is detected.

Skip the forward-only questions (task scope, repo, branch, PR target, worktree, rebase) — the targeted repo and head branch are already checked out.

## Persisted fields

Write to `state.md` under a `## Pre-flight answers` block:

- `Validation: <local-e2e | staging-replay | unit-only | skip>`
- `Test targets: <target → action — reason>, … | undecided — reason` — preflight's answer; `web → use-web-rules` runs as the strategy says
- `Local URL: <url | N/A>`
- `Backend status: <up | down | N/A>`
- `Ring: <ring> (<source>) | open — <rings found>` — the cycle's ring per [`project-resolution.md`](decisions/project-resolution.md#rule); absent, impact analysis resolves the ring per area
- `Muggle Test projects:` — one nested line per resolution, `  - <area|uncovered> @ <ring> → <name> (<uuid>) [<url>] — <evidence>`, where `<url>` is the area's local address the run drives, or `  - <area|uncovered> @ <ring> → open: <reason>` for an unsettled area
- `Test credentials: <existing | new | skip>` — `new` secrets are collected per [`collect-user-secret.md`](collect-user-secret.md)
- `Auth status: <ok | re-authed | N/A>`
- `Working tree: <path>` — the verified checkout the cycle runs against

Once the strategy is `local-e2e`, missing any of its required fields (`Local URL`, `Muggle Test projects:`) is a seeding bug — escalate with the session path and halt; don't silently downgrade a chosen `local-e2e` to a skip. A `Muggle Test projects:` field whose lines all read `open:` is present: Stage 6 posts each area's decision. But `unit-only` and `skip` are valid first-class strategies for a PR with no testable surface — they need none of those fields, and a session seeded with no block at all is itself a clean skip.
