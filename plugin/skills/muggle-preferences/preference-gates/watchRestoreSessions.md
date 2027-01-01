# `watchRestoreSessions`

Controls whether Muggle Watch restarts background sessions that are offline: done or failed. It restarts a session only between turns, at most 3 restarts a tick shared with the watch's other restarts and 2 a day per session, and only while at least 2 GB of memory is free. It never restarts a session on the keep-down list (`muggle watch hold <session>`, lifted with `muggle watch release`) or one whose job records that the user stopped it. Read by every tick; `ask` and `never` both leave it off, because a tick has no one to ask. Offered by `muggle init` and the control plane (`muggle watch ui`).

**Picker 1** — header `Restore sessions`, question `"Restart offline background sessions?"`
- `Turn it on` — `Restart sessions that went offline, between turns only.` → `always`
- `Not now` — `Leave it off; muggle init or muggle watch ui turns it on later.` → `ask`
- `Never` — `Leave it off for good.` → `never`

**Silent action**
- `always` → `Restoring offline background sessions`
- `ask` → `Leaving offline sessions for later`
- `never` → `Leaving offline sessions offline`