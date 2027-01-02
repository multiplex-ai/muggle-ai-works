# do-runner E2E lane: fresh-context acceptance, zero-token waits, downscaled evidence

## Problem

`muggle:do-runner` runs Stages 6 and 7.5 inline ([`plugin/agents/do-runner.md`](../../plugin/agents/do-runner.md): "You cannot dispatch an agent"). Every E2E turn — prepare, stack lease, execute, result fetch, repair loop — re-reads the runner's whole context on Opus. Measured across 236 do-runner runs:

| Cost | Measurement |
| :--- | :--- |
| Context at Stages 6–7.5 | 200K–490K tokens per turn, Opus |
| Wait and poll turns | ~2.3K poll calls; ~8% of all context re-reads |
| Screenshot reads | 9% of read bytes; single reads up to 600 KB |

Three causes: the E2E stages inherit the build's context; a wait is spent as turns (sleep, then check, then sleep) instead of one call that returns when the condition holds; a failing step is diagnosed by reading the full-size frame.

## Approach

1. Stages 6 and 7.5 run in the existing `muggle:acceptance-tester` agent (sonnet), dispatched by the stage chain with a fresh context. The lane reads its inputs from `handoff.md` and writes one `## E2E` section back.
2. Every wait in the lane is one background command that exits when its condition holds: zero tokens while waiting, one wake on exit. Sleep and poll turns are banned and blocked by a guardrail.
3. Failure evidence is the step-summary text first; a frame is read only downscaled.

## Shared decisions contract

Four parallel streams cut do-runner's token burn. Each owns its part; none redesigns another's.

| Stream | Slug | Owns |
| :--- | :--- | :--- |
| 1 | `do-runner-stage-chain` | `do-runner.md`, `background-run.md`, the stage-agent chain, agents `do-design-runner` / `do-build-runner`, and `~/.muggle-ai/muggle-do/sessions/<slug>/handoff.md` |
| 2 (this) | `do-runner-e2e-lane` | `plugin/skills/do/e2e-acceptance.md`, `e2e-repair.md`, `background-e2e.md`, `wave-e2e.md`, the acceptance-tester lane contract, the wait-loop pattern |
| 3 | `do-runner-compact-state` | Lazy doc loading; the `muggle` CLI compact-state command |
| 4 | `do-runner-sonnet-mechanical` | Agent `do-pr-runner` (sonnet): Stages 5.5 and 7, the audit trail |

Chain order: `do-design-runner` → `do-build-runner` → `do-pr-runner` (5.5) → **acceptance-tester lane (6, 7.5)** → `do-pr-runner` (7) → main session Stage 8.

This stream does not edit `do-runner.md` or `handoff.md`'s other sections. It reads the fields below from `handoff.md`, wherever Stream 1 places them, and writes only `## E2E`.

## Lane contract

### Inputs read from `handoff.md`

The brief fields [`background-e2e.md`](../../plugin/skills/do/background-e2e.md#brief) already lists, no others: slug and absolute slot dir; repo, worktree, branch, base, head SHA (one entry per member for a wave); PR URL(s) from Stage 5.5; `Validation`, `localUrl`, `Muggle Test projects:` lines, credential status; `e2eScope` verbatim; acceptance criteria; `wallTimeBudgetSec`; `repairIteration`. A field missing from `handoff.md` ends the lane at once with `E2E status: blocked — handoff missing <field>`; the lane never reconstructs a value from the conversation or the repo.

### Output: the `## E2E` section

```markdown
## E2E
- E2E status: cleared | code-repair-owed | decision-owed | waiting | halted | blocked — <reason>
- Verdict: PASS | FAIL | INCONCLUSIVE | SKIPPED <code> | not reached
- Runs: <testCaseId> → <runId> (<status>) — one line per case, last run only
- Tested: <owner/repo>@<sha> — one line per member
- Repair iterations: <n>/3
- Repairs: <case> — <disposition> — <result> — one line per pass
- Code repairs owed: <case> — <root cause> — <implicated UI flow> — <implicatedRepo>
- Decision owed: <e2e-decision payload: id, question, options, default, blocks>
- Skip code: <code> — <detail> | none
- Evidence: <runId or step-summary path per failing case>
```

`E2E status` is the one field the chain routes on:

| Status | Meaning | Chain's next agent |
| :--- | :--- | :--- |
| `cleared` | Stage 7.5 Step 0 clear, or every surviving case is `baseline` | `do-pr-runner` (7) |
| `code-repair-owed` | A `repair` disposition needs a code change | `do-build-runner` applies `Code repairs owed`, pushes, then the lane again over the affected cases |
| `decision-owed` | Step 4's decision is due (budget spent or `ask`) | `do-pr-runner` (7) posts the walkthrough and the `Decision owed` payload |
| `waiting` | Every unrepaired case is `wait` (outage) | `do-pr-runner` (7); the watcher's `ci_wait` retries |
| `halted` | Stage 6 Step 0.5 readiness halt | Stop; report the halt |

Routing these statuses is Stream 1's chain; this table is the interface it reads.

### What the lane runs

- Stage 6: [`e2e-acceptance.md`](../../plugin/skills/do/e2e-acceptance.md) Step 0.5 through Step 7, every ready case at once under its stack lease, exactly as `background-e2e.md` § The agent's run.
- Stage 7.5 Steps 0–3 for the self-healing dispositions: root-cause, disposition, and the `retry`, `regenerate` and `repair-test` passes with their re-runs, each incrementing `repairIteration` against the bound of 3. These change Muggle test scripts and cases, never the repo.
- Stage 7.5 cycle progress rows on its own branch's walkthrough slot, as the PR-progress exception already allows.

### What the lane never does

Unchanged from `acceptance-tester.md` Behavior Rules 8–11: no code edit, commit, push, PR comment, decision post, walkthrough settle, watcher arm, skip-marker echo or agent dispatch. A `repair` disposition and the Step 4 decision are returned, not executed. It never stops a stack it did not start.

## Wait-loop pattern

New shared doc `plugin/skills/_shared/wait-loop.md`, cited from every lane file that waits:

- A wait is one command that exits when its condition holds, run as a background command; its exit is the one wake. Between start and exit the agent ends its turn or does unblocked work.
- A host with no background wake runs the same command in the foreground call: one blocking call, still no turns.
- Never `sleep`, `Start-Sleep`, `timeout /t`, or a repeated status call across turns.

New script `plugin/scripts/wait-until.mjs`, one probe per invocation:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/wait-until.mjs" --http <url> [--status 200] --timeout-sec 600
node "${CLAUDE_PLUGIN_ROOT}/scripts/wait-until.mjs" --cmd "<probe>" [--exit-code 0] --timeout-sec 600
```

It prints one JSON line on exit (`{"met":true,"elapsedSec":…}`), exit 0 when met and 75 on timeout, matching `muggle stack claim`'s `waitCommand`. Exit 75 re-runs it once; a second 75 is the readiness halt.

Waits in the lane, each mapped:

| Wait | Command |
| :--- | :--- |
| Stack lease | `muggle stack claim`'s `waitCommand` (already conforms) |
| Service up after start | `wait-until.mjs --http <service url>` |
| Free memory | `wait-for-free-memory.mjs` (already conforms) |
| A run past its execute timeout | `muggle-local-run-wait` — one call that returns on completion |
| Lane completion, seen by the chain | The agent's completion notification |

Enforcement: a guardrail PreToolUse rule denies a foreground `sleep`, `Start-Sleep` or `timeout /t` of 10 s or more while a muggle-do slot is active, answering with the `wait-loop.md` pointer.

## Evidence without full-size frames

- Stage 7.5 Step 1 reads `muggle-local-run-steps-get` text (attempted steps, halt reason, verdict) first; most buckets are decided there.
- When a frame must be seen, `muggle run-view <runId> --frame <stepIndex> --max-edge 768` writes a downscaled JPEG and prints its path; the agent reads that file. The full PNG and `screenshotUrl` are for the walkthrough, never a Read.
- The rule lands in `e2e-repair.md` Step 1 and `acceptance-tester.md`.

## What changes where

| File | Change |
| :--- | :--- |
| `plugin/skills/do/background-e2e.md` | A do-runner lane section: always background under do-runner, inputs from `handoff.md`, output `## E2E`, the status table |
| `plugin/skills/do/e2e-acceptance.md` | Step 0.45 names the do-runner lane; Step 0.5 waits via `wait-loop.md` |
| `plugin/skills/do/e2e-repair.md` | In-lane Steps 0–3 for self-healing dispositions; `repair` and Step 4 returned as `## E2E` status; Step 1 evidence rule |
| `plugin/skills/do/wave-e2e.md` | The wave's `## E2E` carries one `Tested:` line per member and `implicatedRepo` per owed repair |
| `plugin/agents/acceptance-tester.md` | Input contract for a do-runner lane run; output = `## E2E` written to `handoff.md` plus the same text as final message; evidence and wait rules |
| `plugin/skills/_shared/wait-loop.md` | New: the pattern |
| `plugin/scripts/wait-until.mjs` + test | New: the probe-and-exit script |
| Guardrail source + test | New sleep-denial rule |
| `src/cli/run-view.ts` + test | `--frame` and `--max-edge` via `jimp` |

## Decisions

| Decision | Rejected alternative | Why |
| :--- | :--- | :--- |
| Reuse `acceptance-tester` (sonnet) | A new `do-e2e-runner` agent | The background lane already runs this exact procedure there; one contract, one rule set |
| Lane returns `repair` dispositions; `do-build-runner` applies them | Let the tester edit code and push | Keeps Rule 10 (no repo writes in the tester) and keeps code changes on the opus build agent |
| Self-healing passes (`retry`, `regenerate`, `repair-test`) run in-lane | Return after every Stage 6 run | They touch only Muggle scripts; a round-trip through the chain per pass re-spends the setup the lane exists to avoid |
| One `E2E status` routing field | Chain infers the next step from verdict and repairs | One field, one table; no second derivation in Stream 1 |
| `wait-until.mjs` with exit 0 / 75 | A `muggle wait` CLI subcommand | Runs with no CLI build; matches the existing `waitCommand` and `wait-for-free-memory.mjs` conventions |
| Background command, not `Monitor` | `Monitor` until-loop | `Monitor` stops reading at 30 minutes and prints lines that each cost a turn |
| Guardrail denies long foreground sleeps | Prose rule only | The measured poll turns happened under the prose rules |
| `jimp` for downscaling | `sharp` | `sharp` ships native binaries that fail on some installs; `jimp` is pure JS |
| Step-summary text before any frame | Always read the failing frame | Most buckets are decided from halt reason and steps; frames were 9% of read bytes |

## Out of scope

- The stage chain, `do-runner.md`, `background-run.md`, `handoff.md`'s other sections (Stream 1).
- Lazy doc loading and the compact-state command (Stream 3).
- `do-pr-runner`, Stages 5.5 and 7, the audit trail (Stream 4).
- The main session's in-session lane choice (`E2E lane: inline` for a lone change) outside do-runner.
- Walkthrough rendering and `muggle build-pr-section`.

## Verification

- Unit: `wait-until.mjs` (met, timeout 75, probe error), the guardrail rule (deny ≥ 10 s in a slot, allow otherwise), `run-view --max-edge` output dimensions.
- Skill eval: a do-runner cycle on a fixture shows the lane dispatched with a fresh context, zero sleep calls, and no Read of a file over 200 KB under the session's artifacts dir.
- Measurement after merge: re-run the 236-run analysis on the next 50 do-runner runs; targets are Stage 6–7.5 turns on sonnet, poll calls near zero, screenshot bytes under 2% of reads.
