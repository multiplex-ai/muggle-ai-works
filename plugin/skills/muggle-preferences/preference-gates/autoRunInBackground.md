# `autoRunInBackground`

Whether long-running work the user starts runs in a background agent, leaving the session free until it reports, or in the session.

**Picker 1** — header `Run in background?`, question `"Run this in the background and notify you when it finishes?"`
- `Run in background` — `Hand the run to a background agent.` → `always`
- `Run here` — `Keep the run in this session.` → `never`
- `Ask me next time` — `Decide per run.` → `ask`

**Silent action**
- `always` → `Running in the background — you'll be notified when it finishes`
- `ask` → `Asking where to run`
- `never` → `Running in this session`
