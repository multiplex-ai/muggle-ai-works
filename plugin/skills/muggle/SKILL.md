---
name: muggle
model: haiku
description: "Muggle AI command router and menu: the entry point for any question about what Muggle itself offers. Opens an interactive pick-list of Muggle Test commands and launches the one the user chooses, so it is the right first step whenever someone asks what Muggle can do or what commands, options, features or choices it has; asks to list Muggle's commands, all of them or just those for one area (testing, PRs, scripts, config, checking on things); wants a rundown, overview or walkthrough of Muggle; is new to Muggle or unsure where to start; or types \"muggle\" or \"muggle\" alone. Also use when they name a broad area but are unsure which Muggle command applies and ask to see the options. Invoke it instead of summarizing Muggle's skills yourself - the pick-list turns the answer into the next action. Not for a request that already names one concrete task - that goes straight to the matching muggle skill."
---

# Muggle Test

> Telemetry first step: see [`_shared/telemetry-emit.md`](../_shared/telemetry-emit.md). Use `skillName: "muggle"`.

> Tool and command names here are host-neutral: [`../_shared/host-tool-equivalents.md`](../_shared/host-tool-equivalents.md) maps each to Claude Code, Codex and any other host.

Use this as the top-level Muggle Test command router.

## Preferences

User preferences are injected by the SessionStart hook into a `Muggle Test Preferences` line in session context (key=value pairs). Resolution: shipped defaults → `~/.muggle-ai/preferences.json`. Preferences are user-level and apply to every repo. The line carries every key already resolved, so a key is never absent.

This router skill itself does not gate any decision on a preference — it just routes user intent to a downstream skill. Each downstream skill consults its own preferences. For example, `checkForUpdates` is consulted by `muggle-status` (Check 4), not here.

If the user types "muggle" with no subcommand and you want to surface a contextual hint about the update-check pref, defer to `muggle-status` rather than reimplementing the gate in this router.

## Menu

When user asks for "muggle" with no specific subcommand, use the question tool to present these four options:

- "Test a feature — run E2E acceptance tests locally or remotely" → `muggle-test-feature-local` (local) or `muggle-test` (remote/change-driven)
- "Build something — implement a feature with E2E acceptance tests and a visual PR" → `muggle-do`
- "Health check — verify installation, fix issues, or upgrade" → `muggle-status` (then `muggle-repair` if issues found, `muggle-upgrade` if out of date)
- "Create an account — register a new Muggle AI account" → `muggle-register`

## Routing

If the user intent clearly matches one command, route directly — no menu needed:

- status/health/check → `muggle-status`
- repair/fix/install broken → `muggle-repair`
- upgrade/update latest → `muggle-upgrade`
- onboarding/muggle init → `muggle-init`
- require E2E in CI/add the walkthrough check/muggle ci-install → `muggle-ci-install`
- log in/sign in/switch account → `muggle-login`
- log out/sign out → `muggle-logout`
- view a local run/muggle run-view → `muggle-run-view`
- where do my sessions stand/which tasks need me/workstream board/muggle board → `muggle-board`
- remove old runner versions/free disk space/muggle cleanup → `muggle-cleanup`
- create an account/register/sign up for muggle → `muggle-register`
- set up muggle for my site/create a muggle project/start a new project/scan my site for tests → `muggle-project-create`
- import my PRD/upload this spec/turn this PRD or requirements doc into tests → `muggle-prd-import`
- import Playwright, Cypress or Gherkin tests/migrate existing tests into muggle → `muggle-test-import`
- test my changes/acceptance test my work/test before push/post E2E acceptance results to PR/test on staging/test on preview → `muggle-test`
- test localhost/validate single feature/test a feature → `muggle-test-feature-local`
- test my iOS app/iPhone app/simulator build/upload an iOS build → `muggle-test` (Mode C)
- build/implement from request/end-to-end → `muggle-do`
- post results to PR/attach walkthrough/visual evidence on PR → `muggle-pr-visual-walkthrough`
- watch my PR for reviews/follow up on PR reviews/babysit PR review thread → `muggle-pr-followup`
- give feedback on a run/the test was wrong/step N didn't work/show my feedback/delete feedback → `muggle-feedback`
- report a bug in muggle/muggle itself is broken/my bug reports/status of BUG-NNNN → `muggle-bug-report`
- check my balance/buy tokens/top up/out of tokens/auto top-up → `muggle-billing`
- my taste profile/what muggle learned about my preferences/clear my taste → `muggle-taste-profile`
- set up a local model from scratch/install Ollama for muggle/run Claude Code and muggle on my GPU/muggle local setup → `muggle-local-setup`
- model source/use a local model/Ollama/my Claude subscription/my own Anthropic key/which model → `muggle-model-source`

If intent is ambiguous, use the question tool with the most likely options rather than asking the user to type a clarification.
