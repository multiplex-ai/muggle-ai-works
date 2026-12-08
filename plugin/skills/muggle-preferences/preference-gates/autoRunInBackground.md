# `autoRunInBackground`

When the user starts a `/muggle-do` cycle or a `/muggle-test` run, controls whether the run goes to a background agent — the session returns to the user at once and is notified when the run finishes — or runs in the session. The agent sees only its brief, never the conversation. Fires once per run: `/muggle-do` right after input routing resolves the forward pipeline or a resume, `/muggle-test` once its questions are answered and its test cases approved. Cycles a PR watcher starts never fire it and always run in the session. A host with no background agents runs in the session whatever the value.

**Picker 1** — header `Run in background?`, question `"Run this in a background agent so you can keep working? You'll be notified when it finishes."`
- `Run in background` — `Hand the run to a background agent.` → `always`
- `Run here` — `Keep the run in this session.` → `never`
- `Ask me next time` — `Decide per run.` → `ask`

**Silent action**
- `always` → `Running in a background agent — you'll be notified when it finishes`
- `ask` → `Asking where to run`
- `never` → `Running in this session`
