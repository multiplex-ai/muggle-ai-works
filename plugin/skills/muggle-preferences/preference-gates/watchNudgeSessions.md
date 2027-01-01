# `watchNudgeSessions`

Controls whether Muggle Watch wakes a Claude background session that stopped with work left. When the session has run nothing for 10 minutes, the watch resumes it with one prompt naming its recorded next step: at most twice a day per session, only for the account signed in now, and only with at least 2 GB of memory free. After two nudges with no progress it alerts you once instead. Terminal sessions, Codex sessions and sessions kept down with `muggle watch hold` are never nudged. `ask` and `never` both leave it off.

**Picker 1** — header `Nudges`, question `"Wake sessions that stopped with work left?"`
- `Turn it on` — `One prompt to continue, at most twice a day.` → `always`
- `Not now` — `Leave it off; muggle init or muggle watch ui turns it on later.` → `ask`
- `Never` — `Leave it off for good.` → `never`

**Silent action**
- `always` → `Waking sessions that stopped with work left`
- `ask` → `Leaving idle sessions for later`
- `never` → `Leaving idle sessions stopped`
