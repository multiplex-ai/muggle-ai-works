# do-runner stage chain

A background `muggle-do` cycle costs about $24 (API-equivalent) because one Opus agent, `do-runner`, carries every stage from pre-flight to Stage 7.5 in one context, and every turn re-reads all of it. The fix: the main session chains short-lived stage agents, each starting cold from a handoff file and exiting when its stages are done, so no agent's context grows past its own stages.

## Measurements

236 `do-runner` transcripts:

- Cache reads are about 75% of a run's cost, about $24 per run API-equivalent.
- Median run: 112 turns, peak context 285K tokens.
- Long runs: 500–690 turns, pinned near 489K context, 58 auto-compactions between them.
- 75% of input tokens come from turns above 200K context.

Cost is turns × context. Turn count is set by the work; context is set by how much earlier work each turn carries. Pre-flight, requirements and design notes ride along through build, PR and E2E turns that never read them again. Splitting the cycle at stage boundaries cuts context, not work.

## Shared decisions contract

Four parallel streams cut `do-runner` token burn. Each holds to this split and builds only its own part.

| Stream | Slug | Owns |
| :----- | :--- | :--- |
| 1 (this design) | `do-runner-stage-chain` | `plugin/agents/do-runner.md`, `plugin/skills/do/background-run.md`, `plugin/skills/_shared/background-run.md`, the chain orchestration, new agents `do-design-runner` (opus; Stages 1–2.5) and `do-build-runner` (opus; Stages 3–5), and the `handoff.md` schema |
| 2 | `do-runner-e2e-lane` | Stage 6/7.5 E2E, handed to the existing `acceptance-tester` agent with background wait loops |
| 3 | `do-runner-compact-state` | Lazy stage-doc loading and a `muggle` CLI compact-state command |
| 4 | `do-runner-sonnet-mechanical` | New agent `do-pr-runner` (sonnet; Stage 5.5 open PR, Stage 7 report and walkthrough, audit trail) |

Chain order: `do-design-runner` → (design PR merge) → `do-build-runner` → `do-pr-runner` (5.5) → acceptance-tester E2E agent (6/7.5) → `do-pr-runner` (7) → main session Stage 8. Each agent reads `handoff.md` and writes its section before exiting.

This stream invokes `do-pr-runner` and the acceptance-tester E2E agent by name and defines only the handoff section each must write and the report each must end with. It builds neither, and its stage agents read only their own stage files, leaving the loading mechanism to stream 3.

## Approach

1. `autoRunInBackground=always` on a forward or resume cycle no longer dispatches `do-runner`. The main session dispatches the chain's first agent for the slot's next stage and ends its turn.
2. Each agent reads `handoff.md`, the slot files it names, and its own stage files — nothing else. It runs its stages exactly as an in-session cycle does, writes every marker, holds every Definition of Done gate, appends its `handoff.md` section, and ends with a `DO-RUNNER REPORT` block.
3. On each completion notification, the main session reads the report only — never the handoff or the transcript — acts on it (arms a watch when the report names a new PR), and dispatches the next agent with a brief of five lines.
4. The main session stays the only place that arms watchers and runs Stage 8, as today.

### Chain

| Step | Agent | Stages | Dispatched when |
| :--- | :---- | :----- | :-------------- |
| 1 | `do-design-runner` (opus) | 1, 2, 2.5 | a forward cycle starts |
| — | main session | — | arms the design PR's watch; the merge's cleanup dispatches `resume slug=<slug>` |
| 2 | `do-build-runner` (opus) | 3, 4, 5 | a resume finds Stage 3 not done, or step 1 reports `Design: finalized` (spec supplied, trivial change) |
| 3 | `do-pr-runner` `Phase: open` (sonnet, stream 4) | 5.5 | step 2 reports done |
| — | main session | — | arms the new PR's watch, held |
| 4 | acceptance-tester E2E agent (stream 2) | 6, 7.5 | step 3 reports its PRs |
| 5 | `do-pr-runner` `Phase: report` (sonnet, stream 4) | 7, audit trail | the E2E agent reports `E2E status: cleared`, `decision-owed` or `waiting` |
| 6 | main session | 8 | step 5 reports; it prints the audit-trail blocks from `## Report` verbatim |

The order is fixed; the main session routes by it, not by reading the handoff. A resume enters at the agent that owns the slot's first stage with no `done` marker in `iterations/<NNN>.md`. After E2E, the acceptance-tester E2E agent's one `E2E status` field (#897) sends the chain on to the report or back to `do-build-runner stage=repair`:

| `E2E status` | Next step |
| :----------- | :-------- |
| `cleared` | `do-pr-runner` `Phase: report` |
| `decision-owed` | `do-pr-runner` `Phase: report`, which posts the walkthrough and the `Decision owed` payload |
| `waiting` | `do-pr-runner` `Phase: report`; the watcher's `ci_wait` retries |
| `code-repair-owed` | `do-build-runner stage=repair` applies `Code repairs owed` and pushes, then the acceptance-tester E2E agent again over the affected cases |
| `halted` | stop; relay the readiness halt, as the blocked report below |
| `blocked` | stop; handled as a blocked report below |

The E2E agent's final message repeats its `## E2E` section, so the session still routes from the report alone.

Wave and stream grouping is unchanged: `do-design-runner` runs pre-flight for the request, and a request it splits into several changes gets one slot, one `handoff.md` and one chain per change. Its report lists each slug; the main session runs each chain independently. The stack-lease rules of `background-e2e.md` still serialize local runs across them.

### `handoff.md`

`~/.muggle-ai/muggle-do/sessions/<slug>/handoff.md`. An index, not a copy: `state.md`, `requirements.md`, `design.md` and `iterations/` stay the records, and a section points at them. It stays short (target under 80 lines) so a cold start costs little. Sections are appended, never rewritten; a re-run of an agent appends a new section with the same heading and a `(retry N)` suffix, and the last one wins.

```markdown
# Handoff — <slug>

## Chain
- Slug: <slug>
- Slot: <absolute session directory>
- Branch: <branch prefix>
- Mode: forward | resume
- Preferences: <resolved Muggle Test Preferences line, verbatim>
- Task: <user's words, verbatim>
- User decisions: <stated in the conversation, verbatim, or none>

## Design
- Status: done | blocked — <stage> — <blocker>
- Slot files: state.md, requirements.md, design.md (absolute paths)
- Design: pending — <design PR url> | finalized — <reason>
- Design slot: <absolute dir> | none
- Changes: <slug per change when pre-flight split the request, or this slug only>
- Open decisions: <ids with their PR, or none>
- Next: wait-merge | do-build-runner

## Build
- Status: done | blocked — <stage> — <blocker>
- Goal: see requirements.md `**Goal:**`
- Acceptance criteria: see requirements.md `**Acceptance Criteria:**`
- Validation: see state.md `- Validation:`
- Worktrees: <owner/repo> → <absolute path> (branch <branch>, PR target <base>, head <sha>), one per repo
- Change summary: <owner/repo> → <one paragraph for the PR's `## Changes`, gaps named>, one per repo
- Commits: <short sha> <subject>, one per line
- Unit: <command> — PASS | FAIL (exit <n>) — <iterations/<NNN>.md marker line>
- e2eScope: <iterations/<NNN>.md line holding Stage 4's scope>
- DoD 5.5: <each line: held | waived — <reason>>

## PR
<written by do-pr-runner Phase: open; stream 4 owns its lines: repo, number, URL, head SHA, slot directory, one line per PR>

## E2E
<written by the acceptance-tester E2E agent; stream 2 (#897) owns its lines, led by `E2E status: cleared | code-repair-owed | decision-owed | waiting | halted | blocked — <reason>`, then `Verdict`, `Runs`, `Tested`, `Repair iterations`, `Repairs`, `Code repairs owed`, `Decision owed`, `Skip code`, `Evidence`>

## Report
<written by do-pr-runner Phase: report; stream 4 owns it: audit-trail blocks and the open-prs/forward.md Output lines>
```

The section headings and the field names above are the contract: `do-pr-runner` reads `Goal`, `Acceptance criteria`, `Validation`, `Worktrees` and `Change summary` in `Phase: open`, and `E2E status`, `Verdict`, `Runs`, `Skip code`, `Decision owed` and `Unit` in `Phase: report`, and returns `needs-input: <field>` when one is missing. The acceptance-tester E2E agent reads the brief fields `background-e2e.md` lists from `## Chain`, `## Build` and `## PR`, and ends with `E2E status: blocked — handoff missing <field>` when one is missing. Stream 2 owns `## E2E`; stream 4 owns `## PR` and `## Report`.

### Agent contract

Every chain agent:

- Takes `Slug:` and `Branch:` from its brief; every branch it creates starts with that `Branch:` value, as `do-runner` does today.
- Never asks: `frontloadQuestions` is `always` whatever the preferences line says; a user decision is a `muggle decision post` on the PR.
- Arms no watcher, dispatches no agent, never merges, never re-invokes itself.
- Writes its `handoff.md` section as its last file write, then ends with a report block. `do-design-runner` and `do-build-runner` end with:

```
DO-RUNNER REPORT
Agent: <agent name>
Slug: <slug>
Slot: <absolute session directory>
Stopped at: <last stage done | <stage> — <blocker>>
PRs:
- <url> (slot <absolute slot dir>, base <branch>) | none
Next: wait-merge | do-build-runner | do-pr-runner
Open decisions: <decision ids with their PR, or none>
```

`do-pr-runner` ends with its own `DO-PR-RUNNER REPORT` block (stream 4). The guardrail that tells a foreground dispatch from a background one accepts both headings.

### Brief

```
Agent: <name> [Phase: open | report] [stage=repair]
Slug: <slug>
Branch: <branch prefix>
Slot: <absolute session directory>
Handoff: <absolute path of handoff.md>
```

Everything else is in `handoff.md`. The first dispatch writes the `## Chain` section before dispatching, from the values `do-runner`'s brief carries today.

### Missing or blocked report

- No report: dispatch the same agent once more with the same brief; its stages resume from the first stage with no `done` marker. A second miss: the main session runs those stages itself, as today's no-report fallback does.
- `Status: blocked`: arm the watch of any PR the report names and relay the blocker, as today's blocker branch does.
- `needs-input: <field>` from `do-pr-runner`: the section that owns the field is incomplete. Re-dispatch that section's agent once; a second miss runs the stage in the session.

## What changes where

| File | Change |
| :--- | :----- |
| `plugin/agents/do-design-runner.md` | New. `model: opus`. Runs Stages 1–2.5 from `pre-flight.md`, `requirements.md`, `design.md`; stops at the design PR with its slot seeded, unarmed. |
| `plugin/agents/do-build-runner.md` | New. `model: opus`. Runs Stages 3–5 from `build.md`, `impact-analysis.md`, `unit-tests.md`, plus `stage=repair` re-entry per `build.md`'s E2E-repair section. |
| `plugin/agents/do-runner.md` | Deleted. Its rules move to the agent contract above, stated once in `background-run.md` and linked from each chain agent. |
| `plugin/skills/do/background-run.md` | Rewritten: the chain table, brief, `handoff.md` schema, report handling, resume entry, missing-report fallback. |
| `plugin/skills/_shared/background-run.md` | Adds a `Chained agents` section: a skill may split its background work into agents that hand off through a file, the session dispatching each from the last report. |
| `plugin/skills/muggle-do/SKILL.md` | `autoRunInBackground` row and the "Every PR is watched" paragraph name the chain instead of `do-runner`. |
| `plugin/skills/muggle-do/SKILL.md`, `do/pre-flight.md` `mandatoryStages` | Unchanged. A chain agent opens only its own stage files; the Stop gate's per-route set is stream 3's concern. |
| `src/guardrails/constants.ts` | `DO_RUNNER_SUBAGENT_TYPE` matches `do-design-runner`, `do-build-runner` and `do-pr-runner`, bare or namespaced (today it matches only `do-runner`, so the Stop gates would not recognize the chain's PRs by `Branch:` prefix and would block the turn on them instead of skipping them until the report naming them lands). The report-marker check accepts `DO-RUNNER REPORT` and `DO-PR-RUNNER REPORT`. |
| `plugin/scripts/guardrail-record-delegation.sh` | Field match covers the chain agents. |
| `src/guardrails/buildFollowthrough.ts`, `src/guardrails/ownership/constants.ts` | Chain agents take the build over and count as Muggle agents, as `do-runner` does. |
| `plugin/hooks/README.md`, `plugin/skills/CLAUDE.md`, `plugin/skills/_shared/run-handover.md` | References to `do-runner` name the chain agents. |
| `src/test/agents/agent-contracts.test.ts` | Expects `do-design-runner.md` and `do-build-runner.md`, both pinned to opus; drops `do-runner.md`. |
| `src/test/guardrails/delegatedE2e.test.ts`, `hook-execution.test.ts`, `ownership/muggle-work-scope-hook.test.ts` | One case per chain agent: a background dispatch records a build delegation with its `Branch:` prefix; a foreground one carrying the report marker records nothing. |

## Decisions

- **Main session chains, not an orchestrator agent.** An agent cannot dispatch an agent, and an orchestrator agent would again hold the whole cycle's context. Rejected: a long-lived coordinator agent.
- **Split at design, build, PR, E2E, report.** The boundaries are where the contract puts them and where inputs change: build needs the design, not pre-flight's detection output; the PR steps need the diff summary, not the build's turns. Rejected: one agent per stage — nine cold starts each re-reading the slot cost more than they save on short stages.
- **`handoff.md` indexes the slot's records instead of copying them.** `state.md`, `requirements.md` and `iterations/` already hold the facts and other readers (watcher, cleanup, audit trail) depend on them. Rejected: a self-contained handoff, which would duplicate and drift.
- **The main session reads only the report.** Reading `handoff.md` or transcripts in the session would move the cost there. Rejected: the session summarizing each section.
- **The session arms each PR's watch when the report that names it lands.** The PR is watched from Stage 5.5, as an in-session cycle does, instead of after Stage 7.5 as `do-runner` leaves it. Rejected: arming all at the end.
- **`do-runner` is deleted.** Keeping it as a fallback keeps the expensive path alive and two procedures to maintain; the missing-report fallback already runs stages in the session. Rejected: `do-runner` as an alternate single-agent mode.
- **Guardrail matches every chain agent by subagent type and `Branch:` prefix.** Each dispatch is recorded as a build delegation, as `do-runner`'s is, so the walkthrough and watch Stop gates skip the chain's PRs until the report naming them lands. Rejected: recording only the first dispatch, which leaves later PRs unrecognized once its window closes.
- **Fixed order, one routing field.** The main session routes by the chain order and the agent's phase; after E2E, only `E2E status` (#897) sends the chain on to the report or back to `do-build-runner stage=repair`. Rejected: a separate `Next:` field from the E2E agent, which would duplicate #897's status table and could disagree with it.
- **Watcher-dispatched modes stay in the session.** Address-reviews, fix-ci, rebase and cleanup are short and need the session's watch; only forward and resume chain. Rejected: chaining watcher cycles.

## Verification

- Unit: agent-contract and guardrail tests above, `pnpm test` PASS; `pnpm run verify:skill-deps` clean (no reverse reference from an agent or a `_shared` file into `do/`).
- E2E: `SKIPPED NOT_APPLICABLE` — agent and skill text plus guardrail code; no browser surface.
- Cost: after all four streams merge, rerun the transcript scan that produced the numbers above over the next 20 background cycles. Target: no chain agent's peak context above 200K, and cost per cycle at most half of $24.

## Out of scope

- Stage 6/7.5 inside acceptance-tester and its wait loops (stream 2).
- Lazy stage-doc loading and the compact-state CLI (stream 3).
- `do-pr-runner` and its Stage 5.5, Stage 7 and audit-trail behavior (stream 4).
- Watcher-dispatched modes and the in-session cycle under `autoRunInBackground=ask|never`.
