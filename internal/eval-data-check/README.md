# Eval data check

Holds the eval data in `muggle-ai-brain` to the harnesses here that read it, without a model call. It runs on pull requests to both repositories, so neither side can merge a change the other cannot read.

```bash
MUGGLE_BRAIN_DIR=../muggle-ai-brain pnpm run validate:eval-data
```

## Coverage

| Family | Checked |
| :----- | :------ |
| All | the files load; the data is present (a missing directory fails) |
| All but routing | every field is one the harness reads; an unread field would be ignored, and its check would pass whatever the run did |
| `agent-gate-eval` | the target ships; preferences exist; output regexes compile; a scenario Codex also runs accepts a shell read wherever it requires a `Read` |
| `skill-gate-eval` | the skill ships; fixtures load; preferences exist; scenario names are unique |
| `skill-routing-eval` | each query has text, appears once, and expects a skill that ships or `none` |
| `never-block-eval` | every case passes, run against the real watch scripts |

The command then runs the unit tests that read the shipped suites: transcripts, scripted commands and agent coverage.

It does not run a scenario against a model, so it cannot tell whether an agent passes one.

## New harness fields

`src/known-fields.ts` lists each field against the harness's own type. Adding a field to `AgentScenario` or any type beside it fails this check's typecheck until the field is listed there.

A scenario that uses a new field merges after the harness that reads it: the works pull request first, then a rerun of the check on the brain one.
