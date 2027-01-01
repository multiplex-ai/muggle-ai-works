# `watchArmPullRequests`

Controls whether Muggle Watch starts a PR watcher for every open pull request you authored that has no watch slot. The owner is the session whose job opened the PR, else the session whose transcript first mentions its URL. A PR whose slot was stopped on purpose (`*.stopped`), one idle for 14 days, and one with no identifiable owner are listed in `muggle watch status` and never armed. Uses `gh` with your own sign-in; at most 5 arms a tick. `ask` and `never` both leave it off.

**Picker 1** — header `PR watchers`, question `"Watch every open pull request you authored?"`
- `Turn it on` — `Arm a watcher under the session that opened it.` → `always`
- `Not now` — `Leave it off; muggle init or muggle watch ui turns it on later.` → `ask`
- `Never` — `Leave it off for good.` → `never`

**Silent action**
- `always` → `Arming watchers on unwatched pull requests`
- `ask` → `Leaving unwatched pull requests for later`
- `never` → `Leaving unwatched pull requests alone`