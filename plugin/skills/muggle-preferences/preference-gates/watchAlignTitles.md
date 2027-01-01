# `watchAlignTitles`

Controls whether Muggle Watch makes each session's claude.ai title match its local name. When the last title in a session's transcript differs from the local name, it appends one `custom-title` entry holding the local name and restarts the idle session so claude.ai shows it; a running session can write its old title back, so it tries at most twice per session. Idle sessions only, under the tick's restart cap and the 2 GB memory gate. `ask` and `never` both leave it off.

**Picker 1** — header `Session titles`, question `"Make claude.ai titles match local session names?"`
- `Turn it on` — `Write the local name as the title and restart the idle session.` → `always`
- `Not now` — `Leave it off; muggle init or muggle watch ui turns it on later.` → `ask`
- `Never` — `Leave it off for good.` → `never`

**Silent action**
- `always` → `Aligning claude.ai titles with local names`
- `ask` → `Leaving claude.ai titles for later`
- `never` → `Leaving claude.ai titles as they are`