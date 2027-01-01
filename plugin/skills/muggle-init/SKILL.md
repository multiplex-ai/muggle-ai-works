---
name: muggle-init
model: haiku
description: "Run the Muggle onboarding walkthrough in the agent: saves first-time preferences and offers the CI check. Use on muggle init. To change one saved setting, use muggle-preferences."
---

# Muggle Init

> Telemetry first step: see [`_shared/telemetry-emit.md`](../_shared/telemetry-emit.md). Use `skillName: "muggle-init"`.

> Tool and command names here are host-neutral: [`../_shared/host-tool-equivalents.md`](../_shared/host-tool-equivalents.md) maps each to Claude Code, Codex and any other host.

`muggle init` prompts in a terminal, which an agent cannot answer. This skill renders the same walkthrough with `--json` and saves the answers with `--apply`.

## Steps

1. Run `muggle init --json` and show `primerHeadline` and `primerBullets`.
2. Ask for the blanket choice with the question tool, one option per `blanketOptions` entry, using its `label` and `description`.
3. On `customize`, ask each group in order:
   - `toggle` — multi-select of its `entries`, pre-selecting `isSelectedByDefault`. Collect the selected keys into `selectedToggleKeys`.
   - `choice` — single-select of its `options`, the `isDefault` one first. Record `choices[<key>] = <value>`.
4. Write the answers to a temp file: `{ "blanket": "<choice>", "selectedToggleKeys": [...], "choices": { ... } }`. The last two fields only apply to `customize`.
5. Run `muggle init --apply <file>`, then delete the file. A non-zero exit prints why; report it and stop.
6. When the output says the repository has no Muggle E2E check in CI yet, offer the `muggle-ci-install` skill. `--apply` never asks this itself.
6.2. **Knowledge base.** Unless the blanket was `skip`, run `muggle brain setup --json`. When `current.rule` is `no-setting`, show `explanation`, then ask `question` with one option per `options` entry, `suggestedChoice` first, and name the places in `evidence`. Show `note` with it. For a place, ask which one, and for a folder ask `editorsQuestion` too; then run the chosen option's `command`, adding `--shared` when others can edit the folder and `--only-me` when not. An option without a `command` changes nothing. When `connect` refuses with a warning that the place is public, show it, and add `--allow-public` only after the user's yes. When it prints a draft map, show it, and add it with `--map` only after the user's yes.
6.5. **Muggle Watch.** Unless the blanket was `skip` or `customize` already asked them, ask the plan's `Muggle Watch` choice (key `autoInstallWatchService`), then — unless the answer was `never` — the `Watch sessions` and `Watch work` toggle groups, each a multi-select pre-selecting `isSelectedByDefault`. Save each answer with `muggle-local-preferences-set`: the service choice as picked, each capability `always` when selected and `ask` when not. Then run `muggle watch install --from-init-choice --no-wait`: `always` installs or refreshes the scheduled job, `never` removes it and keeps its ledger, `ask` leaves the machine as it is. Close with one line: "See and switch them later with `muggle watch ui` or `muggle-preferences`."
7. Unless the blanket was `skip`, run `muggle llm-source --json` and ask its `prompt` with one option per `options` entry, `current.source` first. Apply it with `muggle llm-source --use <source>`; `local-model` also needs `--base-url` and `--model`. An Anthropic key is only accepted at a hidden terminal prompt, so never collect it in chat: for `anthropic-api-key`, tell the user to run `muggle llm-source --use anthropic-api-key` in their own terminal. Close the step with one line: "Change it later with `muggle-model-source`."
8. Report what was saved.

## Preferences

| Preference | Gate |
| :--------- | :--- |
| `autoInstallWatchService` | Step 6.5 — run Muggle Watch as a scheduled job; `never` removes the job and keeps its ledger |
| `watchRestoreSessions` | Step 6.5 — restart offline background sessions, default `ask` (off) |
| `watchRelinkRemoteControl` | Step 6.5 — keep idle sessions on Remote Control, default `always` |
| `watchAlignTitles` | Step 6.5 — make claude.ai titles match local session names, default `ask` (off) |
| `watchArmPullRequests` | Step 6.5 — arm a watcher on every unwatched open PR you authored, default `ask` (off) |
| `watchRestartReapedWork` | Step 6.5 — wake a session to restart work the low-memory reaper killed, default `ask` (off) |
| `watchNudgeSessions` | Step 6.5 — wake a session that stopped with work left, default `ask` (off) |
| `watchMonitorLocalE2e` | Step 6.5 — record who holds the local E2E slot and alert on an idle holder, default `ask` (off) |
