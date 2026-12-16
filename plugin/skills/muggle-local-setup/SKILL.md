---
name: muggle-local-setup
model: haiku
description: "Run Claude Code and Muggle Studio on a local model sized to this machine: installs Ollama, pulls the model, registers Works, points Studio at it. Use for 'set up a local model for claude code and muggle', 'muggle local setup'. Not for switching model sources."
---

# Muggle Local Setup

> Telemetry first step: see [`_shared/telemetry-emit.md`](../_shared/telemetry-emit.md). Use `skillName: "muggle-local-setup"`.

> Running outside Claude Code (in Codex, for one)? Read [`../_shared/host-tool-equivalents.md`](../_shared/host-tool-equivalents.md) first — it maps the tools and paths this skill names to your host's.

`muggle local setup` takes this machine to Claude Code and Studio both running on one local model. It is not offline: sign-in, test cases and recorded scripts still use Muggle's cloud.

## Steps

1. **Plan.** Run `muggle local setup --dry-run --json`, adding `--model <tag>` or `--base-url <url> --model <name>` only when the user named a model or a team server. Print the plan's `summaryLines` verbatim, one per line.
2. **No model.** When `choice.model` is absent, stop there: the lines already name `--model` and `--base-url`. Never pick a model for the user.
3. **Confirm once.** When any `steps` entry other than `speed` and `claude-code` has `state` `to-run`, ask with `AskUserQuestion` whether to run them, options "Run the setup" and "Not now". Stop on "Not now".
4. **Run.** Run `muggle local setup --yes` with the same flags and the longest timeout the shell allows; a model pull is many gigabytes. Relay every step line and the closing line verbatim. If the call times out, run the same command again: steps already in place are skipped.
5. **Failure.** A failed step names what to fix. Relay it and stop; do not retry around it or work around it by hand.

**Never collect a secret in chat.** Sign-in opens the browser on this machine. A team server that needs an API key takes it at the hidden prompt of `muggle llm-source`, run in the user's own terminal.

**Leave Claude Code's configuration alone.** Never set `ANTHROPIC_BASE_URL` or edit Claude Code's settings: Claude Code runs on the local model only when started with the closing line's `ollama launch claude --model <tag>`.
