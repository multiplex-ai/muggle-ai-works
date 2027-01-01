# muggle watch service

A standing per-user scheduled job that runs `muggle watch tick` every few minutes, outside any agent session, on Windows, macOS and Linux. Each tick:

- **Tracks** active Claude Code sessions (`claude agents --json`) and Codex sessions (recent `~/.codex/sessions` rollouts). It also tracks their processes: claude, codex, muggle MCP servers, and PR watch loops. Each live Claude session is stamped with when it last loaded its plugins (its process start, or its newest muggle MCP server start after a `/reload-plugins`) and the muggle works build installed then, read off `~/.muggle-ai/postinstall.log`.
- **Checks every open PR-watch slot** under `~/.muggle-ai/muggle-do/sessions/`. Is its loop running, and heard by a live session? Is CI red? Is the branch behind or conflicting? Are review threads unresolved?
- **Keeps registered watchers running.** A slot carrying `watch-registration.json` (written by `pr-watch-arm.sh` on every arm) whose loop is dead or unheard gets a loop the service starts itself, as a program outside every session. When that loop reports new activity or the PR ending, the owner session is woken with `/muggle:muggle-pr-followup <slug> <n> --wake=<event|terminal>` for that one PR, but only between its turns. A wake that Claude answers with a copy of the session under a new id counts as failed, and the copy is stopped and removed. The service never addresses a review, pushes, or pushes anything else into a session.
- **Closes out finished slots.** A slot whose PR GitHub reports merged or closed, with no loop and no running owner, is finalized the way a watcher's terminal tick would: `prs.json` takes the state, `followup.log` the terminal line, and `result.md` is written. Only local files change; post-merge cleanup is left to a session and recorded as not run.
- **Keeps sessions on the installed build.** A session loaded before the newest global install (or a later user-scope update of the muggle plugin) is behind; other plugins updating restart nothing. Idle background sessions are respawned onto the new build, up to 3 per tick, keeping their own id and name. A session that owns open PR watches is left running. Before a restart, a throwaway background launch in the session's workspace confirms Claude will bring it back; a workspace that refuses is left running and named once. Busy or waiting sessions wait for a later tick, and terminal sessions get one notification to run `/reload-plugins`. No interface runs a slash command inside another session.
- **Keeps sessions on Remote Control.** With `remoteControlAtStartup` on in Claude's settings, a live background session is off when its `~/.claude/sessions/<pid>.json` entry has no Remote Control link, or its process started before the current claude.ai login took effect, so its link serves another account. Such a session is respawned once its turn is over (registry status `idle` or `shell`), sharing the 3-per-tick cap with the reload. That keeps the same session id, so there is no duplicate in the agent view, and nothing is typed into it. Background commands carry over to the restarted process, PR watch loops included, so they keep reporting to that session. Each restart opens a new Remote Control session, so a session already on is never restarted. A restarted session gets 30 minutes to link, and one still off after 2 restarts in a day is left alone. Terminal sessions that are off are listed for `/remote-control`.
- **Keeps each session's Muggle MCP server connected.** Claude never reconnects a stdio MCP server whose process died, and a session only finds its Muggle tools gone when its next turn starts. A live Claude session whose transcript lists `plugin:muggle:muggle`, whose process has run past a 2-minute connect grace, and that has had no muggle MCP server process under it on two ticks in a row is respawned once its turn is over. That reuses the reload's restart path, workspace check and name pin, and shares its 3-per-tick cap, so the session comes back with its servers started afresh and nothing typed into it. A session still without one after 2 restarts in a day, and every terminal session, is listed for `/mcp`.
- **Continues sessions a usage limit cut off.** Claude never retries a turn a usage limit ended: the session stays stopped on the limit notice. A background session whose last turn is that notice is resumed in place with one continue prompt once the notice's own reset time has passed and Claude's usage cache shows no window still exhausted. A running session is stopped first, between turns only, and a copy Claude starts instead is removed. Each notice is continued once, a session at most twice a day, sharing the per-tick cap with owner wakes; a notice older than 8 days is left alone, and terminal sessions are listed to continue by hand.
- **Keeps a register of every session.** `register.json` holds one entry per Claude and Codex session, running or not: its account, last turn, memory, Remote Control link, PR watchers, recorded next step, where its history is, and one health state with the reason for it. `muggle watch sessions` prints it, what needs action first. It holds no chat text, and a session leaves only when its history is deleted or you dismiss it.
- **Records and alerts.** Results go to `status.json` (last snapshot, with open-PR and Remote Control coverage), `state.json` (active findings, recovery attempts, reload progress, the login last seen, Remote Control and Muggle MCP restarts) and `events.jsonl` (raise/clear/resume/respawn/close-out history) under `~/.muggle-ai/watch/`. New alerts raise one desktop notification per tick.
- **Captures chat choices, only when `tasteChatCapture` is `always`.** After the watch pass, silently and within 120 seconds: reads what is new in `~/.claude/projects/*/*.jsonl` since the opt-in, keeps what the user typed or picked, screens it, and sends a settled burst (10 minutes quiet, or 2 hours old) to `claude -p --model haiku` with no tools or saved session. At most 3 calls a tick and 24 a day (shared with review comment collection), none while a cached usage window is at 80% or more; a batch that fails 3 times is skipped. Saving `tasteChatCapture` as anything but `always` deletes the capture state, so a later opt-in reads only from then on. Choices go to `~/.muggle-ai/taste/signals.jsonl`; positions are in `~/.muggle-ai/taste/capture/state.json`.
- **Collects the user's own review comments, only when `tasteReviewCollection` is `always`.** After chat capture, silently and within 120 seconds: reads, through `gh` and `glab` and never writing, the comments of repositories the session transcripts show a coding agent worked in (origin on github.com, gitlab.com or a host `glab` is signed in to), the last 12 months newest first and then new ones every 6 hours. It keeps only comments of the signed-in account with no bot, app or agent mark, minus quoted lines and code blocks, and has `claude -p --model haiku` drop any it is not sure a person wrote or that state no taste. At most 6 code host calls and 3 model calls a tick; model calls count against chat capture's 24 a day, and stop at 12 while chat capture is on. A rate-limited host is left alone for 15 minutes, doubling to 6 hours. Comments go to `~/.muggle-ai/taste/signals.jsonl`; progress is in `~/.muggle-ai/taste/capture/review-state.json`, deleted when the preference is saved as anything else.

## Install

Requires the global package (`npm install -g @muggleai/works`), plus `claude` and `gh` on PATH. The same command works on every platform:

```sh
muggle watch install              # schedule it and run one tick now
muggle watch install --no-wait    # schedule it only; the first tick follows within the interval
muggle watch install --uninstall  # disable the service: remove its entry, keep the ledger and preferences
```

The `autoInstallWatchService` preference (asked by `muggle init` and `/muggle-upgrade`) makes this automatic: on `always` every global install or upgrade schedules the watch, and a watch already scheduled is refreshed on any value but `never`. Choosing `never` in `muggle init` removes a scheduled watch at once (`muggle watch install --from-init-choice`).

| Platform | Scheduler | Entry | Output |
| :------- | :-------- | :---- | :----- |
| Windows | Task Scheduler | task `MuggleWatch`, via `wscript.exe` on a copied shim, so no console window flashes | `~/.muggle-ai/watch/tick.log` |
| macOS | launchd | agent `ai.muggle.watch` in `~/Library/LaunchAgents` | `~/.muggle-ai/watch/tick.log` |
| Linux | systemd user timer | `muggle-watch.service` + `.timer` in `$XDG_CONFIG_HOME/systemd/user` | `~/.muggle-ai/watch/tick.log` |
| Linux without a systemd user session (containers, BSDs) | cron | one crontab line ending `# muggle-watch` | `~/.muggle-ai/watch/tick.log` |

Re-installing replaces the entry in place. On macOS and Linux every scheduler runs one copied launcher, `~/.muggle-ai/watch/bin/muggle-watch-tick.sh`. Schedulers start jobs with a minimal PATH, so the launcher restores the PATH of the shell that ran the install from `watch-env.sh` beside it. Re-run the install after `claude`, `gh` or `node` moves. The log is capped at 1 MB on every platform.

A systemd user timer runs only while you are logged in. On a headless machine, `loginctl enable-linger $USER` keeps it running after logout.

On Windows the PowerShell installer also takes flags directly:

```powershell
& "$(npm root -g)\@muggleai\works\scripts\muggle-watch\install-muggle-watch.ps1" -IntervalMinutes 5
```

| Flag | Effect |
| :--- | :----- |
| `-IntervalMinutes <n>` | Tick interval, default 2 |
| `-NoRecovery` | Report dead watchers without resuming their owners |
| `-NoAutoReload` | Never restart sessions onto a new build |
| `-NoRemoteControl` | Report sessions off Remote Control without restarting them |
| `-NoLimitResume` | Report sessions a usage limit cut off without continuing them |
| `-NoMcpRecover` | Report sessions whose Muggle MCP server is gone without restarting them |
| `-NoWait` | Return once the task is registered, before its first tick |
| `-MuggleEntry <path>` | Run a specific `bin\muggle.js` instead of the global install |
| `-Uninstall` | Remove the task; the ledger is kept |

## Capabilities

Each capability has its own preference and runs only on `always`; `ask` and `never` skip it, since a scheduled tick has no one to ask. `muggle init` offers them after the service itself; `/mprefs` or `muggle watch ui` changes them later. Every restart or wake below happens only between turns, only with at least 2 GB free memory, never to a session on the keep-down list, and shares the tick's caps. Each action is a line in `events.jsonl` and a section of `muggle watch status`.

| Capability | Preference | Default | What it does |
| :--- | :--- | :--- | :--- |
| Restore offline sessions | `watchRestoreSessions` | `ask` | Respawns a background session that has ended (done or failed) so its work comes back. Never one you stopped with `claude stop`, one on the keep-down list, one whose working folder is gone, or a Muggle Studio job. 30 minutes to come up, 2 restores a day. |
| Relink Remote Control | `watchRelinkRemoteControl` | `always` | The Remote Control pass above. |
| Align claude.ai titles | `watchAlignTitles` | `ask` | When the title claude.ai shows differs from the session's local name, writes the local name as its title and respawns it; 2 attempts a week. Terminal sessions are listed for `/rename`. |
| Arm open pull requests | `watchArmPullRequests` | `ask` | Arms each open pull request you authored that no slot watches, under the session that opened it (its background job) or first mentions it. Skips `*.stopped` slots and pull requests idle 14 days. One with no owner is a notice, never a guess. |
| Restart reaped work | `watchRestartReapedWork` | `ask` | When the low-memory reaper killed a session's background work and nothing restarted it, waits for 2 GB free and resumes the session once with a prompt to restart that work. |
| Nudge idle sessions | `watchNudgeSessions` | `ask` | Resumes a slacking Claude background session in place with one prompt quoting its recorded next step: twice a day, only for the account signed in now, and not while that account is at a usage limit. After two nudges that changed neither the next step nor a watched pull request's commit, or four in a week without a new commit, it stops and raises one alert. Terminal and Codex sessions are never nudged. |
| Monitor local E2E | `watchMonitorLocalE2e` | `ask` | Reads the run lock and stack ledger: who holds the local E2E slot, since when, running or idle, and who waits. Flags a holder idle past the product's window (2 minutes after a run, 12 for a lease that never ran). Read only: it never releases, steals or signals anything. |

`muggle watch hold <session>` puts a session on the keep-down list; `muggle watch release <session>` takes it off.

## Session health

Each session has the first state that applies:

| State | Meaning |
| :--- | :--- |
| `needs-you` | It waits for an answer or permission, or says it is blocked on you. |
| `at-limit` | Work left, and its last turn ended on a usage limit or its account has a window used up. |
| `working` | A turn is in flight, a background command is running, or it set itself a wake-up. |
| `watching` | It waits on a pull request with a live watcher. |
| `slacking` | Work left and nothing running for 10 minutes, with or without a process. |
| `finished` | It says its work is done, or you parked it. |
| `unknown` | Too little is recorded to judge, as for a Codex session between turns. Nothing acts on it. |

A finished session keeps its process and its memory. `muggle watch park --finished` stops those idle for a day, and `muggle watch park <session>` stops one by name. A session with a turn, a background command, a wake-up, an open pull request or a question for you is refused. History is kept, and the next turn takes the session off the keep-down list.

## Account usage

Codex records its usage in each session's history. Claude Code gives its own only to the status line, so `muggle watch usage-tap on` puts a small script in front of your status line command: it saves what Claude hands the status line, usage included, to `~/.muggle-ai/watch/claude-usage.json`, then runs your command unchanged. That file also names the session, its folder and its history file, and it stays on this machine. `muggle watch usage-tap off` puts your command back; run it before you delete `~/.muggle-ai`. An account is marked near its limit from 85% of any window.

## Isolation

The service runs as you, never elevated, and is held to three folders: the Claude folder (`~/.claude` and `~/.claude.json`, or `CLAUDE_CONFIG_DIR`), the Codex folder (`~/.codex` or `CODEX_HOME`) and `~/.muggle-ai`, plus its own package, read only. `muggle watch audit` prints the roots, the programs, the environment children keep, the last refusals, and how each layer is enforced on this machine.

| Layer | Windows | macOS | Linux, systemd | Linux, cron |
| :--- | :--- | :--- | :--- | :--- |
| Files | code guard | code guard | code guard | code guard |
| Programs and environment | code guard | code guard | code guard | code guard |
| Account | hidden task, your account, limited run level | your launchd agent | your user unit | your crontab |
| Operating system | none | none | `ProtectSystem=strict`, `ProtectHome=read-only` with `ReadWritePaths` for the roots, `NoNewPrivileges`, `PrivateTmp` (not yet verified on a Linux host) | none |

The code guard resolves links, junctions and `..` before it decides, refuses by throwing, and logs a `guard-refused` event. Children start only from an allowlist (`claude`, `gh`, `bash`, and the platform's process-table and notification tools), from `~/.muggle-ai` unless a session's restart needs its own folder, with an environment trimmed to the search path, the homes, and the agents' and `gh`'s own variables. The only network use is `gh` to GitHub and `claude` itself. Windows has no per-folder confinement for an unprivileged task, so there the code guard is the whole file boundary; a restricted token or AppContainer would add an OS layer. The systemd hardening also applies to the Claude processes a tick starts. Outside the guard: the watch lock file, installing the scheduler entry, and the steps after the pass (stack lease reaper, taste capture and collection, watch quality upload).

**Release gate:** the systemd hardening ships on and must pass a tick, a session restart and a PR arm on a Linux host with a systemd user session before the release that carries it.

## Control plane

`muggle watch ui` serves a local page for the service: install and uninstall, the capability switches, sessions with restart and keep-down, pull requests with arm under owner, the local E2E slot every 5 seconds, the isolation audit, and the last 100 events. It binds 127.0.0.1 on a random port and prints the address once; nothing opens unless you pass `--open`, and nothing starts it on its own. The address carries a token made for that start, traded at once for a same-site cookie; every API call repeats it in a header, and a request naming another host or coming from another origin is refused. Uninstall asks on the page, never in a browser dialog. It stops on Ctrl+C, `muggle watch ui --stop`, its own stop button, or after 30 idle minutes. Every action goes through the same code and path guard as the tick and is logged with `source: gui`.

### Fixture mode

`muggle watch ui --fixture` serves the same page, API and service code over sample data, for browser tests. It seeds `<OS temp>/muggle-watch-ui-fixture/home` afresh at every start with the same four sessions, three pull requests, a local E2E holder idle past its window, events and an installed fake scheduler, and points the path guard at that home alone, so it never reads or writes `~/.claude`, `~/.codex` or `~/.muggle-ai`. Programs pass the real allowlist and are answered, never started; install, uninstall, restart, arm and capability switches change only the fixture. The page title, a banner and the `x-muggle-watch-mode: fixture` header on every response name the mode. Loopback, token, host and origin checks are the live ones. `--port` and `--token` (32+ URL-safe characters) fix the address so a recorded test replays; `--open` is refused unless `--allow-open` is also given.

The browser tests live in the Muggle Test project "Muggle Watch control plane fixture (local)", named for this area in [`.muggle-ai/routing.json`](../../.muggle-ai/routing.json). Start the server they expect, then run them:

```sh
muggle watch ui --fixture --port 47817 --token muggle-watch-fixture-e2e-0123456789abcdef
muggle watch ui --fixture --stop
```

## Commands

```sh
muggle watch status            # last snapshot: sessions and their builds, processes, PR watches, coverage, findings
muggle watch sessions          # every session with its health, what needs action first (--all, --json, --dismiss <session>)
muggle watch park <session>    # stop a session you are done with; its history stays (--finished, --dry-run)
muggle watch usage-tap on      # save your Claude usage from the status line (off restores it)
muggle watch tick              # one pass now
muggle watch reload-plugins    # restart every idle session onto the plugins on disk now (--dry-run to preview)
muggle watch install           # schedule the watch or refresh it in place (--uninstall, --no-wait, --from-init-choice)
muggle watch hold <session>    # keep a session down: no capability restarts it
muggle watch release <session> # take it off the keep-down list
muggle watch audit             # roots, programs, confinement per layer, last refusals (--json)
muggle watch ui                 # local control plane on 127.0.0.1 (--open, --stop, --idle-minutes; --fixture for sample data)
muggle watch register --slot <dir>    # opt a slot into recovery
muggle watch unregister --slot <dir>  # keep a slot session-scoped
```
