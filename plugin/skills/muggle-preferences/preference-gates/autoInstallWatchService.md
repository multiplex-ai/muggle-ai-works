# `autoInstallWatchService`

Controls whether Muggle runs Muggle Watch, a per-user scheduled job that every two minutes resumes the owner session of a dead PR watcher, moves idle sessions onto the newest install, and alerts on red CI and stale branches; its other capabilities each have their own `watch*` preference. It runs as the user, never elevated, under Task Scheduler on Windows (a hidden task at the limited run level), launchd on macOS, and a systemd user timer on Linux (cron where there is none), and touches only `~/.claude`, `~/.codex` and `~/.muggle-ai`. Acted on without a prompt by every global install or upgrade (postinstall); the picker fires from `muggle init` and `muggle-upgrade`. Where the job already exists only `never` counts: any other value lets an upgrade refresh it in place, and `never` chosen in `muggle init` removes it, keeping its ledger.

**Picker 1** — header `Muggle Watch`, question `"Run Muggle Watch in the background? It brings back dead PR watchers and moves idle sessions onto the newest install."`
- `Install it` — `Run muggle watch install now, and refresh it on every upgrade.` → `always`
- `Ask me next time` — `Leave it off and ask after the next upgrade.` → `ask`
- `Never` — `Don't run it, and remove it if it is installed; muggle watch install adds it later.` → `never`

**Silent action**
- `always` → `Muggle Watch is installed and refreshed with this upgrade`
- `ask` → `Asking whether to run Muggle Watch`
- `never` → `Leaving Muggle Watch off`
