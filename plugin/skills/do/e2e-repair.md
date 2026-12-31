# E2E Repair Loop (Stage 7.5)

Runs between Stage 7's posted walkthrough and Stage 8's watcher dispatch, and again whenever the watcher finds the PR's `muggle-walkthrough` check red on failed cases ([`fix-ci.md`](fix-ci.md) Step 2.5). A failing acceptance run means the change is not ready for a reviewer, so this stage root-causes every failure and either repairs it in-pipeline or puts one decision in front of the user. The PR's watch is armed at Stage 5.5 but holds every cycle until this stage clears and Stage 8 lifts the hold.

## Turn preamble

```
**Stage 7.5 — E2E repair** — root-causing the failing acceptance runs before handing off to the watcher.
```

## Inputs

- The Stage 6 acceptance report from [`e2e-acceptance.md`](e2e-acceptance.md) — its Failed and Inconclusive blocks and the run-level verdict.
- `state.md` — validation strategy, per-repo worktree path, project id.
- The PR opened by [`open-prs/forward.md`](open-prs/forward.md) — repo and number, for the escalation event and the refresh path.
- `repairIteration` — how many times this stage has already run in this session, read from `iterations/<NNN>.md`.

Entered from fix-ci, the failing cases come from the red check instead of a Stage 6 report: the check run's summary (each failed or inconclusive case, its failing step, its run link) and the walkthrough comment's hidden `muggle-e2e-result` record (the same cases with their test case ids). The run-level verdict is `FAIL` when any case failed, else `INCONCLUSIVE`. A walkthrough settled by a `NO_APP_LOGIC_CHANGE` skip keeps the last full run beneath it, record included; those failures are this head's and enter the loop like any other.

## Wave cycles

`state.md` records `Wave: on` → the loop runs once for the wave per [`wave-e2e.md`](wave-e2e.md): repairs land in each failure's `implicatedRepo` (`unknown` is `ask`), re-runs use the wave stack, and every wave PR's walkthrough and title are refreshed after each pass.

## Step 0: Clearance check

Read the Stage 6 run-level verdict, defined in [`../_shared/failure-mode-handling.md`](../_shared/failure-mode-handling.md) section F.

- `PASS` or `SKIPPED` → nothing to repair. Append `e2e-repair: clear (<verdict>)` to the iteration log and hand to Stage 8.
- A verdict the user waived earlier in this session → clear on the recorded waiver; never re-ask.
- An entry whose run failed because the app did not answer — connection refused, page never loaded — is the readiness halt of [`e2e-acceptance.md`](e2e-acceptance.md) Step 0.5 arriving late. Nothing ran, so there is nothing to repair and nothing to waive, attended or not: re-check readiness there, and if the app is still down, stop as Step 4's `stop` and report the halt. A run the runner lost while the app answers — an Electron, MCP or Studio crash, even before the first step — is not this: it is an `infra` failure and takes the loop below.
- `FAIL`, `PARTIAL`, `INCONCLUSIVE`, or `BLOCKED` → the loop runs over every entry in the Failed and Inconclusive blocks, and every non-`PASS` entry in the Deliverables block.

## Step 1: Root-cause each failure

Per failing test case, assemble evidence and a diagnosis with [`../_shared/debug-failed-run.md`](../_shared/debug-failed-run.md) Steps 1–2 — attempted steps, halt reason, the failing step's screenshot, then the bucket. For a local run that is one `muggle-local-run-steps-get` call. That doc's Step 3 is the interactive debug card; this stage is autonomous and does not run it.

Check the steps against the verdict before repairing anything. A run whose frames, or the app itself fetched directly, show what its verdict calls missing is a false negative — repairing working code against one wastes the cycle. A false negative is never `infra`: the runner ran and answered, so there is no outage to wait out. Its bucket is `agent-course` for a generation run and `unclassified` for a replay, both `ask`, and the decision's `feedback` option is how the run gets steered.

Stage 6 already wrote this evidence into its Failed block. Re-derive a bucket only for entries that arrived without one.

The bucket is the root cause. Anything that does not land in a bucket is `unclassified` — never force-fit one to reach an auto-repair disposition.

## Step 2: Disposition

Map each bucket to exactly one disposition. Buckets are defined in [`../_shared/failure-mode-handling.md`](../_shared/failure-mode-handling.md) sections B and C.

| Bucket | Disposition | Why |
| :----- | :---------- | :-- |
| `product-defect` (replay) | `repair` | The change broke a flow that used to work. That is this pipeline's own bug to fix. |
| `product-uxux` (regen) | `repair` | The product blocks the agent because the feature does not work. |
| `stale-script` (replay) | `regenerate` | Selectors moved; the product is fine. Regenerating is self-healing, not a code change. |
| `transient` (regen) | `retry` | Once, then re-bucket the second result. A twice-transient failure is `infra`. |
| `test-precondition` (either) | `repair-test` | The product is right for the data it has; the test asserts on state it never created. Repair the test case, never the product. |
| `infra` (either) | `wait` | The runner or a provider failed — a Muggle Test bug, an outage, a usage limit. Nothing in this repo fixes it, and the owner has nothing to decide, so it is waited out and retried ([Unrepaired cases](#unrepaired-cases)). |
| `agent-course` (regen) | `ask` | The agent needs steering, which is the user's `muggle-feedback` call to make. |
| `unclassified` | `ask` | No bucket, no automatic action. |

**An outage overrides the bucket.** A run failed by an outage outside the repo — an API usage-limit or quota error, a provider down or overloaded on every run, the Muggle cloud unreachable — takes `wait` like `infra`, whatever its bucket. Retrying into the outage spends the iteration budget on nothing. An app that does not answer is Step 0's readiness halt, not this.

A `repair` disposition requires a named defect: the failing step, expected-versus-actual, and the code path it implicates. A `repair-test` disposition requires one too: the asserted state, the evidence the account lacks it (the frame, the record list), and the test-case change that would create it. Without one either is `ask`, whatever the bucket said.

**A failure the diff cannot explain may predate it.** When a `product-defect` or `product-uxux` failure names no code path the diff touched, replay the same test case against a checkout of the base before repairing anything: a worktree at the base tip's full SHA, with its own stack claim and services, under the same runSettings record. A change to the Studio itself needs a Studio build whose release manifest names a commit on the base: the run records that commit, and a build that names none cannot be credited. If that run fails the same way, its disposition is `baseline` — the defect is on the base, not this change's to fix — and the entry carries that run's id as `baselineRunId` into the walkthrough report ([`../muggle-pr-visual-walkthrough/e2e-report-assembly.md`](../muggle-pr-visual-walkthrough/e2e-report-assembly.md)). If it passes, the change caused the failure and the original disposition stands. A `baseline` entry is never re-run or waived; when every remaining failure is `baseline`, the loop clears.

A Deliverables entry carries no bucket. A `FAIL` entry is already a named defect — the failed probe or review with its expected and observed values — so its disposition is `repair`. An `INCONCLUSIVE` entry is `ask`, naming its reason: a missing tool or unreachable source is the machine's to fix, not the diff's. A Step 5 re-run re-checks only the deliverable entries the repair touched.

An Inconclusive entry Stage 6 recorded as `prerequisites unmet` never executed. It carries no bucket and none may be derived from it — there is no run to read. Its disposition is `ask`, and the question names the missing prerequisite: what failed is the project's test-plan chain, not the diff.

An Inconclusive entry Stage 6 recorded as `owner request <id>` never executed either: the case waits on a step only the owner can do ([owner requests](../_shared/decisions/owner-requests.md)). It carries no run bucket and no disposition, and is never sent to code repair or to the `e2e-decision` — the open request is the decision. Its `repairHold` has kind `owner-decision`, `bucket: owner-request` and `rootCause` set to the request's `<what>` ([Unrepaired cases](#unrepaired-cases)), and the loop clears as `decision-pending`. [`fix-ci.md`](fix-ci.md#step-25--red-e2e-walkthrough-check) does not repair the case while the request is open; a whole-suite re-run that reaches the same need reuses the case's current id, which is the `-2` id once re-requested. The answer resumes it through [`e2e-acceptance.md`](e2e-acceptance.md#resuming-on-an-owner-request-answer).

An Inconclusive entry Stage 6 recorded as `primary failed` never executed either: it is a record held back by its test case's failed primary. It takes no disposition of its own; the primary's entry is the one repaired, and re-running the test case runs it again.

## Step 3: Act

Process dispositions in order — `retry`, then `regenerate`, then `repair-test`, then `repair` — so cheap self-healing runs before any code change. After each job — a root cause found, a repair pushed, a re-run started or finished, a case left waiting — post the cycle's status per [`../muggle-pr-visual-walkthrough/SKILL.md`](../muggle-pr-visual-walkthrough/SKILL.md#cycle-progress), in the background.

- **`retry`** — re-execute the case unchanged through the Stage 6 loop. Re-bucket the result and fold it back into Step 2.
- **`regenerate`** — regenerate the script for that test case, then re-replay. One regeneration per test case per iteration, matching Stage 6's own cap.
- **`repair-test`** — update the test case with `muggle-remote-test-case-update` so it produces the state it asserts on: a setup step that creates the record, a seeded precondition, or a prerequisite test case it chains after. Keep the assertion as written — an edit that stops checking the behavior is not a repair. Then regenerate its script and re-run. No product code changes, so nothing is pushed.
- **`repair`** — re-enter [`build.md`](build.md) with the named defects as this iteration's requirements amendment, then run [`unit-tests.md`](unit-tests.md) and refresh the PR through [`open-prs/update.md`](open-prs/update.md). Impact analysis does not re-run; the change is scoped to a known defect.
- **`wait`** — nothing this pass; the case goes to [Unrepaired cases](#unrepaired-cases).
- **`ask`** — collect every `ask` failure into **one** decision (Step 4). Never one per failure.

## Step 4: The user decision

One decision, posted with `muggle decision post` into the owner's channel ([decision channels](../_shared/decision-channels.md)), listing each unrepairable failure with its bucket, failing step, and dashboard link. Its options are these four, in this order; each is posted as its value followed by what picking it does, as the command below spells out:

1. **`repair`** — fix it anyway. The user's direction comes as `muggle other: repair <direction>`; a bare pick repairs toward the diagnosis Step 1 recorded. The loop treats it as a `repair` disposition and re-enters Step 3.
2. **`feedback`** — invoke `muggle-feedback` for the run, then re-execute in regen mode. The right answer for `agent-course`.
3. **`waive`** — record `E2E waived: <test case ids> — <the user's words, or "waived on the PR by <login>">` in `state.md`, retitle the PR `[E2E FAILING]`, and clear to Stage 8. Only the user's own pick waives. The walkthrough check stays red on the posted run; merging past it is the user's call.
4. **`stop`** — leave the PR open and unwatched; the user takes it from there.

A case `state.md` already records as waived never reaches the decision again.

**Unattended runs.** Every run of this stage is one: the question goes to the owner's channel. Run Steps 1–3 in full first, then leave a surviving `ask` as an **open decision**, never a waiver, and every unrepaired case on the PR per [Unrepaired cases](#unrepaired-cases):

1. Post the decision, acting on the line `post` prints per [decision channels](../_shared/decision-channels.md). No default: a waiver takes the user's own pick, and nothing else is safe to take for them.
   ```bash
   muggle decision post --slot <abs slot> --repo <owner/repo> --pr <n> --id e2e-<short head sha>      --question "E2E on <short sha>: <case> (<bucket>, step <n>: <what failed>, <run link>); … — how should the cycle proceed?"      --option "repair — muggle-do changes the code to fix the failure, pushes it and reruns the failed tests (steer it with /muggle other: repair <direction>)" --option "feedback — Muggle flags the test script's wrong step, regenerates the script and reruns it; no code changes" --option "waive — accept the failure: the cycle ends, the PR stays titled [E2E FAILING] and its walkthrough check stays red; merging is your call" --option "stop — the cycle ends with nothing fixed or waived; the PR stays open and nothing watches it" --blocks e2e-decision
   ```
2. Write the decision into `state.md`, replacing any earlier one:
   ```
   ## E2E decision
   - Head: <head sha>
   - Decision: e2e-<short head sha> — <what `post` printed: the comment url, the spec document path, or `chat`>
   - <test case name> (<test case id>) — <bucket> — step <n>: <what failed> — <run link>
   - Options: repair | feedback | waive | stop
   ```
3. Retitle the PR `[E2E FAILING]` and emit the escalation event.
4. Clear to Stage 8 as `decision-pending` — or `waiting` when every unrepaired case is a `wait`, which posts and writes no decision. The armed watcher sees the walkthrough check red, fix-ci finds this decision or wait for the head and escalates without repeating the repair, and the watcher resumes the cycle when the decision is answered.
5. Follow the channel ([decision channels](../_shared/decision-channels.md)): a posted line ends the turn, and the final message names what `post` printed; a chat decision is asked now, and the cycle goes on with the answer.

A readiness halt (Step 0) is not an `ask` and never becomes a decision. Silently arming the watcher on a red run, or waiving one nobody looked at, is the failure this stage exists to prevent.

Entered from fix-ci, fix-ci's escalation ([`fix-ci.md`](fix-ci.md) Step 6) stands in for the Stage 8 clearance.

### Resuming on the answer

The watcher reads the answer from the PR and dispatches `muggle-do decision e2e-<sha> choice=<n|other: text> blocks=e2e-decision on <pr-url> slug=<slug>` ([`input-routing.md`](input-routing.md)). Run the chosen option over the listed cases, remove the `## E2E decision` block, and respawn the watcher per [`respawn-watcher.md`](respawn-watcher.md) on every exit but `stop`. An answer whose decision id matches no `## E2E decision` block is stale — the head moved, or the answer already ran: do nothing but respawn.

An answer the user volunteers in the session, unasked, is the fallback channel: act on it the same way. Never prompt for one.

## Step 5: Close the loop

After a `repair`, `repair-test`, `regenerate`, or `retry` pass, re-run [`e2e-acceptance.md`](e2e-acceptance.md) over the affected test cases only, increment `repairIteration`, and return to Step 0. A change whose `state.md` records `E2E lane: background` re-runs through that lane ([`background-e2e.md`](background-e2e.md)), queued behind any local run in flight, with this PR's URL in the brief.

The loop is bounded at **3** repair iterations, the same bound the cycle guardrail already applies to E2E failures. On the third exhausted iteration, the surviving failures go to Step 4 as `ask`, each with its last bucket.

## Unrepaired cases

A failing case is repaired by default. Leaving one unrepaired takes a strong reason, and there are three, each a `repairHold.kind` in the walkthrough report:

| Kind | Reason | Unblocked by |
| :--- | :----- | :----------- |
| `temporary-blocker` | Runner or provider infrastructure outside the repo — a provider down, an API usage limit or quota, the Muggle cloud or runner failing — failed the runs or the repair (disposition `wait`). | The blocker clearing. The repair resumes on its own. |
| `owner-decision` | A call or step only the owner can make: design or product direction, an `agent-course` steer, an unclassified failure (disposition `ask`), or an owner request the case waits on. | The owner's answer to the decision or request. |
| `budget-spent` | The repair budget ran out with the case still failing — Step 5's 3 iterations, or fix-ci's per-head cycles. | The owner's direction, or a new push. |

Anything else is not a reason: repair the case.

**The PR says why.** A cycle that leaves any case unrepaired settles the walkthrough comment before it ends, through [`../muggle-pr-visual-walkthrough/SKILL.md`](../muggle-pr-visual-walkthrough/SKILL.md) Mode A, each unrepaired entry carrying `repairHold` ([`../muggle-pr-visual-walkthrough/e2e-report-assembly.md`](../muggle-pr-visual-walkthrough/e2e-report-assembly.md)): its `bucket` and `rootCause`, the `kind`, the `reason` it is not being fixed now, and `unblockedBy` — e.g. `Anthropic usage limit until 2026-11-16 09:00 UTC; repair resumes automatically`. The report is the cycle's latest run, else the walkthrough's runs reassembled from its hidden record. A `state.md` entry or a session message is not enough: the PR's reader sees failures and no reason. Never leave the report silent.

**A temporary blocker is a wait, not a stop.** It never becomes a decision request; the owner has nothing to decide. Record it in `last_seen.ci_wait` ([`../muggle-pr-followup/state-schemas.md`](../muggle-pr-followup/state-schemas.md#last_seenjson)): `head_sha`, the blocker as `reason`, and `retry_at` — the reset time the provider's error names, else one hour from now. When `retry_at` passes, the watcher re-dispatches the repair with no prompt from anyone. An `owner-decision` or `budget-spent` case stays escalated under the watcher's one-reminder rule.

## Telemetry

Steps 1–3 emit the `*-classified` / `*-resolved` pair per [`../_shared/failure-mode-handling.md`](../_shared/failure-mode-handling.md) section D, with `userAction` set to the disposition this stage took (`repair`, `repair-test`, `regenerate`, `retry`) rather than a human pick. A failure that reaches Step 4 records the user's actual choice.

Every waive the user picked, and every open decision left for them, also emits `muggle-do:escalation` with `kind: "e2e-unrepairable"` per [`../_shared/telemetry-events/muggle-do-escalation.md`](../_shared/telemetry-events/muggle-do-escalation.md).

## Output

**Verdict in:** `<Stage 6 verdict>`
**Repair iterations:** `<n>` of 3
**Repaired:** test case → root cause → commit subject
**Test repaired:** test case → missing precondition → test-case change
**Regenerated:** test case → new script id
**Waived:** test case → bucket → the user's words
**Decision pending:** test case → bucket → failing step
**Waiting:** test case → blocker → retry time
**Verdict out:** `<verdict after the final re-run>`
**Clearance:** `green` | `waived — <reason>` | `decision-pending` | `waiting`

## Invariants

- Stage 8 is unreachable while clearance is unresolved — the only exits are green, waived by the user, decision-pending, or waiting.
- No case is left unrepaired without one of the three reasons in [Unrepaired cases](#unrepaired-cases), stated on the PR's walkthrough.
- No waiver without the user's own pick or words; a spent iteration budget leaves a decision, never a waiver.
- No bucket auto-repairs without a named defect; `repair-test` changes the test case, never product code.
- One decision comment per stage run, never one per failure, posted into the owner's channel.
- Steps 1–3 always run in full before Step 4.
- Re-runs are scoped to the affected test cases, except when entered from fix-ci: the walkthrough is replaced wholesale, so that re-run covers the whole suite.
