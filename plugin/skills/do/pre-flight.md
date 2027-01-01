---
mandatoryStages:
  - requirements.md
  - design.md
  - build.md
  - impact-analysis.md
  - unit-tests.md
  - e2e-acceptance.md
  - open-prs/forward.md
  - e2e-repair.md
  - audit-trail.md
---

# Pre-flight Agent (Stage 1)

You are resolving every decision the muggle-do dev cycle needs — task scope, repos, validation strategy, environment, credentials — **without asking in the session**, so the rest of the cycle runs unattended. The cycle's approval is the merge of Stage 2.5's design PR ([`design.md`](design.md)); a decision only the user can make is posted with `muggle decision post` into the owner's channel ([decision channels](../_shared/decision-channels.md)), and the session asks only in the chat channel ([`../_shared/never-block.md`](../_shared/never-block.md)).

**Never ask what has a sensible default.** Branch name, PR target, a detected local URL, the provisional project pick, the worktree, and syncing onto the base are taken silently from their defaults and preference gates, then listed in the handoff line, where the user overrides by replying. A decision earns its place only when no default fits or a wrong guess costs more than the round trip — and even then the cycle proceeds on the default until the answer lands.

**Non-negotiable:** Pre-flight makes no question-tool call and ends no turn on a question. Detect what you can silently, take every default, and carry the genuine decisions to the design PR.

## Turn preamble

Start the turn with:

```
**Stage 1 — Pre-flight** — resolving everything the cycle needs before going silent.
```

## Input

You receive:

- The user's task description (from `$ARGUMENTS`).
- The list of configured repos (names + paths) from the Muggle Test config.
- Any session directory that already exists (resumption case).

## Silent detection (do this first — no user prompts)

Gather every fact you can resolve without the user:

1. **Candidate repo(s).** Match keywords in the task description against configured repo names. If one repo is an obvious match, propose it as the default; if two or three are plausible, list them.
2. **Current branch and default branch** for each candidate repo. Run `git -C <repo> symbolic-ref refs/remotes/origin/HEAD --short` and `git -C <repo> branch --show-current`. If the current branch is the default, the pre-flight must collect a new branch name.
3. **Local environment readiness.** Invoke [`muggle-test-prepare`](../muggle-test-prepare/SKILL.md), stating that a cycle is calling (it halts rather than asks; a halt reads as no dev server detected) — the owner of dev-server/backend detection and service start (idempotent; it probes via `dev-server-readiness.md` internally). Use what it reports as the dev-server/URL pre-flight signal, then release its lease at once: `muggle stack release --cwd "<checkout>"`. The cycle's first run is far off — after the design and the coding — and E2E acceptance invokes prepare again right before it; a lease held meanwhile blocks every other session's E2E.
4. **Backend health.** Covered by the same `muggle-test-prepare` invocation above (it probes backend health); note up/down.
5. **Muggle Test MCP auth.** Call `muggle-remote-auth-status`. If expired, start `muggle-remote-auth-login` and carry its verification URL into the handoff (item 10). An API-key `credentialSource` (`api-key-env`, `api-key-file`) is authenticated: start no login for it, and record `Auth status: api-key`; local E2E runs on the key.
6. **Candidate Muggle Test projects.** Call `muggle-remote-project-list` (page until `hasMore` is false) and take the candidates that the evidence of [`project-resolution.md`](../_shared/decisions/project-resolution.md) names for the task and the candidate repos: the routing note, the repo's dev URL or deploy config compared by the rule's URL match, then existing test cases. This is a provisional pick; the diff does not exist yet.
7. **Existing test-user secrets.** For each candidate Muggle Test project, call `muggle-remote-secret-list` and note whether `managed_profile_email` / `managed_profile_password` exist.
8. **Auth0 tenant in use for local dev.** Grep the repo's env file for `*AUTH0_DOMAIN*`; record the tenant. This tells the user whether the staging-tenant test user will work or not.
9. **Branch hygiene signals** for the `autoUseWorktree` and `autoRebase` gates (see [`../_shared/use-worktrees.md`](../_shared/use-worktrees.md), [`../_shared/sync-branch-with-base.md`](../_shared/sync-branch-with-base.md)):
   - Is the current checkout already a worktree? `git -C <repo> rev-parse --is-inside-work-tree` plus `git -C <repo> worktree list`.
   - Is the current checkout on the latest base? `muggle checkout-freshness --cwd <repo> --json` fetches and reports the verdict and `behindBy`. However stale or foreign the current checkout, a new worktree starts from `origin/<base>`, never from it.
10. **`autoE2ETest` preference.** Read the session-context preferences line. Unset → treat as `always` (this gate's default — opposite of the system-wide `ask` default). `ask` → item 13. `always` → no question; stage 6 runs.
11. **Wave or stream?** Group the task's PRs per [`wave-or-stream.md`](wave-or-stream.md). Parts of one change across repos form a **wave** ([`wave-e2e.md`](wave-e2e.md)): record each member's worktree path for the `Wave members` block, or `Wave: off — <reason>` when one fails a wave condition. Unrelated fixes — "fix these three bugs" — form a **stream**: one change per fix, each with its own slug, session directory, branch, worktree, PR and E2E run ([`background-e2e.md`](background-e2e.md)). When unsure, a stream. The resolved values apply to every change unless a fix names another repo; state the grouping in the handoff so the user sees how many PRs ship and which share a run.
12. **CI check present?** For each GitHub repo, whether `.github/workflows/muggle-walkthrough.yml` exists on its default branch. Missing and [`autoInstallCiWorkflow`](../muggle-preferences/preference-gates/autoInstallCiWorkflow.md) resolves to `ask` → item 14.
13. **Brain.** Resolve where this change's designs live per [`../_shared/brain.md`](../_shared/brain.md#find-it), and record it as `Brain:`.

## Resolving the decisions

Resolve each item below from detection and its default. Mark an item **open** only where the item says so; an open item still takes its default now, and the cycle runs on it until the user answers. Items, in this order:

1. **Task scope clarification** — only if the task description is genuinely ambiguous: default to the most likely interpretation; open, with 2–3 interpretations as options. Unambiguous → nothing to resolve.
2. **Repo(s) to modify** — an obvious match is taken silently. Two or three plausible → default to the best match; open, listing the candidates and multi-repo. When multi-repo, state in the option whether the PRs ship as a wave — one change, tested together in one E2E run — or a stream of independent changes, each tested on its own, per step 11 and [`wave-or-stream.md`](wave-or-stream.md) — no separate question.
3. **Branch name** — never asked: `users/<user>/<slug>` derived from the task.
4. **Validation strategy** — the single most important decision, open only when the change does not settle it: a UI change with a detected dev server takes Local E2E silently, a change with no app surface (docs, skill text, config) takes Unit tests only silently. Otherwise default to Local E2E; open, with these options:
   - **Local E2E** (Muggle Test Electron against a running localhost) — default if a dev server was detected.
   - **Staging replay** — for changes already deployed to a preview URL.
   - **Unit tests only** — skip browser E2E, acceptable for pure refactors or backend-only changes. Deliverable checks on video, image, audio, data, research, or email artifacts still run.
   - **Skip validation** — explicit opt-out; the PR title gets `[UNVERIFIED]`. Only the user's own answer picks it.
5. **Local URL** — only if validation is Local E2E and no dev server was detected; a detected one is taken silently. Default to the URL `muggle-test-prepare` records when Stage 6 starts the stack; open, answered with `muggle other: <url>`.
6. **Backend reachable?** — never open. A failed health probe is recorded under `## Blockers`; Stage 6's readiness check starts the backend through `muggle-test-prepare` and re-probes.
7. **Muggle Test project (provisional)** — records the candidates from detection item 6 so item 8 can check their secrets, and opens nothing. Impact analysis resolves each area against the real diff once the diff exists ([`impact-analysis.md`](impact-analysis.md#output-state--projects)). Pre-flight creates no project: with no candidate it records the `open: provisional — no candidate` line of `state.md` below, and impact analysis resolves the area. Ring: take it from [the rule's ring paragraph](../_shared/decisions/project-resolution.md#rule), its fallbacks included; the environment source is `MUGGLE_RING` (`echo $MUGGLE_RING`). Record the result in `state.md` as `- Ring: <ring> (<source>)` — with no routing note and no ring named, `- Ring: local (no ring entries)` — or `- Ring: open — <rings found>` when the note's areas carry several rings and none is stated; impact analysis then resolves the ring per area.
8. **Test-user credentials** — only if validation is Local E2E AND the Auth0 tenant in the repo differs from the tenant the managed secrets were created under. Default to reusing the existing secrets (a tenant failure surfaces in Stage 6); open, with "Reuse existing secrets" / "Create new secrets for this tenant (`muggle other: <email> <secret name>`)" / "Switch to staging replay".
9. **PR target branch** — never asked: the repo's default branch.
10. **Re-auth Muggle Test MCP** — never open. Missing or expired auth starts the login; its verification URL goes in the handoff, and Stage 6's auth check holds the run until it completes.
11. **Worktree for this change** — gate: [`autoUseWorktree`](../muggle-preferences/preference-gates/autoUseWorktree.md). `ask` → default to a dedicated worktree (per [`../_shared/use-worktrees.md`](../_shared/use-worktrees.md)); never open.
12. **Sync onto the base branch** — gate: [`autoRebase`](../muggle-preferences/preference-gates/autoRebase.md), only if `behind > 0`. `ask` → default to syncing; never open. The value governs every sync this cycle, not just one: before the dev server / E2E, and again immediately before stage 7 pushes.
13. **Run E2E at the end of every cycle** — gate: [`autoE2ETest`](../muggle-preferences/preference-gates/autoE2ETest.md), only if step 10's silent detection resolved to `ask`. Default to running stage 6; never open.
14. **Add the Muggle E2E check to this repo's CI** — gate: [`autoInstallCiWorkflow`](../muggle-preferences/preference-gates/autoInstallCiWorkflow.md), only if step 12 found the workflow missing and the gate resolved to `ask`. Default to `skip`; open, with add / skip. Record the value in `state.md` as `CI check: add | skip`; stage 7 acts on it.

Never add a "confirm these defaults?" question, in the session or on the PR.

**Where an open item goes.** Record each one in `state.md` under `## Open decisions` — its id (`preflight-<item>`, e.g. `preflight-validation`), question, options and the default taken. When Stage 2.5 opens a design PR, it posts them there as decision comments ([`design.md`](design.md#design-pr)). When no design PR is owed — a supplied spec or a trivial change — nothing is posted: the default stands, and the handoff names it.

## Merged design specs

A task of the form `build design <PR url> spec=<spec path> slug=<build-slug>` comes from post-merge cleanup ([`cleanup.md`](cleanup.md#build-hand-off)) on a merged PR carrying a design spec. Its slug is `<build-slug>`, and its task is the spec at `<spec path>` as merged in that PR. Write `Design: finalized — <PR url> merged <mergedAt>` into `state.md` beside the pre-flight answers (`mergedAt` from `gh pr view <PR url> --json mergedAt`), so Stage 2.5 is closed, and `Spec document:` per the rule below. Stage 2 takes the spec's build list — its unchecked checklist items, or its `pending/` tracker's — as the requirements' scope.

## Output

Write **`state.md`** with every resolved value, verbatim, in this format:

```markdown
# Session state

**Slug:** <slug>
**Current stage:** 1/7 (pre-flight complete)
**Last update:** <ISO-8601 timestamp>

## Pre-flight answers

- Task: <one-line goal>
- Repos: <repo1>, <repo2>
- Wave: <on | off — reason | N/A (single repo)>
- Wave members: <one line per repo when on — `<owner/repo> → <worktree path> (branch <branch>)`; see wave-e2e.md>
- Sibling changes: <slugs of this session's other changes, or none; see background-e2e.md>
- Branch: <branch-name>
- Spec document: <repo-relative path> | none
- Ticket: <Linear identifier or URL | none>
- Brain: none | <folder | git> <location> (<ready | unreachable | unconfirmed>)
- Working tree: <absolute path of the change's worktree>
- Validation: <strategy>
- Local URL: <url or N/A>
- Backend status: <up | down | N/A>
- Ring: <ring> (<source>) | open — <rings found>
- Muggle Test projects:
  - uncovered @ <ring> → <name> (<uuid>) [<url>] — provisional: <evidence>
  - uncovered @ <ring> → open: provisional — no candidate
- Test credentials: <existing | new | skip>
- PR target: <branch>
- Auth status: <ok | re-authed | N/A>

## Blockers
<none | bulleted list>

## Open decisions
<none | one line per open item — `preflight-<item>`: <question> — options <1. … | 2. …> — default <n>>
```

`Spec document:` is the change's spec file, recorded only for a path in the PR's repo, so `muggle decision post` can write a decision into it ([decision channels](../_shared/decision-channels.md)). A spec that lives in another repo is `none`. `Ticket:` is the Linear issue the request names, as an identifier (`ENG-123`) or its URL, and `none` when it names none; `muggle decision post` posts there when `decisionDocument=ticket`. `Working tree:` is the slot's checkout, an absolute path, one line per repo when multi-repo; with several, `post` picks the one whose origin and branch match the PR.

Also initialize `iterations/001.md` with a header:

```markdown
# Iteration 001 — <ISO-8601 timestamp>

### Stage 1 — Pre-flight (<timestamp>)

<verbatim copy of pre-flight answers>
```

## Handoff

Return control to the muggle-do driver with a one-line summary naming the defaults taken: `pre-flight complete — <repo>, branch <branch> → <PR target>, <validation>; <n> open decision(s) go to the design PR | defaults taken for <items>; reply to override. Proceeding to requirements and design.` Add the login URL when item 10 started one, and one line saying where the design goes: the brain, or, with `Brain: none`, `Designs stay with the repository's own docs — muggle brain setup connects a knowledge base.` Print nothing else of the answers — they are in `state.md` and the iteration log. The line ends without a question.

## Non-negotiables

- Zero questions in the session. A genuine decision is an open item for the design PR, never a question-tool call.
- Silent detection **must** run before any item is resolved — never open a decision on a value you can detect.
- Every detected value is a default, not a lock — the user overrides it by replying to the handoff line.
- Missing `state.md` or `iterations/001.md` at the end of this stage is a stage failure. Several changes → one session directory each, all written before Stage 2 starts on the first.
