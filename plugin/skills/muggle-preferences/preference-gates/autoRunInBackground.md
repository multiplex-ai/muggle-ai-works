# `autoRunInBackground`

Whether long-running work the user starts runs in a background agent, leaving the session free until it reports, or in the session. Default `ask`. Where the gate fires: [`../../_shared/background-run.md`](../../_shared/background-run.md).

**Picker 1** — header `Run in background?`, question `"Run this in the background and notify you when it finishes?"`
- `Run here (Recommended)` — `Keep the run in this session.` → `never`
- `Run in background` — `Hand the run to a background agent.` → `always`
- `Ask me next time` — `Decide per run.` → `ask`

## Under `ask`

Picker 1, then Picker 2, run when [`frontloadQuestions`](frontloadQuestions.md) places them: in the run's up-front batch under `always`, at the gate under `never`.

A run that cannot ask takes `Run here` — the option that changes nothing outside the session — saves nothing, and records `Defaulted: Run in background? → Run here (<reason>)`. That covers:
- **`chatQuestions=never`** — every question is denied ([`chatQuestions`](chatQuestions.md)).
- **`/muggle-do`** — a cycle never asks in the session and has no PR yet to carry a decision comment ([`../../_shared/never-block.md`](../../_shared/never-block.md)), so `ask` runs the cycle in the session; only `always` hands it to a background agent.

**Silent action**
- `always` → `Running in the background — you'll be notified when it finishes`
- `ask` → `Asking where to run`
- `never` → `Running in this session`
