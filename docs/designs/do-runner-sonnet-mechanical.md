# do-runner mechanical stages on Sonnet

A background `muggle-do` cycle runs every stage on Opus, including the ones that only follow a fixed procedure: Stage 5.5 (push, open the PR, seed `prs.json` and `last_seen.json`), Stage 7 (push the tested head, retitle, settle the walkthrough) and assembling the audit-trail block. A new agent, `do-pr-runner`, pinned to `model: sonnet`, runs those stages instead. The chain dispatches it twice per cycle: once to open the PR, once to report on it.

## Measurements

- 236 do-runner runs cost about $5.6K at API-equivalent prices, with a median of 112 turns per run. Every turn ran on the `model: opus` pin in `plugin/agents/do-runner.md`.
- `visual-walkthrough-builder`, already pinned to `model: sonnet`, costs about 1/8 as much per turn as do-runner.
- Nobody has measured what share of a cycle's turns Stages 5.5 and 7 and the audit trail take. The saving is therefore stated per turn (about 1/8 of the Opus cost for each turn moved), not per cycle. The per-cycle figure comes from the same transcript costing rerun after this ships.

## Why the pin sits on an agent

A skill's `model:` frontmatter takes effect only when the skill starts a fresh session. Work dispatched mid-session keeps the session's model (`plugin/skills/CLAUDE.md`, Model tiers). The harness applies an agent definition's `model:` on every dispatch. `muggle-pr-visual-walkthrough` and `muggle-test-prepare` already rely on this, so the Sonnet pin goes on `plugin/agents/do-pr-runner.md`.

## Shared decisions contract

Four streams change this area in parallel. Each one keeps to its own part.

| Stream | Slug | Owns |
| :----- | :--- | :--- |
| 1 | `do-runner-stage-chain` | `plugin/agents/do-runner.md`, `plugin/skills/do/background-run.md`, the chain, the agents `do-design-runner` and `do-build-runner`, and the schema of `~/.muggle-ai/muggle-do/sessions/<slug>/handoff.md` |
| 2 | `do-runner-e2e-lane` | Stage 6 and Stage 7.5 in `acceptance-tester` |
| 3 | `do-runner-compact-state` | `muggle do-state <slug>`, the format docs `state-schemas.md` and `audit-trail.md` |
| 4 (this design) | `do-runner-sonnet-mechanical` | `plugin/agents/do-pr-runner.md`, and `plugin/skills/do/open-prs.md` and `open-prs/*.md` where they invoke it |

Chain order: `do-design-runner` → `do-build-runner` → `do-pr-runner` (5.5) → `acceptance-tester` lane (6, 7.5) → `do-pr-runner` (7) → main session Stage 8. `do-pr-runner` never arms a watcher, because Stage 8 belongs to the main session.

This stream reads `handoff.md` and writes only its `## PR` and `## Report` sections. It does not edit `do-runner.md`, `background-run.md`, `acceptance-tester.md`, `state-schemas.md` or `audit-trail.md`, and it does not define the handoff schema.

## Approach

### Agent `plugin/agents/do-pr-runner.md`

Frontmatter: `name: do-pr-runner`, `model: sonnet`, and a description that names the Sonnet pin and the two phases.

**Brief.** Each dispatch prompt holds these lines:
- `Phase: open | report`
- `Slug: <slug>`
- `Branch: <branch>`

Everything else comes from `handoff.md` and the slot's `state.md` and `requirements.md`. The agent reads the fields each phase needs under the names stream 1's schema gives them:

- **Open phase:** every repo's worktree path, branch and PR target; goal; acceptance criteria; validation strategy; change summary.
- **Report phase:** the E2E report or skip code from the lane, the latest unit run with its result, and the Stage 7.5 clearance.

If a field is missing, the agent returns a single `needs-input: <field>` line and stops. It never asks and never guesses.

**Phase `open`: Stage 5.5.** Runs `open-prs/forward.md` Stage 5.5, Steps 0 to 5, for every repo: the `autoCreatePR` gate, sync with the base, the CI check, push, title, signed body, and create, ready for review. Step 6 stops after the seed. The agent writes `prs.json` and `last_seen.json` with `forward_stages_in_flight: true` and does not arm. It then writes `handoff.md` `## PR`, one line per PR: repo, number, URL, head SHA, and slot directory.

**Phase `report`: Stage 7 and the audit trail.** Runs `open-prs/forward.md` Stage 7, Steps 1 to 6, for every repo: push the tested head, set the title, set the body's Deliverables, settle the walkthrough comment, post the overflow comment, and record the recurring run. To settle the walkthrough, it follows `muggle-pr-visual-walkthrough` Mode A itself, because a subagent cannot dispatch `visual-walkthrough-builder`. A skip is declared from the PR's worktree, and the agent runs the settle check the walkthrough Stop gate names. It then assembles one audit-trail block per PR in the shape `audit-trail.md` defines and writes the blocks and the `open-prs/forward.md` Output lines to `handoff.md` `## Report`. The `Stage 8:` line reads `Held — main session arms and lifts the hold`.

**Final message.** A `DO-PR-RUNNER REPORT` block: phase, slug, PR URLs, the walkthrough state in the report phase, and `needs-input` or errors. The audit-trail blocks follow it in the report phase.

**Forbidden.** Arming a watcher, running any `muggle-pr-followup` command, merging, dispatching an agent, editing code outside the Stage 7 body and title edits, and making a question-tool call. A decision only the user can make goes on the PR as a decision comment, per `_shared/never-block.md`.

### Invocation text in `open-prs.md` and `open-prs/forward.md`

- `open-prs.md`: one sentence under the mode table. In a chained background cycle, the `do-pr-runner` agent runs forward mode's Stage 5.5 (`Phase: open`) and Stage 7 (`Phase: report`), dispatched by the chain. An in-session cycle runs `open-prs/forward.md` directly.
- `open-prs/forward.md` Stage 5.5 Step 6: when `do-pr-runner` runs the step, it seeds the slot and leaves the arm to the main session's Stage 8 handoff. This matches the rule `do-runner` already follows.
- `open-prs/forward.md` Output: the audit trail and Output lines go to `handoff.md` `## Report` when `do-pr-runner` writes them, and the main session prints them verbatim.

### Tests

`src/test/agents/agent-contracts.test.ts` checks:
- `do-pr-runner.md` is one of the pinned agents.
- It pins `sonnet`.
- Its body forbids arming a watcher and running a `muggle-pr-followup` command.
- It names both phases.

The existing checks on every agent (name matches the filename, model is from the allowed set, links resolve) already cover it.

## Decisions

- **Sonnet, not Haiku.** Stage 7 makes judgment calls: choosing the skip path, reading Deliverables, and settling the walkthrough with a confirm step. The `muggle-pr-followup` tick passed only 3 to 4 of 23 eval scenarios on Haiku, because it described the procedure instead of running it (`plugin/skills/CLAUDE.md`). Rejected: Haiku.
- **One agent with two phases, not two agents.** Both phases use the same inputs, VCS recipes and signing rules, so one definition keeps them in one place. Rejected: separate `do-pr-opener` and `do-pr-reporter` agents.
- **Two dispatches, not one.** The E2E lane runs between Stage 5.5 and Stage 7, so one dispatch would have to stay alive through the whole run. Rejected: a single dispatch covering Stages 5.5 to 7.
- **Walkthrough settled inline, not through `visual-walkthrough-builder`.** A subagent cannot dispatch an agent, and both run on Sonnet, so nothing is lost. The CLI `muggle build-pr-section` still produces the markdown. Rejected: returning the rendered section for the main session to post, which would move turns back to the session model.
- **Seed without arming.** A watcher armed inside an agent ends when the agent ends. The main session owns Stage 8 (user rule, and `do-runner` already behaves this way). Rejected: arming in `Phase: open`.
- **Audit trail assembled in `Phase: report`.** All its inputs (unit run, E2E report, walkthrough URL) are in hand by then, and assembling it is formatting work. Rejected: assembling it in the main session on Opus.
- **Fields read from `handoff.md` by name, with no second copy of the schema.** Stream 1 owns the schema. A missing field becomes `needs-input`, so a schema change shows up as an error instead of a guess. Rejected: defining the fields in this agent.

## Out of scope

- Chain dispatch and which session or agent sends each `do-pr-runner` dispatch (stream 1).
- How the main session's Stop gates treat PRs opened on the chain's `Branch:` prefix while the chain runs. `DO_RUNNER_SUBAGENT_TYPE` matches only `do-runner`, and widening it to the chain agents is part of stream 1's chain.
- Stage 6 and Stage 7.5 (stream 2). `do-pr-runner` settles whatever result the lane hands it.
- `muggle do-state`, `state-schemas.md`, and the audit-trail format (stream 3).
- `open-prs/update.md` and the address-reviews, fix-ci and rebase flows, which run in the session.
- Model pins of the other chain agents.
