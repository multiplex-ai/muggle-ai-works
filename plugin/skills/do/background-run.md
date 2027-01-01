# `muggle-do` in the background

`muggle-do`'s side of [`../_shared/background-run.md`](../_shared/background-run.md). The gate fires after input routing for the forward pipeline (mode 7) and a resume (mode 4.5). Every watcher-dispatched mode runs in the session. Only `always` dispatches the agent below: a cycle never asks, so `ask` and `never` both run it in the session ([gate](../muggle-preferences/preference-gates/autoRunInBackground.md#under-ask)).

## Dispatch

Dispatch the `do-runner` agent (namespaced `muggle:do-runner`), [`plugin/agents/do-runner.md`](../../agents/do-runner.md). Beyond the shared brief:

- The mode: `forward` or `resume`.
- `Slug: <slug>` and `Branch: <branch>` on lines of their own. A resume copies both from the slot's `state.md`; a forward run derives them as pre-flight would (`users/<user>/<slug>`). The session's Stop gates read the `Branch:` line to set the agent's PRs aside until its report lands.

End the turn with `echo "MUGGLE_STAGE_SKIP: cycle running in background do-runner"`.

## Report

The re-entry is Stage 8. For each PR the `DO-RUNNER REPORT` lists:

1. **Design PR** (`Stopped at: Stage 2.5`) — arm its slot per [`../muggle-pr-followup/arm-watcher.md`](../muggle-pr-followup/arm-watcher.md). Its merge resumes the build, which fires the gate again.
2. **Folder-brain design** (`Stopped at: Stage 2.5 — design awaiting the brain`, no PR) — carry on at [`design.md`](design.md#folder-brain) step 4 for its slot: start the wait and tell the user where to approve. An approval resumes the build, which fires the gate again.
3. **Change PR** (`Stopped at: Stage 7.5 cleared`) — run Stage 8 per [`open-prs/forward.md`](open-prs/forward.md#stage-8-handoff) from the PR's worktree.
4. **Stopped on a blocker** — arm the PR's watch and relay the blocker to the user.

Then print each audit-trail block the report carries, verbatim. No report: resume the slot in the session from the first stage with no `done` marker.
