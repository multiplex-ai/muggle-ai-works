# Background runs

Gate: [`autoRunInBackground`](../muggle-preferences/preference-gates/autoRunInBackground.md). On `always`, a run the user started goes to a background agent and the session returns to the user at once; the session keeps every step that must stay with it — questions to the user, PR watchers, and the debug path. On `never` the run stays in the session, unchanged. On a host with no background agents the gate resolves to `never`, and the silent footer says so.

## Where the gate fires

| Entry | Fires |
| :---- | :---- |
| `/muggle-do` forward pipeline (input-routing mode 7) | right after routing, before Stage 1 |
| `/muggle-do resume slug=<slug>` (mode 4.5) | right after routing — the resume carries the build, unit tests and E2E |
| `/muggle-do` address-reviews, fix-ci, rebase, cleanup, decision answers | never — they run in the session, with its full history |
| `/muggle-test` Modes A and B | after Step 6, before Step 7 executes; Mode C (iOS) stays in the session |

A run already inside a background agent never fires it again.

## `/muggle-do` in the background

### Dispatch

Dispatch `subagent_type: "muggle:do-runner"` (bare `do-runner` where the plugin namespace is absent) with `run_in_background: true`. The agent ([`plugin/agents/do-runner.md`](../../agents/do-runner.md)) knows only its brief, so pass every value itself:

- The mode: `forward` or `resume`.
- `Slug: <slug>` and `Branch: <branch>` on lines of their own. A resume copies both from the slot's `state.md`; a forward run derives them now exactly as pre-flight would (`users/<user>/<slug>`). The session's Stop gates read the `Branch:` line to set the agent's PRs aside until its report lands.
- The task text verbatim — the user's own words, never a summary.
- The resolved `Muggle Test Preferences` line from session context.
- Every decision or constraint the user stated in this conversation that the task text does not carry, one per line, quoted.

Then tell the user in one line that the cycle runs in the background and they will be notified, and end the turn with `echo "MUGGLE_STAGE_SKIP: cycle running in background do-runner"`.

### Report

On the agent's completion notification, read its `DO-RUNNER REPORT` block, then for each PR it lists:

1. **Design PR** (`Stopped at: Stage 2.5`) — arm its slot per [`../muggle-pr-followup/arm-watcher.md`](../muggle-pr-followup/arm-watcher.md). Merging it resumes the build, and that resume fires this gate again.
2. **Change PR** (`Stopped at: Stage 7.5 cleared`) — run Stage 8 per [`open-prs/forward.md`](open-prs/forward.md#stage-8-handoff) from the PR's worktree: lift the hold and run the handoff tick.
3. **Stopped on a blocker** — arm the PR's watch so its open decisions are heard, and relay the blocker to the user.

Then print each audit-trail block the report carries, verbatim.

An agent that ends without a report: resume its slot in the session from the first stage with no `done` marker in `iterations/<NNN>.md`. A second background attempt is not made.

## `/muggle-test` in the background

Steps 1–6 run in the session: scope, change detection, project, use cases, test-case review and approval, replay-or-regen — every question the user answers. Then dispatch `subagent_type: "muggle:acceptance-tester"` in the background with:

- The approved test cases with their ids, per-case `mode` from Step 6f, `projectId`, `useCaseId`, and the confirmed execution mode.
- The local URL and worktree `cwd` (local mode), or the preview URL (remote mode).
- The PR URL when one exists.
- The absolute path of the mode's execute file — `execute-local.md` or `execute-remote.md` — as the procedure to run, returning Step 7's runs list as its final message.

The agent follows [`background-e2e.md`](background-e2e.md#what-the-agent-never-does): no PR writes and no comments beyond its run's PR progress. On its report, continue `/muggle-test` from Step 7C in the session — the debug path, results, walkthrough, and watcher all need the user or the session.

## One local run at a time

A background agent driving the local stack owns it until its report lands: the session starts no other local run and starts or stops no service meanwhile. A second background request queues behind it, per [`background-e2e.md`](background-e2e.md#one-local-run-at-a-time). A remote run drives the cloud and needs no queue.
