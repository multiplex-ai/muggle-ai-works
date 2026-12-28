# Background runs

The contract every skill follows when [`autoRunInBackground`](../muggle-preferences/preference-gates/autoRunInBackground.md) hands its long-running work to a background agent.

## Where the gate fires

Once per run the user started, right before the skill's first long-running step, after every question the run needs is answered. A run a watcher started, or one already inside a background agent, never fires it. A host with no background agents resolves it to `never`, and the silent footer says so.

## What stays in the session

Questions to the user, PR descriptions and comments, PR watchers, and any step that needs the user's answer. The background agent gets only the work between them.

## Dispatch

- Dispatch the skill's execution agent in the background.
- The brief carries every value the agent needs, written out, never a pointer to the conversation: the user's own words for the task, the answers already given, the resolved `Muggle Test Preferences` line, and the procedure file to run.
- Tell the user in one line that the run continues in the background and they will be notified, then end the turn.

## The agent

- Never asks: a decision only the user may make is posted with `muggle decision post` into the owner's channel ([decision channels](decision-channels.md)), or comes back in its report.
- Arms no PR watcher and dispatches no agent.
- Ends with a report as its final message.

## Report

On the completion notification, the session resumes the skill at its named re-entry step with the report as input. An agent that ends without a report: the session runs the step itself.

## Local runs side by side

An agent driving the local stack owns its services until its report lands: the session starts or stops no service meanwhile. The machine's local-run lock belongs to one work session at a time — the checkout holding the stack lease — and that session runs all its ready cases at once, each in a browser session of its own. A run from another checkout waits for the lock, and one that needs a different lease waits for it through `muggle stack claim`. A remote run drives the cloud and needs no queue.
