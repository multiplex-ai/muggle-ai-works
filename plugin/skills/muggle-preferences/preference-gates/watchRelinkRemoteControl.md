# `watchRelinkRemoteControl`

Controls whether Muggle Watch restarts an idle background session that has no Remote Control link, or one linked under an earlier claude.ai login, so it links again under the account signed in now. Needs `remoteControlAtStartup` on in Claude's settings. Shares the tick's restart cap, gives each restarted session 30 minutes to link, and gives up on a session after 2 restarts in a day. Defaults to `always`: the watch did this before it had a switch. `ask` and `never` both leave it off.

**Picker 1** — header `Remote Control`, question `"Keep every session on Remote Control?"`
- `Turn it on` — `Restart idle sessions that lost their link.` → `always`
- `Not now` — `Leave it off; muggle init or muggle watch ui turns it on later.` → `ask`
- `Never` — `Leave it off for good.` → `never`

**Silent action**
- `always` → `Keeping sessions on Remote Control`
- `ask` → `Leaving Remote Control links for later`
- `never` → `Leaving Remote Control links alone`