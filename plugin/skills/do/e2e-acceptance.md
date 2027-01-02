# E2E Acceptance Agent (Stage 6)

You are executing E2E acceptance validation for the muggle-do cycle.

Stage 6 of `muggle-do`. Runs browser acceptance tests against code changes and records evidence for downstream PR rendering.

Standalone subagent (different invocation path, used by `muggle-test` Mode C): [`../../agents/acceptance-tester.md`](../../agents/acceptance-tester.md).

## Turn preamble

Start the turn with:

```
**Stage 6 — E2E acceptance** — running browser tests against the validation target from pre-flight.
```

## Design

This stage is **mode-driven by pre-flight**:

- `local-e2e` runs the local browser flow (`test-feature-local` approach).
- `unit-only` or `skip` does not execute browser runs and must emit an explicit non-pass verdict (`SKIPPED` / `UNIT-ONLY` equivalent in downstream reporting).

**Every SKIPPED exit from this stage** (Step 0 poll-only, Step 1 `unit-only`/`skip`, Step 1.5 placeholder branch) also runs `echo "MUGGLE_E2E_SKIP: <CODE>: <detail>"` as a single Bash call before exiting — it records the skip in guardrail session state so the Stop-hook E2E gate releases instead of blocking the turn.

The skip is judged in the checkout the call stands in. When the session stands outside the PR's checkout, move there in the same call, by full path: `cd "<checkout>" && echo "MUGGLE_E2E_SKIP: <CODE>: <detail>"`. Only folder moves may precede the `echo`, and the checkout must hold a change this session opened a PR for or watches; anything else is refused with the reason.

`<CODE>` is one of `NO_WEB_SURFACE`, `DEV_SERVER_UNREACHABLE`, `EMPTY_DIFF`, `MUGGLE_AUTH_DOWN`, `NO_PR`, `USER_WAIVED`, `NO_APP_LOGIC_CHANGE`, `NOT_APPLICABLE` — the one list of skip codes, which other files reference rather than restate — and the guardrail checks it before the gate releases. Every code but `NOT_APPLICABLE` names a fact the guardrail checks for itself, about the environment or about which paths a commit range touched. "Static page", "layout only", "unit tests cover it" and "verified with another tool" are not reasons E2E cannot apply — cite a code that holds, or run the tests. `USER_WAIVED` needs the user's own literal `SKIP E2E` in the transcript, never an inferred go-ahead. A rejected declaration is answered with the check that failed, and the turn stays blocked.

`NOT_APPLICABLE` is the last resort, for a change no browser run can exercise and no verifiable code covers — an email template, a backend path the UI never reaches, a scheduled job. Its detail is the reason, in at least four words, and the PR's walkthrough comment shows that reason as the agent's own judgment, marked unverified, for the reviewer to accept or push back on. Never cite it to avoid a run that could happen.

`NO_APP_LOGIC_CHANGE` belongs to a watcher cycle's minor tail ([`cycle-size.md`](cycle-size.md)), never to a Stage 6 exit. Its detail opens with the cycle's starting commit. Muggle diffs that commit against HEAD and accepts only when every changed path is docs (`*.md`, `*.markdown`, `*.rst`), tests (`*.test.*`, `*.spec.*`, `__tests__/`, `__snapshots__/`, `__mocks__/`, `test_*.py`, `*_test.py`, `*_test.go`, a root-level `test/` or `tests/`), lint/format config (ESLint, Prettier, Stylelint and markdownlint config or ignore files, `biome.json`, `.editorconfig`), or CI config (`.github/workflows/`, `.gitlab-ci.yml`). A commit it cannot resolve, an empty diff, or any other path — a comment-only edit in a source file included — fails. After a rebase, or a push that synced onto a moved base, the detail opens with `<pre_cycle_sha>..<base_tip_sha>` instead: Muggle checks HEAD contains the base tip, then compares the PR's own patch before and after — `git diff -U0 <base_tip_sha>...<pre_cycle_sha>` against `git diff -U0 <base_tip_sha>...HEAD`, changed lines only — and applies the same path set to the paths whose patch differs. None differing, the clean replay, passes; what the base brought in is never read as the cycle's change.
- `staging-replay` is not executed in this stage path and should be surfaced as `INCONCLUSIVE` unless the caller has already routed to a dedicated staging runner.

For local runs, the tool boundaries are:

| Scope | MCP tools |
| :---- | :-------- |
| Cloud (projects, cases, scripts, auth) | `muggle-remote-*` |
| Local (Electron run, results — the studio publishes during the run) | `muggle-local-*` |

This keeps execution deterministic: local runs do not depend on cloud replay execution availability.

## Input

You receive everything from `state.md` already — pre-flight resolved it:

- `localUrl` — the running validation target URL (typically localhost in local mode)
- The `Muggle Test projects:` lines — one resolution per touched area, written by impact analysis ([`impact-analysis.md`](impact-analysis.md#output-state--projects))
- The validation strategy (`local-e2e`, `staging-replay`, `unit-only`, `skip`)
- Test-user credential status (existing / new / skip), when credentials are needed
- The list of changed repos, files, and a summary of changes
- The requirements goal
- The `e2eScope` from impact analysis — the impacted, retired, and new use cases and test cases this stage runs, one entry per resolved `(projectId, url)`
- In a forward run, the PR Stage 5.5 opened from the working tree — the run's [PR progress](../_shared/dev-loop/run.md#pr-progress) shows on it, and Stage 7 settles its walkthrough

## Your Job

### Step 0: Consume the validation context (no user questions)

Read `state.md`.

**No `## Pre-flight answers` block at all** → the session was seeded poll-only (e.g. by auto-track, [`../muggle-pr-followup/auto-track.md`](../muggle-pr-followup/auto-track.md)). Treat `Validation` as `skip`: emit a `SKIPPED` report citing the code that holds — `NO_WEB_SURFACE` when the repo serves nothing to drive, `NOT_APPLICABLE` when no browser run can reach the change — and exit cleanly. Never `NO_PR`: this cycle is on a PR, so the guardrail refutes it and the walkthrough stays unsettled. When a browser run *could* reach the change, no code holds: report `SKIPPED` without declaring one and leave the walkthrough to the owner's E2E decision. The watcher owns no E2E context by design; "no context" is a clean skip, not a failure.

Otherwise the block was seeded by pre-flight or bootstrap per [`../_shared/resolve-e2e-validation-context.md`](../_shared/resolve-e2e-validation-context.md) — read it the same way regardless of seeder. The persisted `Validation` field (`local-e2e`, `staging-replay`, `unit-only`, `skip`) picks execution vs early-exit below. In a forward run, [`autoE2ETest`](../muggle-preferences/preference-gates/autoE2ETest.md) `ask` was resolved by pre-flight Q13; in a watcher cycle there is no per-tick pre-flight, so `Validation` **is** the standing decision — don't re-resolve `ask`.

For a `local-e2e` block, use `Local URL`, the `Muggle Test projects:` lines, and the working-tree path from `state.md`. Missing any → seeding bug; escalate with the session path and halt; do not ask the user. A `Muggle Test projects:` line that reads `open:` is not missing: Step 1.7 handles it.

### Step 0.4: Wave cycles

`state.md` records `Wave: on` → this stage runs **once for the whole wave**, not per repo, per [`wave-e2e.md`](wave-e2e.md): the wave stack starts from every member's worktree, test cases are selected against the union of diffs, each case runs once, and each failure names its `implicatedRepo`. The steps below apply with those changes.

### Step 0.45: Background lane

When other work is in front of the session as this change reaches Stage 6, the main session runs none of the steps below: it records `E2E lane: background`, queues the change, and dispatches a background `acceptance-tester` to execute them per [`background-e2e.md`](background-e2e.md). Executing as that agent, follow its rules — in particular, a `SKIPPED` exit returns its code in the report and runs no `MUGGLE_E2E_SKIP` echo; the main session declares it from the PR's worktree once the report returns.

### Step 0.48: Test targets

Run [`test-preflight.md`](../_shared/test-preflight.md) with `--unattended` from each changed repo's worktree, now that the diff is final, and replace `Test targets` in `state.md` with its answer. Where the user picked the validation strategy and it was `unit-only` or `skip`, run no iOS test either.

- **A web target, or no iOS target** → the steps below, unchanged.
- **An iOS target** → [Step 4.5](#step-45-test-the-ios-app), whatever the web part does. `Validation`, the dev server, the Muggle Test project and the `e2eScope` decide only the web part, so a `SKIPPED` exit, a readiness halt or an unsettled area below never skips Step 4.5: run it first.
- **Only an iOS target** → Step 1's sign-in check, then Step 4.5, Step 5 and Step 7. No browser case is owed.

### Step 0.5: Readiness check

A scope with deliverable checks and no browser case runs none of these and goes to Step 5. Otherwise a `local-e2e` cycle runs these before any `muggle-local-execute-*` call, every cycle — even when pre-flight already reported the app ready, since a server can die while stages 2–5 run and a healthy one fast-exits:

1. **Dev-server + backend readiness** — invoke [`muggle-test-prepare`](../muggle-test-prepare/SKILL.md) from the cycle's worktree, passing the PR target as `base` and stating that a cycle with a PR in play is calling (it halts rather than asks) — the readiness/service-start owner (idempotent fast-exit when healthy; probes via `dev-server-readiness.md` and starts what is down). It syncs the worktree onto the latest base before starting anything, and serves every other repo from its latest default branch. Its readiness table must show the cycle's worktree as the `Source` of the changed repo's services, at the worktree's current HEAD; any other source is not ready. Still not ready after its start attempts → the readiness halt below. A busy stack is a wait, not a halt: while the claim waits in the lease queue, its position goes on the PR's walkthrough comment as `running: queued for the local stack, position N` via [cycle progress](../muggle-pr-visual-walkthrough/SKILL.md#cycle-progress), never as a session message ([`../_shared/never-block.md`](../_shared/never-block.md)); the session acts on the grant.
2. **Auth** — `muggle-remote-auth-status` must be `authenticated`; else escalate. An API-key `credentialSource` (`api-key-env`, `api-key-file`) drives a local run: never start `muggle-remote-auth-login` for it. A run the backend refuses the key for stops before the browser opens; escalate with its error.
3. **Identity tenant/domain match** — if test credentials were marked `existing`, confirm the repo's configured identity tenant/domain matches the recorded tenant/domain. Mismatch → halt.

**Readiness halt.** The cycle planned a browser run and still owes it, so an app that cannot be brought up halts the cycle and is never a `SKIPPED` exit: declare no skip code, write no waiver, run nothing downstream. Report the URL probed, what `muggle-test-prepare` tried (the start command and how it failed, or the approval its `HALTED:` line names as missing), and that the PR's walkthrough is unsettled — in the session and on the PR's walkthrough comment via [cycle progress](../muggle-pr-visual-walkthrough/SKILL.md#cycle-progress); then end the turn on no question and wait for the user to bring the app up. This holds for unattended runs and for a request that asked for the PR. A forward cycle leaves its PR open with the walkthrough unsettled, so its walkthrough check stays red: it posts no walkthrough, runs no Stage 7.5 and arms no watcher. Nothing more is owed that PR until the app answers, so run `echo "MUGGLE_WALKTHROUGH_SKIP: readiness halt — <PR URL>"` and `echo "MUGGLE_WATCH_SKIP: readiness halt — <PR URL>"`, which keep the Stop gates from pressing for a walkthrough or watch the halt withholds. A watcher cycle pushes nothing and escalates through its own path, which keeps the watcher running. A run that failed because the app never answered (connection refused, page never loaded) returns to item 1, and still down is this halt. A Stop-hook reminder that E2E is still owed does not lift it.

Only the app not answering is this halt. A run the runner itself lost while readiness passes — an Electron or MCP crash, a Studio abort before the first step — is a failing run, however often it repeats: record it in the Failed block and go on to Stage 7, which retitles the PR `[E2E FAILING]` for Stage 7.5 to classify.

### Step 1: Authentication already verified

Pre-flight handled auth. If `muggle-remote-auth-status` somehow shows expired here (session clock skew, etc.), re-auth silently via `muggle-remote-auth-login` + `muggle-remote-auth-poll` — but do not ask the user "continue with this account?" again.

If validation is `unit-only` or `skip`, the scope's test cases — the criteria whose category flow is **Verified by** test cases ([`../_shared/deliverable-categories.md`](../_shared/deliverable-categories.md#category-flows)) — get no run: emit a `SKIPPED` report citing the code that holds — `NO_WEB_SURFACE` when the repo has nothing to drive, `DEV_SERVER_UNREACHABLE` when it does but nothing answers — and exit cleanly. Every other criterion follows its own flow: under `unit-only`, a scope that also holds deliverable checks records that code as the report's `**Browser skip:**` line instead and goes straight to Step 5 rather than exiting. This is the only exit `DEV_SERVER_UNREACHABLE` belongs to, because pre-flight never planned a browser run; on a `local-e2e` cycle an unreachable server is the Step 0.5 readiness halt.

If validation is `staging-replay`, emit `INCONCLUSIVE` with reason `staging replay not handled in Stage 6 local runner path` and exit cleanly.

### Step 1.5: Placeholder branch detection

Read `pathClassification` from the impact-analysis output (emitted by `do/impact-analysis.md`). If it is `none` — i.e. `git diff <default-branch>...HEAD --stat` was empty after rebase — there is no code under test and running test cases would only re-test master. Write a SKIPPED result citing `EMPTY_DIFF` to the E2E report (or return that verdict to the caller) and exit the stage cleanly. **Do not** synthesize test cases or run anything.

### Step 1.7: Route per resolved area

Steps 2 onward run once per `(projectId, url)` entry of `e2eScope`. The entry's `url` is the area's local address its cases run against, in place of `Local URL` for that entry, whatever the ring ([`impact-analysis.md`](impact-analysis.md#output-state--projects)); its `projectId` is the project those cases belong to, the only thing the ring chose. Never route by a path classification and never hardcode a product path in this stage.

A `Muggle Test projects:` line that reads `open:` is an area [`project-resolution.md`](../_shared/decisions/project-resolution.md) left unsettled. It has no entry, so its run is skipped with that reason: the report lists it under the scope's `skipped areas`, and the other entries run. Post its decision once, before the first run, unless the PR already carries one with that id:

```bash
muggle decision post --slot <abs slot> --repo <owner/repo> --pr <n> --id project-<area>-<ring>      --question "Which Muggle Test project holds the tests for <area> at <ring>? <candidates (name, uuid, evidence) | none fits>"      --option "<name> (<uuid>)" ... [--option "create a new project"] [--default <n>] --blocks e2e-project
```

Act on the line `post` prints per [decision channels](../_shared/decision-channels.md). The question path, its options, its default and the no-PR case follow the rule's [Ask when](../_shared/decisions/project-resolution.md#ask-when); this stage only supplies the id, the candidates as options, and `--blocks e2e-project`.

When every area is unsettled, no entry runs and there is no report to settle the walkthrough with. Declare no skip code: none holds, and the owner's answer is what settles it. The PR's walkthrough comment keeps its progress rows and its check stays red. Keep the forward hold set, as the readiness halt does: run no Stage 7, 7.5 or 8, leave `forward_stages_in_flight` set, and say so on the Stage 8 line ([`open-prs/forward.md`](open-prs/forward.md#stage-8-handoff)). The watch Stage 5.5 armed keeps polling and wakes on the answer, held or not ([`contract.md`](../muggle-pr-followup/contract.md) Step 3.5). Lifting the hold early would let the red check dispatch fix-ci, which re-enters this step, finds every area still unsettled and repeats until its budget is spent; the open `e2e-project` decision is the only thing pending. Write the Stage 6 marker as `Stage 6 done — SKIPPED (no code): project decision pending — <decision ids>` to `iterations/<NNN>.md`: it is the **waiting marker** that lets the watcher dispatch the answer under the hold ([`contract.md`](../muggle-pr-followup/contract.md) Step 3.5). Then run `echo "MUGGLE_WALKTHROUGH_SKIP: project decision pending — <PR URL>"` so the Stop gate does not press for a walkthrough the cycle cannot yet post.

When some areas are unsettled and others run, the cycle's one report covers the entries that ran and lists the rest under `skipped areas`; Stage 7 settles the walkthrough with it, passing those areas as the report's `skippedAreas` ([`e2e-report-assembly.md`](../muggle-pr-visual-walkthrough/e2e-report-assembly.md)), so the walkthrough shows each untested area without failing its check. The open decisions stay pending beside it, and their answers dispatch once Stage 8 lifts the hold.

#### Resuming on a project answer

Dispatch ended the watch ([`respawn-watcher.md`](respawn-watcher.md)), so every exit of this path ends in a respawn, `stop` excepted; a PR that still carries `forward_stages_in_flight` leaves through the Stage 8 handoff, whose tick is that respawn.

The watcher dispatches `muggle-do decision project-<area>-<ring> choice=<n|other: text> blocks=e2e-project on <pr-url> slug=<slug>` ([`input-routing.md`](input-routing.md)). An answer whose id matches no `open:` line is stale: respawn per [`respawn-watcher.md`](respawn-watcher.md) and do nothing else. Otherwise:

1. Apply the rule's after-an-answer step: add the answered area and ring to `.muggle-ai/routing.json` and commit the entry on the change's branch, pushed per [`../_shared/vcs/common/push-to-branch.md`](../_shared/vcs/common/push-to-branch.md). `create a new project` runs [`muggle-project-create`](../muggle-project-create/SKILL.md) for the area's URL in the cycle's ring first.
2. Rewrite the area's `state.md` line as a resolution naming the answer's comment as its evidence, scope that project per [`impact-analysis.md`](impact-analysis.md#output-state--e2escope), and run Step 0.5, then Steps 2 onward, for the new entry alone.
3. Add the entry's tests to the cycle's one report, read back from the Stage 6 marker in `iterations/<NNN>.md`, drop the answered area from its `skipped areas`, and settle the PR's walkthrough with it per [Stage 7](open-prs/forward.md#stage-7--report-on-the-pr).
4. Route a failed or inconclusive entry through [`e2e-repair.md`](e2e-repair.md) before the respawn, as Stage 7.5 does.
5. As the last action, lift a forward hold that is still set and hand off per [Stage 8](open-prs/forward.md#stage-8-handoff); with no hold set, respawn the watcher per [`respawn-watcher.md`](respawn-watcher.md).

#### Resuming on an owner-request answer

Dispatch ended the watch ([`respawn-watcher.md`](respawn-watcher.md)), so every exit of this path ends in a respawn.

The watcher dispatches `muggle-do decision owner-<kind>-<subject> choice=<n> blocks=owner-request on <pr-url> slug=<slug>` ([`input-routing.md`](input-routing.md)). An answer whose id matches no `owner request <id>` entry in the Stage 6 marker in `iterations/<NNN>.md` is stale: respawn per [`respawn-watcher.md`](respawn-watcher.md) and do nothing else. Otherwise:

1. Apply the rule's [after-an-answer step](../_shared/decisions/owner-requests.md#after-an-answer), re-checking the evidence first. It leaves each held case in one of four states:
   - **Released** — go to step 2. A `wallet` top-up is re-checked by that re-run ([evidence](../_shared/decisions/owner-requests.md#evidence)): a re-run that stops on balance again is the evidence still missing, so the case is Re-requested, or Stopped once already re-requested.
   - **Re-requested** — a `done` on the first request with the evidence still missing: rewrite the case's reason in the Stage 6 marker to `owner request <id>` with the re-request's id, so its answer matches. The case stays held under its `owner-decision` hold ([`e2e-repair.md`](e2e-repair.md#unrepaired-cases)).
   - **Skipped** — the case leaves the report's `tests` and becomes a `skippedAreas` entry `{ area: <case title>, ring: <ring>, reason: "owner skipped <id>" }` ([`e2e-report-assembly.md`](../muggle-pr-visual-walkthrough/e2e-report-assembly.md)), so the walkthrough lists it under **Areas not tested** and the verdict never changes. Rewrite the marker reason to `owner skipped <id>`. It is not re-run.
   - **Stopped** — a `done` on the re-request with the evidence still missing, which posts no further request. The case stays `inconclusive` with `repairHold` kind `owner-decision` and `unblockedBy` set to the rule's `Open:` line. Rewrite the marker reason to `owner open <id>`. It is not re-run.
2. Re-run only the cases the request held that were released: scope them as a Stage 7.5 re-run does, and run Step 0.5, then Steps 2 onward, for them alone. A released case whose re-run stops on the same owner step again, such as a balance stop after a `done` on the top-up, returns to step 1 as Re-requested, posting the re-request per the rule, or as Stopped when its answered request was already the re-request; it is never held under the answered id.
3. Fold every held case's result into the cycle's one report, read back from the Stage 6 marker, and settle the PR's walkthrough with it per [Stage 7](open-prs/forward.md#stage-7--report-on-the-pr), whichever state the answer left them in.
4. Route a failed or inconclusive case through [`e2e-repair.md`](e2e-repair.md) before the respawn, as Stage 7.5 does.
5. As the last action, respawn the watcher per [`respawn-watcher.md`](respawn-watcher.md).

### Step 2: Load the scope

The cases to run are the `e2eScope` impact analysis recorded in its `iterations/<NNN>.md` marker ([`impact-analysis.md`](impact-analysis.md#output-state--e2escope)): every impacted test case plus every new one. Do not re-list the project or re-select by judgment here; the scope was decided where the diff and the criteria were both in hand.

- **No scope, or `not-scoped`, on a cycle that reached this step** → run that file's scope procedure now and record it before going on. Never fall back to every case in the project.
- **A Stage 7.5 re-run** passes its affected test cases; they replace the scope for that run, and cases already created are not created again.
- **Retired use cases and test cases** are not run — the change replaced or removed what they verify. Nothing is deleted here: the report lists them as planned deletions, and [`cleanup.md`](cleanup.md) deletes them once the PR merges.
- **A flow the run shows the change reaches that no scoped case covers** is added with a one-line reason under the report's scope amendments. A scoped case is never dropped.

### Step 3: Create the new cases

Create what the scope planned, before any run:

1. **New use cases** — one `muggle-remote-use-case-create-from-prompts` call with every `newUseCases` instruction in its `instructions` array. Map each created use case back to its key.
2. **New test cases** — one `muggle-remote-test-case-generate-from-prompt` per `newTestCases` entry, all in one message, with the entry's `projectId`, the resolved `useCaseId`, and the case's `instruction`.
3. **Create every generated case** — `muggle-remote-test-case-create` for each, in parallel. Accept the generator's decomposition as-is ([`../_shared/test-case-design.md`](../_shared/test-case-design.md)): N micro-tests from one instruction are N test cases. Anything the request says a case must or must not touch goes in that case's `description` ([limits](../_shared/test-case-design.md#limits)); add it if the generator's draft dropped it. Record each `testCaseId` against its key; the report and a Stage 7.5 re-run name new cases by id.

A failed create leaves its entry `INCONCLUSIVE` with reason `case creation failed: <error>`; it stays in the report.

### Step 3.5: Satisfy each target's prerequisite chain

For every test case in scope after Step 3, resolve its prerequisite chain from the backend's test-plan graph and make each ancestor ready before the target runs, per [`../_shared/test-case-chain-readiness.md`](../_shared/test-case-chain-readiness.md). This stage is unattended, so follow that file's unattended-caller rule: a target whose chain cannot be satisfied is reported `INCONCLUSIVE` with reason `prerequisites unmet` and is not run. A chain unmet because an ancestor needs an owner step — a secret only the owner holds, a Gmail grant — is held as Step 4's owner steps describe, with reason `owner request <id>`.

A target that runs without its prerequisite state spends its step budget re-creating that state — signing in, seeding data — and reports on what it lacked rather than on the change under test. That verdict reads as a product failure and is worth less than no verdict.

Ancestors generated here are prerequisites, not results: they belong in neither the Passed nor the Failed block of the report.

### Step 4: Run the dev loop, gather screenshots

For each scoped test case, run the shared loop in [`../_shared/dev-loop/run.md`](../_shared/dev-loop/run.md): `muggle-remote-test-script-list` by `testCaseId` with `runEnvironmentType: "local"` (this stage runs against localhost) to pick [replay vs regen](../_shared/dev-loop/run.md), [run once per record](../_shared/dev-loop/run.md#records), [execute with `timeoutMs`](../_shared/dev-loop/timeouts.md), [fetch the result](../_shared/dev-loop/failures.md) and [interpret failures](../_shared/dev-loop/failures.md), then read the studio-published [cloud refs and per-step screenshots](../_shared/dev-loop/publish.md) off the run result.

Inputs to the loop: `mode` from the script-exists check, `localUrl`/project from Step 1.7, `cwd` = the working tree recorded in `state.md`.

A re-run inside a repair cycle also posts the cycle's status when it starts and when it finishes, per [`../muggle-pr-visual-walkthrough/SKILL.md`](../muggle-pr-visual-walkthrough/SKILL.md#cycle-progress).

**Owner steps.** A case that needs a step only the owner can do — a missing secret, a Gmail grant, a handover failure, an `insufficient_balance` stop ([the wallet request](../_shared/failure-mode-handling.md#verdicts)) — is held, never failed. Before a case that reads a secret or an inbox runs, check that step's [evidence](../_shared/decisions/owner-requests.md#evidence); a handover or balance stop is its own evidence. When the evidence leaves the step undone, raise the request per [`owner-requests.md`](../_shared/decisions/owner-requests.md#ask-when) with `--blocks owner-request` (act on the line `post` prints per [decision channels](../_shared/decision-channels.md)), record the case `INCONCLUSIVE` with reason `owner request <id>`, and run the remaining cases. A Stage 7.5 re-run or a whole-suite re-run that reaches the same need while its request is still open reuses the case's current id, which is the `-2` id once re-requested, and posts nothing new. A re-run after the owner answered `done` follows [the resume](#resuming-on-an-owner-request-answer) instead.

Each record's run is its own report entry carrying its `runSettingsId` and `resolutionLabel`. A record skipped because its primary failed is an Inconclusive entry with reason `primary failed`, not a skipped test case.

### Step 4.5: Test the iOS app

Only for an iOS target from Step 0.48. Take the behaviors from the acceptance criteria the change touches, one atomic goal each, and run them per [`ios-run.md`](../_shared/ios-run.md) at the location preflight decided, under its unattended rules. On `run-on-infrastructure` the project is the one `state.md` records for the area; with none, the entry is `not run`. Its [result table](../_shared/ios-run.md#passed-failed-inconclusive) gives the verdict.

| Preflight `action` or run | Entry in the **iOS** block |
| :------------------------ | :------------------------- |
| `run-here`, `run-on-infrastructure` | `passed`, `failed` or `inconclusive` per behavior, as the tool recorded it |
| A cancelled run | `cancelled` |
| `stop`, `refuse`, `offer-setup`, `ask-user` | `not run`, with preflight's `reason` |
| A build that failed, or a build command nobody has approved | `not run`, with what the user must do |
| A run the tool refused to start | `not run`, with what the refusal says to do |

- A Mac that could run the test but is not set up is `not run`. Never set it up from a cycle, and never send the app to Muggle AI's infrastructure instead: only preflight's `run-on-infrastructure` uploads it.
- Only `passed` is a pass. `inconclusive`, `cancelled` and `not run` are gaps and count as inconclusive toward the overall verdict.
- iOS entries have no cloud test case: create none for them, and keep them out of the Passed, Failed and Inconclusive blocks, which feed the walkthrough.
- [`e2e-repair.md`](e2e-repair.md) takes them as it takes Deliverables entries: a `failed` entry is `repair`, and its re-run repeats this step for that behavior; every other gap is `ask`, naming its reason.

**Settling the PR when no browser case ran.** When every iOS entry is `passed`, declare `echo "MUGGLE_E2E_SKIP: NO_WEB_SURFACE: iOS app, tested in the simulator; results are in the PR description"`. When any entry is not, declare no skip code: a skip would turn the PR's walkthrough check green for an app that did not pass. Leave that check red, and run `echo "MUGGLE_WALKTHROUGH_SKIP: iOS results are in the PR description — <PR URL>"`.

### Step 5: Run the deliverable checks

Run every `deliverableChecks` entry of the scope per [`../_shared/deliverable-categories.md`](../_shared/deliverable-categories.md): obtain the artifact from the working tree recorded in `state.md`, run each planned probe plus the category's review, and record one report entry per check in the **Deliverables** block. Probe output, extracted frames, and transcripts go in a scratch directory outside the worktree, recorded as the entry's `evidenceDir`. A check that could not run is an `INCONCLUSIVE` entry with its reason, never absent.

Deliverable checks do not satisfy the session's browser E2E gate. A cycle that ran no browser case still declares its browser skip with `echo "MUGGLE_E2E_SKIP: <CODE>: <detail>"`: `NO_WEB_SURFACE` when that holds, else `NOT_APPLICABLE` with a detail naming the categories checked instead, e.g. `NOT_APPLICABLE: change ships only video and image deliverables, verified by deliverable checks DC1-DC2`.

### Step 7: Collect Results

For each test case:
- Record pass or fail from the run result
- If failed, capture the error message, failure step index, and `artifactsDir` for local debugging
- A studio verdict of `bug_detected` (`**Studio Verdict:** Bug Detected (bug_detected)` on `muggle-local-run-result-get`) is failed: it is a product bug the run proved. Surface it to the user as a bug in their app; do not retry, regenerate, or debug the test
- In `local-e2e` mode, every scoped test case must be executed — generate a new script if none exists (no skips)

## Output

**E2E acceptance report:** one per cycle, holding the tests of every `(projectId, url)` entry. Record it in this stage's marker in `iterations/<NNN>.md`, beside the scope, so a project answer's resume adds to it.

**Passed:** (count)
- (test case name):
  - testCaseId: `<id>`
  - runSettingsId: `<id>` (the run result's `cloudRunSettingsId`; omit when absent)
  - resolutionLabel: `<width>×<height>` (the record's size, e.g. `390×844`; omit with `runSettingsId`)
  - testScriptId: `<id>`
  - runId: `<id>`
  - viewUrl: `<url>`
  - steps: `[{ stepIndex, action, description, screenshotUrl, afterScreenshotUrl }, ...]`
  - runSummary: the run's closing halt step, `{ isRecorded: true, headline, status, verdict, blockingIssues, screenshotUrl }` or `{ isRecorded: false }` when the run has no `summaryStep` (mapping in `../muggle-pr-visual-walkthrough/e2e-report-assembly.md`)

**Failed:** (count)
- (test case name):
  - testCaseId: `<id>`
  - runSettingsId: `<id>`
  - resolutionLabel: `<width>×<height>`
  - testScriptId: `<id>`
  - runId: `<id>`
  - viewUrl: `<url>`
  - failureStepIndex: `<index>`
  - error: `<message>`
  - steps: `[{ stepIndex, action, description, screenshotUrl, afterScreenshotUrl }, ...]`
  - runSummary: as for Passed
  - artifactsDir: `<path>` (for local debugging)

**Inconclusive:** (count) — use for runs that couldn't yield a pass/fail signal: no replayable script, environment precondition unmet, prerequisites unmet (Step 3.5), infra error, agent stalled on auth/cookie banner before reaching the assertion, missing secrets. The product is **not** implicated — that's `failed`, not `inconclusive`.
- (test case name):
  - testCaseId: `<id>`
  - runSettingsId: `<id>`
  - resolutionLabel: `<width>×<height>`
  - runId: `<id>` (synthesize a UUID if no run started)
  - viewUrl: `<url>` (project-level run-results fallback when no specific run URL exists)
  - reason: `<one short sentence>`
  - steps: `[{ stepIndex, action, description, screenshotUrl, afterScreenshotUrl }, ...]` (empty only when the run produced no steps)
  - runSummary: as for Passed

**Deliverables:** (count) — one entry per deliverable check from Step 5, in the report-entry shape of [`../_shared/deliverable-categories.md`](../_shared/deliverable-categories.md#report-entry). Omitted when the scope planned none.

**iOS:** (count) — one entry per behavior from Step 4.5. Omitted when there is no iOS target.
- (behavior):
  - result: `passed` | `failed` | `inconclusive` | `cancelled` | `not run`
  - location: `this Mac` | `Muggle AI's infrastructure` | none, when not run
  - locationReason: preflight's `reason`
  - runId: `<id>` (omit when no run started; never invent one)
  - reason: what went wrong and what to do next (omit when passed)

**Browser skip:** `<CODE>: <detail>` — only when Step 1 skipped the browser part of a cycle that still ran deliverable checks.

**Scope:** (from `e2eScope`, after Step 3)
- impacted: `<testCaseId>`, ...
- new: `<key>` → `<testCaseId>`, ...
- retired (not run — deleted after merge): use case `<useCaseId>`, ...; test case `<testCaseId>` → replaced by `<testCaseId>` | removed, ...
- amendments: `<testCaseId>` — `<reason>`, ...
- skipped areas: `<area> @ <ring>` — `<open reason>`, ...

**Metadata:**
- projectId: `<projectId>` — the first entry's; the schema takes one, and each test's `viewUrl` carries its own dashboard link
- entries: `<projectId>` @ `<url>`, ... — every `(projectId, url)` entry this report covers

**Overall:** PASS | FAIL | PARTIAL | INCONCLUSIVE | BLOCKED | SKIPPED — see [`../_shared/failure-mode-handling.md`](../_shared/failure-mode-handling.md) section F for the canonical taxonomy. Deliverable and iOS entries count toward it like test cases: a `FAIL` or `failed` entry fails the run, and an `INCONCLUSIVE`, `inconclusive`, `cancelled` or `not run` one is a gap. A browser skip beside deliverable entries is not `SKIPPED` — the run's verdict comes from the entries that ran.

A non-passing verdict does not end the cycle. [`e2e-repair.md`](e2e-repair.md) consumes this report at Stage 7.5 and root-causes every Failed and Inconclusive entry before a watcher is armed, so write those blocks in full — the bucket, failing step, and `artifactsDir` recorded here are that stage's entire input.

Failed runs use the same evidence + diagnosis assembly as the interactive debug path ([`../_shared/debug-failed-run.md`](../_shared/debug-failed-run.md) Steps 1–2) — write that evidence into the **Failed** block above. This stage is autonomous, so it skips Step 3's interactive offer.

## Hard constraints

- **Do NOT shut down the dev server.** The caller manages dev-server lifecycle.
- **Do NOT delete or move workspace config/state files** (for example `.muggle-ai/`, `.env.local`, or equivalent runtime config artifacts) in the worktree.
- **Do NOT call destructive remote MCP tools** — no `*-delete`, `*-revoke`, `*-cancel`, or `*-update` against remote-owned definitions.
- **One replacement script generation max per stage cycle.**
- **Honor `wallTimeBudgetSec` from the caller** — on approach, write a PARTIAL report; never silently exceed.

## Non-negotiables

- No silent auth skip; always verify with `muggle-remote-auth-status` first.
- Replay/timeout/result discipline per [`../_shared/dev-loop/run.md`](../_shared/dev-loop/run.md) — never hand-build `actionScript`, always pass `timeoutMs`, read structured run-result fields.
- No hiding failures: surface errors, exit codes, and artifact paths.
- In `local-e2e` mode, every scoped test case must be executed — generate a new script if none exists (no skips).
- The studio publishes every run during execution, so screenshots are cloud-accessible for PR comments — read the refs off the run result, never re-publish.
- **Never drop a test case from the report because it "couldn't run cleanly."** A test that didn't reach its assertion is `inconclusive`, not absent. Dropping it produces misleading verdicts and pushes downstream PR-comment renderers to hand-write the comment — which is the failure mode this stage exists to prevent.
