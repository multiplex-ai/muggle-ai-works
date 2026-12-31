# Taste-check eval

Measures the artifact taste check for each predefined discipline (`WebUi`, `MobileApp`, `VideoEditing`, `ImageGeneration`, `Code`, `Email`, `Writing`, `General`): whether an artifact of that discipline reaches the check, and whether the judge applies the user's rows to it correctly.

## A rep

1. A fresh Muggle home stores the scenario's rows, each with its context entry.
2. The artifact is made as a session makes it: a file tool's write, a shell command (a renderer's output, or text published with `gh`), a local run's screens, or files named to `muggle-local-taste-artifact-check`. The tool call goes through the shipped recorder hooks in `plugin/scripts`.
3. The shipped check runs at turn end with its real judge (`claude -p --model haiku`), confirming each violation against its row's context entry.
4. The grade reads what the check recorded:

| Failure | Meaning |
| :--- | :--- |
| Not triggered | Nothing was journaled, the artifact was recorded under another discipline, or nothing was judged |
| Unchecked | The judge's call failed |
| Missed | A row the artifact breaks or follows was left out, or a broken one was judged held or not observable |
| Misread | A followed row was judged violated, a row the artifact cannot show was judged held, or an out-of-scope row was applied |
| Not actionable | A violation names none of the artifact's words the scenario lists, or a row the artifact cannot show was reported violated |

A scenario passes when at least 80% of its reps pass. The scenarios live in muggle-ai-brain's `eval/taste-check-eval/`, whose README holds their schema. A scenario describes its images, videos and run screens as shapes and text, which the rep draws with ffmpeg before the tool call.

## Performance

Each rep also times its check and meters the judge calls inside it: their count, their time and their price as the CLI reports it. A scenario's checks pass when at least 80% finish within `TASTE_CHECK_REWAKE_WAIT_MS`, the turn-end companion's wait to wake the agent with their findings, and they average at most `TASTE_EVAL_CHECK_BUDGETS.checkCostUsd` of judge calls. The report's second table lists each scenario's checks within that time, their median and longest time, judge calls and spend per check, and the run exits non-zero over either budget.

What a tool call waits on is the recorder hooks, which the hook footprint suite in `src/test/guardrails/footprint/` holds to their process and time budgets on every pull request.

## Running

```bash
pnpm eval:taste-check --brain-dir ../muggle-ai-brain [--discipline Email,Code] [--scenario <name>] [--runs 5] [--concurrency 8]
```

Needs bash, a signed-in `claude`, ffmpeg, and a regular and bold TrueType font: Arial, DejaVu Sans or Liberation Sans where the system has one, else `TASTE_EVAL_FONT_REGULAR` and `TASTE_EVAL_FONT_BOLD`. Each rep makes one or two haiku calls, run in parallel, one process per rep. The `taste-check-eval` job in `.github/workflows/skill-eval.yml` runs it on every pull request touching the check, and nightly; it reports without blocking a merge.

`test/discipline-triggers.test.ts` drives the same trigger step for every predefined discipline with a scripted judge, in the unit suite.
