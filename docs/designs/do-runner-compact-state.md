# do-runner compact state and lazy stage docs

## Problem

A `muggle:do-runner` cycle spends most of its reads on its own instructions and bookkeeping, and every loaded byte is re-paid on each later turn. Measured over 236 do-runner transcripts:

| Source | Share of read bytes | Reads |
| :----- | :------------------ | :---- |
| muggle-do's own skill and stage docs (~227 KB across `muggle-do/`, `do/`, `_shared/`) | 34% | — |
| `muggle-do/SKILL.md` | — | 303 in 160 runs (compaction forces a reload) |
| `muggle-pr-followup/state-schemas.md` (43 KB) | — | 171 in 77 runs |
| `do/audit-trail.md` | — | 93 |
| `_shared/vcs/github/signed-commits.md` | — | 58 |
| Session state and marker JSON read with `cat`/`sed` | 15% | — |

Causes:

1. SKILL.md (10.9 KB) carries reference material a running cycle rarely needs — the preferences table, session model, background and stream prose — and is re-read whole after each compaction, because nothing tells the agent where it left off.
2. `state-schemas.md` is one 43 KB file; every link to one slot file's schema loads all twenty.
3. The audit-trail template is read at bootstrap although it is used once, in the closing message.
4. `push-to-branch.md` routes every push through `signed-commits.md`, though the remote-commit recipe applies only when the `%G?` preflight finds an unsigned commit.
5. No command answers "where is this slot", so agents `cat` `state.md`, `prs.json`, `last_seen.json` and `iterations/*.md` and then open the schema doc to interpret them.

## Shared decisions contract

Four parallel streams; each edits only its own files.

- **Stream 1** (`do-runner-stage-chain`) owns `do-runner.md`, `background-run.md`, the stage-agent chain, agents `do-design-runner` / `do-build-runner`, and `handoff.md` in the session slot.
- **Stream 2** (`do-runner-e2e-lane`) owns `e2e-acceptance.md`, `e2e-repair.md`, `background-e2e.md`, `wave-e2e.md`.
- **Stream 3** (this change) owns the CLI command `muggle do-state <slug>`, `muggle-do/SKILL.md` trimming, `state-schemas.md`, the `audit-trail.md` format docs, the `_shared/vcs` signing docs, and the Stop-gate required-reading lists.
- **Stream 4** (`do-runner-sonnet-mechanical`) owns agent `do-pr-runner` (sonnet; Stages 5.5 and 7, audit-trail assembly).

Other streams adopt `muggle do-state` in their own files; this change does not edit them.

## Approach

### `muggle do-state <slug>`

Read-only summary of one session slot, the state an agent needs to pick up a cycle.

```
muggle do-state do-runner-compact-state
slot: C:/Users/stan4/.muggle-ai/muggle-do/sessions/do-runner-compact-state
design: pending — design PR https://github.com/multiplex-ai/muggle-ai-works/pull/1234
branch: users/stan4git/do-runner-compact-state  target: master
working tree: C:/Users/stan4/Github/muggle-ai-works-wt/do-runner-compact-state
validation: Unit tests only
iteration: 001
stages: 1 done · 2 done · 2.5 done · 3 — · 4 — · 5 — · 5.5 — · 6 — · 7 — · 7.5 —
last marker: Stage 2.5 done — design PR — https://github.com/.../pull/1234
PRs: #1234 open users/stan4git/do-runner-compact-state-design (hold: no)
open decisions: none
next: Stage 3 (do/build.md) — blocked: design pending
```

- **Input.** A slug, resolved under `~/.muggle-ai/muggle-do/sessions/`, or `--slot <abs dir>`. `--json` prints the same fields as one object.
- **Sources.** `state.md` (Design line, pre-flight fields, Open decisions), the highest-numbered `iterations/<NNN>.md` (the `Stage <N> done — <evidence>` markers), `prs.json` (number, url, branch, state, `forward_stages_in_flight`), and open decision records from `last_seen.json` through the existing `readAllDecisionReadouts`.
- **Next stage.** The first forward stage with no `done` marker, with its stage file; `blocked: design pending` when the Design line is pending, `closed: design rejected` when rejected.
- **Errors.** Missing slot → exit 1 with the path tried. An unreadable or malformed file → its field prints `unreadable: <file>`, the rest still prints, exit 0.
- **Never writes** to the slot, so it is safe from any host, any session, and the Stop hooks.

Code layout, following the repo's controller → service → data-access split:

| File | Role |
| :--- | :--- |
| `src/do-state/types.ts` | `DoStateSummary`, `StageMarker`, `SlotPrSummary` |
| `src/do-state/constants.ts` | forward stage order with each stage's file, marker regex |
| `src/do-state/slotFiles.ts` | reads the slot's files; reuses `MUGGLE_DO_SESSIONS_PATH_SEGMENTS` and `readAllDecisionReadouts` |
| `src/do-state/summarizeSlot.ts` | parses markers, design line, PRs; resolves next stage |
| `src/do-state/formatSummary.ts` | text and JSON rendering |
| `src/cli/do-state.ts`, `src/cli/do-state-types.ts` | handler and flags |
| `packages/commands/src/cli/run-cli.ts` | registers `do-state <slug>` with `--slot`, `--json` |
| `src/test/do-state/*.test.ts` | fixture slots: forward mid-cycle, design pending, resume, no iterations, malformed `prs.json` |

### `muggle-do/SKILL.md` trim

Target under 5 KB (from 10.9 KB). Keeps: the pipeline table, execution protocol, Definition of Done, audit-trail pointer, input-routing pointer, guardrails, and a three-sentence "every PR is watched" rule (order: create → `prs.json` seed → arm; no exemptions; background runner seeds and the main session arms). Moves to `muggle-do/reference.md`, linked once: the preferences table, the session-model table, the waves/streams/design-PR prose.

Adds two rules to the execution protocol:

- **Slot state.** Read the slot with `muggle do-state <slug>`; open `state.md`, `prs.json` or `iterations/*.md` only to write them.
- **After compaction.** Run `muggle do-state <slug>` and open only the next stage's file. Stage reads recorded before compaction still count for the Stop gate — its record lives in the guardrail state, not the context — so re-reading SKILL.md or finished stages buys nothing.

### `state-schemas.md` split

Each `##` section moves to `muggle-pr-followup/state-schemas/<file>.md` (`prs-json.md`, `last-seen-json.md`, `state-md.md`, …). `state-schemas.md` stays as the index: one heading per file with the same text as today, so the 44 existing `state-schemas.md#<anchor>` links (13 to `#last`, 7 to `#ownerjson`, …) still land, each followed by one line naming what the file holds and a link to its section file. Links in files this stream owns point at the section file directly.

### Audit trail

`audit-trail.md` keeps "Arm first", where it prints and the sources (~1.5 KB). The fenced block template and its field rules move to `do/audit-trail/format.md`, which `audit-trail.md` tells the agent to open when it writes the closing message. Stream 4's `do-pr-runner` reads the same format file.

### Signing

`push-to-branch.md` carries the `%G?` preflight command itself: no `N` among the outgoing commits → commit and push normally, opening nothing else; an `N` → open the provider's `signed-commits.md` for the remote path. `github.md`'s index row says the same.

### Stop-gate required-reading lists

Every list that names `audit-trail.md` (pre-flight, address-reviews, fix-ci, resolve-conflicts) also names `audit-trail/format.md`. The gate checks reads only at turn end, so the template is still owed by the closing message, where it is used, and nothing pulls it in at bootstrap. No list adds `reference.md` or any `state-schemas/` file. `mandatoryStages.test.ts` gains a check that every declared path in `plugin/skills` resolves to an existing file.

## Decisions

| Decision | Rejected alternative |
| :------- | :------------------- |
| One read-only `muggle do-state` command for the whole slot | A `muggle` flag per file (`--prs`, `--markers`): more calls, each re-paying the CLI start and the agent's parsing |
| Text output by default, `--json` on request | JSON by default: 2–3× the bytes for the same facts in the agent's context |
| Split `state-schemas.md` into per-file docs behind an anchor-preserving index | `muggle do-state --schema <file>` printing one section: couples CLI code to doc headings and fails on hosts without the CLI |
| Move preferences/session-model/background prose to `reference.md` | Delete it: the preferences table answers real questions in `muggle-preferences` and address-reviews |
| Keep `audit-trail.md` in the gate lists, shrink it, and add `audit-trail/format.md` beside it | Drop the template from the lists: nothing else forces it open, so the block's shape drifts |
| `push-to-branch.md` runs the preflight inline | A `muggle signed-push` command: a new code path for a recipe used only when local signing is broken |
| Compaction rule relies on the guardrail's persisted `stagesRead` | Clearing `stagesRead` on compaction to force re-reads: the current cost this change removes |

## Out of scope

- Files owned by streams 1, 2 and 4, including `e2e-acceptance.md` (34 KB), `do-runner.md`, `background-run.md`, and the `do-pr-runner` agent; they switch to `muggle do-state` in their own changes.
- Trimming stage files other than SKILL.md, `state-schemas.md`, `audit-trail.md` and the signing docs.
- Writing to the slot from `muggle do-state`, or replacing `state.md` / `prs.json` formats.
- Re-measuring token spend; a follow-up run of the same transcript analysis after all four streams merge.
