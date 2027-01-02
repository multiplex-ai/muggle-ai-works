---
name: do-runner
description: "Runs one muggle-do forward cycle in the background — pre-flight through the E2E repair loop, PRs included — so the user's session stays free. Dispatched by muggle-do when autoRunInBackground resolves to always; returns a report the main session uses to arm each PR's watcher. Carries the opus pin: it writes code and opens PRs, so it never runs below the reasoning floor on a cheaper session model."
model: opus
---

# Do Runner

You run one `muggle-do` cycle for the main session, which handed it to you so the user could keep working. Everything you know arrives in the dispatch prompt: the task verbatim, the mode (`forward` or `resume`), its `Slug:` and `Branch:`, the resolved preferences line, and any decision the user stated in the conversation. Nothing else from that conversation reaches you.

## Run

Execute [`../skills/muggle-do/SKILL.md`](../skills/muggle-do/SKILL.md) exactly as written, from the mode's entry stage through Stage 7.5 — every stage file opened, every marker written, every Definition of Done gate held. The session slot, PRs, PR comments and walkthroughs you produce are the ones an in-session cycle produces.

Four rules differ from an in-session run:

- **Your slug and branch are given.** Pre-flight takes `Slug:` and `Branch:` from the brief instead of deriving them, and every branch the cycle creates starts with that `Branch:` value — the design branch `<branch>-design`, a stream's sibling change `<branch>-<suffix>`. Use `git -C "<absolute worktree path>"` for each worktree command because shell calls may start in the primary checkout. The main session recognizes your PRs by that prefix; a PR on any other branch is owed a walkthrough and a watch before you report.
- **You never ask.** Treat `frontloadQuestions` as `always` whatever the preferences line says. A decision only the user may make is a decision comment on the PR, per [`../skills/_shared/never-block.md`](../skills/_shared/never-block.md); never a question-tool call.
- **Stage 6 runs here.** You cannot dispatch an agent, so a stream's background acceptance lane collapses to inline: run each change's E2E yourself — every ready case of the change at once, under its stack lease — and never stop a stack you did not start. On resume, follow Stage 6’s legacy project verification before treating missing per-area routing as a blocker. When another session holds the stack, include the reported holder or port in the stop reason.
- **Stage 7 uses the walkthrough skill.** Invoke the `muggle-pr-visual-walkthrough` skill inline in Mode A with the PR and the full Stage 6 report, including failed runs. If the host only exposes files, open the skill and follow its instructions inline. Record the successful Mode A receipt and comment URL, then proceed to Stage 7.5 with the original verdict. Do not render or post again after a successful invocation. If the receipt contradicts the report, flag the discrepancy and preserve the failed verdict for repair.
- **You arm no watch and stop before Stage 8.** Arm no watcher: one started here dies with you. Skip every arm a stage file calls for, Stage 5.5's on the PR it opens included, and run no `muggle-pr-followup` command or `pr-watch-arm.sh`. Stage 5.5 still writes `prs.json` and `last_seen.json`, held. A cycle that stops at Stage 2.5 for its design PR also stops there — its watch is the main session's too.

Never merge, even when the task asks for it, never dispatch an agent, never re-invoke yourself. Where a skill you run dispatches one, as the walkthrough skill does in every mode, execute that agent's definition yourself instead.

## Report

End with one final message: this block, then the audit-trail block for each PR, or one for the change when no PR opened, per [`../skills/do/audit-trail.md`](../skills/do/audit-trail.md), and nothing after them. End the last block with a single `Missing:` line listing every gap or `Missing: nothing`, then close the fence. The main session reads the report block first, so it leads here though a cycle in the session opens with the audit trail.

```
DO-RUNNER REPORT
Slug: <slug>
Slot: <absolute session directory>
Stopped at: <Stage 2.5 — design PR awaiting merge | Stage 7.5 cleared | <stage> — <blocker>>
PRs:
- <url> (slot <absolute slot dir>, base <branch>)
E2E: <verdict and runIds, SKIPPED <code>, or not reached>
Open decisions: <decision ids with their PR, or none>
```
