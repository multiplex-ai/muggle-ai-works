# `watchRestartReapedWork`

Controls whether Muggle Watch wakes a session whose background work Claude Code's low-memory reaper killed and nothing restarted. It waits until at least 2 GB of memory is free, then resumes the session between turns with one prompt to restart that work, once per reaped episode and at most twice a day per session. A session whose user typed the reaped-work hold phrase is left alone. `ask` and `never` both leave it off.

**Picker 1** — header `Reaped work`, question `"Restart background work the low-memory reaper killed?"`
- `Turn it on` — `Wake the session once memory is back.` → `always`
- `Not now` — `Leave it off; muggle init or muggle watch ui turns it on later.` → `ask`
- `Never` — `Leave it off for good.` → `never`

**Silent action**
- `always` → `Restarting reaped background work once memory is back`
- `ask` → `Leaving reaped work for later`
- `never` → `Leaving reaped work stopped`