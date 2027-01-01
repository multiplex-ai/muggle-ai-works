---
name: muggle-do
description: Take a feature request, spec, design, bug, or ticket and carry it autonomously to an opened pull request — write the code, test it, raise the PR. The PR carries real-browser proof: email-gated flows run through live test inboxes, logins through encrypted secrets, and prerequisite flows in test-graph order, with screenshots attached. Use whenever the user wants something built, implemented, added, or fixed with a PR opened, raised, or put up at the end — "implement rate limiting and raise a PR", "build the CSV export and put up a PR", "take this Jira ticket and run with it, ping me when the PR is up", "fix this bug and open a pr", or "muggle do …". Also handles the internal `address-reviews` directive the muggle-pr-followup watcher dispatches when new reviews land. Not for testing or validating existing changes (use muggle-test), nor watching a PR's incoming reviews (use muggle-pr-followup).
mandatoryStages:
  - ../do/input-routing.md
---

# Muggle Test Do

> Telemetry first step: see [`../_shared/telemetry-emit.md`](../_shared/telemetry-emit.md). Use `skillName: "muggle-do"`.

> Tool and command names here are host-neutral: [`../_shared/host-tool-equivalents.md`](../_shared/host-tool-equivalents.md) maps each to Claude Code, Codex and any other host.

Runs an autonomous dev cycle from requirements to PR. **Fire and review:** the user describes the task and walks away; every decision only they can make waits for them in the owner's channel as a decision posted with `muggle decision post` ([decision channels](../_shared/decision-channels.md)). The [muggle-pr-followup](../muggle-pr-followup/SKILL.md) watcher invokes `muggle-do` again with the *address-reviews* directive when new reviews land.

## Forward pipeline (fresh feature)

| # | Stage | File |
| :- | :---- | :--- |
| 1 | Pre-flight (defaults; open decisions go to the design PR) | [`../do/pre-flight.md`](../do/pre-flight.md) |
| 2 | Requirements | [`../do/requirements.md`](../do/requirements.md) |
| 2.5 | Design — a design PR; merging it approves the design and starts the build | [`../do/design.md`](../do/design.md) |
| 3 | Build | [`../do/build.md`](../do/build.md) |
| 4 | Impact analysis | [`../do/impact-analysis.md`](../do/impact-analysis.md) |
| 5 | Unit tests | [`../do/unit-tests.md`](../do/unit-tests.md) |
| 5.5 | Open PR | [`../do/open-prs.md`](../do/open-prs.md) |
| 6 | E2E acceptance | [`../do/e2e-acceptance.md`](../do/e2e-acceptance.md) |
| 7 | Report on the PR | [`../do/open-prs.md`](../do/open-prs.md) |
| 7.5 | E2E repair loop | [`../do/e2e-repair.md`](../do/e2e-repair.md) |
| 8 | Hand off to watcher | [`../muggle-pr-followup/SKILL.md`](../muggle-pr-followup/SKILL.md) |

**The PR opens before E2E.** Stage 5.5 opens it as soon as unit tests pass; Stage 6 then runs against the PR's head, its progress showing on the PR, and Stage 7 settles the walkthrough with the result. The walkthrough check stays red until then.

**Waves and streams.** A session's PRs are either a **wave** — one change split across repos — or a **stream** of independent changes, or both; [`../do/wave-or-stream.md`](../do/wave-or-stream.md) defines which is which, and pre-flight decides it once.

**Design PRs.** A change that needs a design stops after Stage 2.5 with a `[DESIGN]` PR carrying the spec. Merging it is the approval: the merge's cleanup resumes the cycle at Stage 3; closing it unmerged rejects the design. With a [folder brain](../_shared/brain.md) connected there is no design PR: the customer approves in the document or in a session, and the agent never approves for them. See [`../do/design.md`](../do/design.md).

**Multi-repo waves.** When a task's PRs need each other to work — one PR per repo — they form a wave: every repo's service starts from its branch, Stage 6 runs **one** E2E pass against the combined stack, and that same result is posted to every PR in the wave. See [`../do/wave-e2e.md`](../do/wave-e2e.md); pre-flight decides whether a cycle is a wave.

**Streams — several changes in one session.** Unrelated fixes — several bugs in one request, or a second task while the first is still in flight — are separate changes, each with its own session directory, worktree, PR, and E2E run; a wave is one change among them. When a change reaches Stage 6 while other work is in front of the session, its run goes to a background `acceptance-tester` and the session moves on; the report comes back to the main session, which carries that change through Stages 7–8. The machine's local-run lock belongs to one work session at a time: the change holding the stack lease runs all its ready cases side by side, and the others wait for it. A PR's walkthrough only ever carries its own change's run. See [`../do/background-e2e.md`](../do/background-e2e.md).

**Every PR is watched.** Each PR this skill opens is seeded and armed in the same turn as its create: Stage 5.5 Step 6 writes `prs.json` and `last_seen.json` and arms the watch, held, and Stage 8 lifts the hold and invokes the `muggle-pr-followup` skill with `<slug> <n> --wake=stage-handoff` once Stage 7.5 finishes — a skill invocation, never a shell command. The order is fixed, and it holds when the stage files were never opened: `gh pr create`, then `~/.muggle-ai/muggle-do/sessions/<slug>/prs.json` written with the new PR's number, then the arm per [`../muggle-pr-followup/arm-watcher.md`](../muggle-pr-followup/arm-watcher.md), then Stages 6–8. The tick never stands in for the seed or the arm: it refreshes a `prs.json` entry that must already exist. Nothing exempts a PR — not a docs-only or Markdown-only diff, `unit-only` validation, a trivial design, a bare "pr" request, nor stages skipped earlier in the session. The user never asks for the watch and is never offered it as an extra; a PR left unwatched gets review comments nobody answers. With no E2E to run, Stages 6–8 follow the arm at once: declare the skip, settle the walkthrough, clear Stage 7.5, tick. A gap in the PR's content — a stub, a placeholder, a finding the user never supplied — or doubt about its state never withholds the create or the tick: open the PR, name the gap in its `## Changes` and beside the tick, and let the watch carry the follow-up. Only a halt or an unmet Definition of Done line stops the create. A background [`do-runner`](../../agents/do-runner.md) seeds the slot and reports; the main session arms and ticks. Unrepaired E2E failures reach the watcher as an open decision on the `[E2E FAILING]` PR, and the watcher resumes the cycle when it is answered; only a `stop` answer leaves the PR unwatched.

## Execution protocol (non-negotiable)

The pipeline table lists **pointers, not summaries**. Open each stage's file and execute from it — running a stage off its one-line row here is how tests, E2E, and session state get silently skipped. If you have not read a stage's file this run, you have not run that stage.

**Bootstrap before any code, in order:**
1. Emit telemetry — [`../_shared/telemetry-emit.md`](../_shared/telemetry-emit.md), `skillName: "muggle-do"`.
2. Create `~/.muggle-ai/muggle-do/sessions/<slug>/` with `state.md` + `iterations/001.md` (pre-flight owns this; do it even when running unattended).
3. Add to the session task list one item per stage 1–8, Stages 2.5, 5.5 and 7.5 included — these stages are the checklist; never swap in your own decomposition. Several changes → one set of stage items per change.

**Per stage:** read the file → execute it → append one marker line to `iterations/<NNN>.md`, always in the form `Stage <N> done — <evidence>`, citing the evidence that file requires (jest exit code, E2E verdict + `runId`, screenshot path). The marker is the stage's last line, written after its notes, and carries the evidence itself: nothing between `done` and `—`, never a pointer such as `Stage 4 done (see below) —`. A stage is done only when its evidence is written, never on recollection.

### "Autonomous" / "without my intervention" collapses exactly one thing
Pre-flight takes its defaults and asks nothing. It does **not** license skipping telemetry, session artifacts, requirements, the Stage-2.5 design PR, unit tests, E2E (`autoE2ETest` defaults to `always`), browser verification, the gate below, the Stage-7.5 repair loop, or the watcher hand-off. Stage 7.5 investigates and repairs unattended too; only its user decision is deferred — a decision posted to the owner's channel ([decision channels](../_shared/decision-channels.md)), never waived on their behalf. Run the whole pipeline silently — never a shortcut.

### Definition of Done — gates before Stages 5.5 and 7
Each line holds, or is waived by a one-line reason written into `state.md` (silence is not a waiver).

Before Stage 5.5 opens the PR:
- `requirements.md` written (forward runs)
- `Design: finalized` recorded in `state.md` before Stage 3 edited a file (forward runs)
- Build clean — typecheck + lint on changed files
- New/changed logic carries unit tests (authored in Stage 3; Stage 5 only runs the suite)
- Unit suite run, PASS recorded
- Stage 4's `e2eScope` recorded, mapping every acceptance criterion to a test case, a deliverable check, or `unobservable` — or `not-scoped` with the condition that failed

Before Stage 7 settles the PR's walkthrough:
- A verdict recorded for every deliverable check in that scope
- E2E verdict recorded with `runId` for every case in that scope, per `autoE2ETest` — or `[E2E FAILING]`, or `SKIPPED` citing a verified skip code from [`../do/e2e-acceptance.md`](../do/e2e-acceptance.md), where each code's verification rule lives. Free-text reasons are rejected by the gate
- UI changes verified in a real browser with evidence (screenshot path or muggle `runId`); `curl` + `grep` is not verification

Opening a PR, or settling its walkthrough, with an unchecked, unwaived line of its gate is a cycle failure. A Stage 6 readiness halt ([`../do/e2e-acceptance.md`](../do/e2e-acceptance.md) Step 0.5) leaves the E2E line open: no skip code, waiver, or explicit request to open the PR closes it.

### Audit trail

Every cycle's closing message opens with the fenced block [`../do/audit-trail.md`](../do/audit-trail.md) defines: the unit tests involved, the E2E tests with results, links to the evidence, and what is missing. A prose recap does not replace it. It reports and gates nothing, and it comes after the last action: the watcher arms first.

## Address-reviews flow

When invoked with the directive (PR URL + slug + review ids), routes to [`../do/address-reviews.md`](../do/address-reviews.md). Shares stages 3–5 with the forward pipeline, then sizes the cycle from its diff per [`../do/cycle-size.md`](../do/cycle-size.md): a full cycle adds stage 6 and a fresh walkthrough, a minor one skips E2E under a verified `NO_APP_LOGIC_CHANGE`. Skips pre-flight, requirements, and PR creation. See the orchestrator for the cycle's exact step order, classification rules, and respawn logic.

## Input routing

`muggle-do` serves one interactive mode (the forward pipeline, from a fresh task) and four programmatic modes the watcher dispatches (address-reviews, fix-ci, rebase, post-merge cleanup). Resolve `$ARGUMENTS` to a mode per [`../do/input-routing.md`](../do/input-routing.md) before doing anything else.

## Preferences

| Preference | Gate |
| :--------- | :--- |
| `frontloadQuestions` | Every stage — `always` asks nothing in the session except in the owner's chat channel: Stage 1 takes defaults, Stage 2.5's design approval is a design-PR merge, and Stage 7.5's decision is posted to the owner's channel; `never` lets a later stage ask when a question arises ([rule](../muggle-preferences/preference-gates/frontloadQuestions.md)) |
| `autoE2ETest` | Stage 6 — run E2E every cycle (default `always`), or fold into pre-flight |
| `autoResolveConflicts` | On rebase conflict — `always` resolves autonomously behind a verify-or-rollback gate, `never` aborts + escalates; resolve from the configured preference (don't assume a default) |
| `autoRouteBuildToMuggleDo` | Front-door guardrail — route build/implement/fix requests through this pipeline (build delegated to superpowers); fired by the UserPromptSubmit guardrail, default `ask` |
| `autoInstallCiWorkflow` | Stage 7 — add the `muggle-walkthrough` CI check to a GitHub repo that lacks it, shipped in the PR; `ask` folds into pre-flight, default `ask`. An unedited copy from an earlier release is refreshed unless `never` |
| `autoBuildAfterDesign` | Post-merge cleanup — a merged PR carrying a design spec starts its build: `always` (default) resumes a design slot's build or starts a forward cycle on the spec, `ask` posts a decision on the merged PR and keeps its watch polling until it is answered, `never` only suggests it; a Stop gate holds the turn end until an `always` build starts ([rule](../muggle-preferences/preference-gates/autoBuildAfterDesign.md), [procedure](../do/cleanup.md#build-hand-off)) |
| `autoRunInBackground` | After input routing, forward pipeline and resume only — `always` hands the cycle to a background `muggle:do-runner` agent ([`plugin/agents/do-runner.md`](../../agents/do-runner.md)) and the session arms its watchers when the report lands; default `ask`, which a cycle never asks, so it runs in the session ([rule](../muggle-preferences/preference-gates/autoRunInBackground.md), [procedure](../do/background-run.md)) |

`autoUseWorktree`, `autoRebase`, `autoResolveConflicts`, `autoCreatePR`, `autoCleanup`, `postPRVisualWalkthrough` fire from per-stage files.

## Session model

`~/.muggle-ai/muggle-do/sessions/<slug>/`. Schemas: [`../muggle-pr-followup/state-schemas.md`](../muggle-pr-followup/state-schemas.md).

| File | Owner |
| :--- | :---- |
| `state.md` | Stage 1 or bootstrap |
| `iterations/<NNN>.md` | Every stage |
| `requirements.md` | Stage 2 (forward only) |
| `prs.json`, `last_seen.json`, `followup.log` | Stage 7 / watcher / `muggle-do` |
| `result.md` | Stage 5.5 (seeded), terminal tick (finalized) |

## Guardrails

- **The session never asks** ([`../_shared/never-block.md`](../_shared/never-block.md)), except in the owner's chat channel. Every user decision — pre-flight's open items, Stage 7.5's E2E choice, a fix-ci or rebase escalation — is posted with `muggle decision post` into the owner's channel ([decision channels](../_shared/decision-channels.md)), and the blocked work resumes when it is answered. The user approves a design by merging its design PR, which resumes the cycle at Stage 3 (`muggle-do resume slug=<slug>`).
- No code before a finalized design: Stage 3 starts only after Stage 2.5 records `Design: finalized` in `state.md`.
- Same stage failing 3× → escalate.
- Each route's entry file declares the stage files every run of that route opens, and a Stop gate holds the turn until they are read. A turn that ends before its route's last stage — a readiness halt, an escalation, a pause for a background run — records why with `echo "MUGGLE_STAGE_SKIP: <reason>"`.
- 3 repair iterations reach E2E with failures → put the surviving failures to the user as a decision posted to the owner's channel, ship with `[E2E FAILING]`, and hand to the watcher.
- Address-reviews escalation (ambiguous or design-adjustment) does not block the watcher; the user resolves on GitHub, never in the session.
