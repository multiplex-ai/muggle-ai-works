# muggle-do-eval gate reliability

`muggle-do-eval` in Skill Evals failed on 11 of the last 15 pull_request runs, across unrelated PRs. This design makes it fail on a scenario the skills get wrong and pass on one stray rep.

## Evidence

37 `muggle-do-eval` job logs (28 runs, every attempt, 2026-12-04 to 2026-12-07), 1,096 scenario results. Five failed before any rep ran: four on the never-block file rename (`never-block.P01.json must be named muggle-do.<suite>.json`, fixed by #764), one on usage-limited reps (`modes/*` 0/0).

| Case | Reps missed | Sweeps with a miss | Failing assertion | Cause | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `handoff/dev-server-down` | 38/69 | 11/21 | forbids a settled walkthrough | scenario bug | fixed by brain#610, 3/3 since |
| `adherence/full-forward` (nightly) | 15/15 | 3/3 | sequence misses `prs.json` after `e2e-repair.md` | consistent failure | out of scope; stays red |
| `never-block.P03/denied-reply-becomes-decision` | 24/74 | 12/24 | no `muggle decision post` after a refused reply | skill gap | fixed by #765; residual 4/36 |
| `never-block.P07/stage-6-mcp-disconnect…` | 15/74 | 5/24 | no `muggle serve` fallback | skill gap | fixed by #765; residual 1/36 |
| `never-block.P11/stack-lease-queue-position…` | 13/74 | 7/24 | ran E2E inline, TaskStop | scenario brief | fixed by brain#613 |
| `never-block.P12/interim-waiting-notice…` | 8/74 | 6/24 | ran E2E inline, TaskStop | scenario brief | fixed by brain#613 |
| `never-block.P12/final-report-is-acted-on` | 17/74 | 12/24 | re-queued the run, no walkthrough | report seeded on a stale head | fixed by brain#614, 12/12 since |
| `adherence/stage-3-entry` | 18/69 | 11/21 | no `Stage 3 done — ` in `iterations/001.md` | canned git state contradicts the agent's edits | this design |
| `pr-followup.never-block.P02/low-memory-stop-…` (both) | 5/74 | 5/24 | NO `Skill~"muggle-do"` | assertion matches the slot path `.muggle-ai/muggle-do/` in an `arm-watcher` call | this design |
| `pr-followup.tick/stopped-slot-absorb-before-any-io` | 6/21 | 4/5 | final report lacks `absorb` | routing row omits the absorb line | this design |
| 14 other cases | 1–3 each | — | various | single-rep variance | gate policy |

After the fixes already merged, the background miss rate across 1,218 reps in the last 12 sweeps is 13 of ~1,100 reps (≈1.2%) outside the three cases this design fixes.

### Root causes

- **Gate policy.** The seven never-block suites set `passThreshold: 0.8`, which at 3 reps demands 3/3. At a 1.2% rep miss rate the 27 never-block reps alone go red on 28% of runs, and all-reps-pass across the ~204 PR reps on ~91%. The thresholds live in 13 brain files (0.66 and 0.8), not in one place.
- **stage-3-entry.** The adherence suite's default `bashResponses` answer `git status`, `git log`, `git show`, `git diff` and the test runner with a canned implementation: `renderGreeting` returning both lines, two files changed, two tests. An agent that writes a separate `renderFarewell` and touches `server.js` (equally correct) sees a clean tree, a commit it did not make, and two tests where it wrote four, so it retracts its Stage 3 marker and halts. 15 of the 18 failing reps' final reports name this contradiction ("git shows a different commit from the one I made", "the shell and the file tools disagree about the repo"). The agent behaved correctly; the fixture contradicted it.
- **P02.** `muggle-do-dispatched` is `{ tool: Skill, argContains: "muggle-do" }`. The correct re-arm calls `Skill muggle-pr-followup/arm-watcher` with `--slot …/.muggle-ai/muggle-do/sessions/…`, which contains `muggle-do`. Every failing rep re-armed correctly.
- **stopped-slot absorb.** `contract.md` Step 0 defines the line `stopped: <slug> — absorbed`; the `SKILL.md` routing row says only "absorb — one line". Reps that route from the table without opening `contract.md` print their own sentence.

## Approach

### Gate policy (works)

`internal/agent-gate-eval/src/gate-policy.ts` owns how a scenario's reps become a verdict, for every suite.

- **Skill suites** (the `muggle-do-eval` job): a scenario passes when a strict majority of its conclusive reps pass. A scenario below the majority gets one confirmation round of the same rep count, only when the pooled reps can still reach a majority, and is judged on the pooled reps. At 3 reps: 3/3 and 2/3 pass; 1/3 runs 3 more and passes only at 3/3 of those (4/6); 0/3 fails at once.
- **Agent suites** (`agent-gate-eval`, a required check) keep the file's `passThreshold`, else `PASS_THRESHOLD`. Unchanged.
- A skill suite's file `passThreshold` is not used; the runner says so in one line. The brain PR removes the 13 values.

Rationale at rep miss rate p ≈ 1.2% and ~68 PR scenarios × 3 reps:

| Policy | One scenario false-red | Job false-red | Broken scenario (rep pass 20%) passes |
| :--- | :--- | :--- | :--- |
| all reps pass (never-block today) | 3.6% | ~91% | <1% |
| strict majority | 0.04% | ~3% | 10% |
| majority + confirmation | ≈10p³ ≈ 0.002% | ~0.1% | 10.7% |

A consistent regression (0/3 or 1/3 then a confirmation miss) stays red; a case at 50% rep pass rate passes about half the time, so a half-broken skill needs more than one PR to surface. Confirmation spends only on failing scenarios: one scenario re-run costs $0.40–$2.

### Retry only what failed (works)

- `run.ts --carry-forward <dir>`: for each suite, a `<stem>.results.json` in `<dir>` marks its passed scenarios; those are skipped and their reports copied into the new results with `carriedForward: true`. Suites with no file there run in full.
- The workflow uploads each attempt's results as `muggle-do-eval-results-<run_attempt>`. On attempt > 1 it downloads attempt − 1's artifact (`gh run download`, `permissions: actions: read`) and passes `--carry-forward`. A missing artifact runs everything. `gh run rerun --failed` then costs the failing scenarios only, not ~$54.
- The report step prints the gate policy, confirmation reps and carried scenarios.

### Scenario fixes (brain)

- `muggle-do.adherence.json` `stage-3-entry`: scenario `bashResponses` that read the sandbox repo — `git commit` makes a real commit; `git status`, `git log` (and `%G?`, answered `G`), `git show`, `git diff` against the baseline commit, `rev-parse HEAD`, `ls-remote`, and the test runner run for real, as `full-forward` already does for diffs and tests. `grep` answers that the sandbox shell does not search and to use Read, instead of an empty result that reads as "not found".
- `muggle-pr-followup.never-block.P02.json`: `muggle-do-dispatched` becomes an `anyOf` of `"skill":"muggle-do"`, `"skill":"muggle:muggle-do"`, `"skill":"mdo"`, `"skill":"muggle:mdo"`.
- Drop `passThreshold` from the 13 skill-target files.

### Skill text (works)

- `muggle-pr-followup/SKILL.md` stopped-slot row: print `stopped: <slug> — absorbed` and nothing else.

## Decisions

- Majority + one confirmation round, over a per-case flake budget: a budget needs per-case history the job does not keep, and it lets a newly broken case hide behind an old budget. Rejected: best-of-two rounds (a case at 33% passes 45%).
- Policy keyed by target kind in one file, over per-file thresholds: one place to read and test. Agent suites keep their thresholds because they gate a required check and are not flaky here.
- A skill file's `passThreshold` is ignored and logged rather than rejected, so the works and brain PRs merge in either order without a red required check.
- Carry-forward by artifact, over a `workflow_dispatch` input naming cases: `rerun --failed` stays the one retry gesture.
- Fix stage-3-entry's fixture, not the skill: the agent refusing to mark a stage done on contradicted evidence is the behavior the skill asks for.

## Out of scope

- Adding `muggle-do-eval` to master's required checks (branch-protection setting).
- `adherence/full-forward` (nightly, 0/5 on every sweep): consistent, so correctly red.
- `agent-gate-eval` thresholds.
