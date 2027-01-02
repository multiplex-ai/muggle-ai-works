# Muggle AI Plugin for Claude Code and Codex

Muggle AI ([muggle-ai.com](https://www.muggle-ai.com)) helps you **ship faster to your taste without breaking anything**. We make an acceptance loop that uses your product on your behalf and holds your AI accountable for anything wrong, so you only review finished work. Your taste profile gets applied to every project, agent and platform. Our own team went from **3 to 37 merged pull requests a day** with Muggle Works, our AI agent harness.

The plugin brings that loop into your coding agent and opens the PR with screenshots. Built for flows other tools can't reach: managed test identities with live inboxes (magic links, email OTP and 2FA, verification mail, password resets), an encrypted secret store for login and test credentials, and a test graph that runs prerequisite flows first. Plain-English tests become replayable scripts on localhost or preview URLs.

## Install

```
/plugin install muggleai --marketplace multiplex-ai/muggle-ai-works
```

On Claude Code before 2.1.275, add the marketplace first:

```
/plugin marketplace add multiplex-ai/muggle-ai-works
/plugin install muggleai@muggle-works
```

For Codex:

```
codex plugin marketplace add multiplex-ai/muggle-ai-works
codex plugin add muggle@muggle-works
```

Codex reads `.codex-plugin/plugin.json`, which points it at the same skills, at `.codex-mcp.json` (the MCP server with Codex's tool timeout and environment passthrough), and at `hooks/codex-hooks.json` (generated from `hooks/hooks.json`). Trust the hooks when Codex asks; `/hooks` manages them later.

For npm installs:

```bash
npm install -g @muggleai/works
```

This updates the CLI, configures Cursor MCP (`~/.cursor/mcp.json`), and syncs `muggle-*` skills (plus their short `m*` aliases) into `~/.cursor/skills/`. Claude slash commands remain plugin-managed, so use `/plugin update muggleai@muggle-works` to refresh them.

## Skills

Type `muggle` to discover the full command family.

| Skill | Shorthand | What it does |
|:---|:---|:---|
| `/muggle:muggle` | `/m` | Router and menu for all Muggle Test commands. |
| `/muggle:muggle-do` | `/mdo` | Autonomous dev pipeline: requirements, code, unit tests, E2E acceptance tests, PR. |
| `/muggle:muggle-test` | `/mtest` | Change-driven E2E acceptance router: detects code changes, maps to use cases, runs test generation locally or remotely, publishes to dashboard, opens in browser, posts E2E acceptance results to PR. |
| `/muggle:muggle-test-feature-local` | `/mtestlocal` | Test a feature on localhost with AI-driven browser automation. Offers publish to cloud after each run. |
| `/muggle:muggle-test-prepare` | `/mtestprep` | Verify the dev servers and sibling services a test run needs, and start whatever is missing. |
| `/muggle:muggle-test-import` | `/mimport` | Import existing tests into Muggle Test — from Playwright/Cypress specs, Gherkin feature files, test plan docs, or any test artifact. PRDs go to `/mprd`. |
| `/muggle:muggle-prd-import` | `/mprd` | Import PRD or requirements files (Markdown, text, HTML; PDF and Word converted to text first): Muggle proposes use cases, adds the ones you pick and writes their test cases in one batch, reported with short IDs and links. Re-importing the same file imports nothing new and offers its proposals still waiting. |
| `/muggle:muggle-test-regenerate-missing` | `/mregen` | Bulk-regenerate test scripts for every test case in a project that doesn't currently have an active script. Scans DRAFT + GENERATION_PENDING, confirms the list with the user, and dispatches remote generation workflows for each. |
| `/muggle:muggle-browser-task` | `/mbt` | Perform a real action on a website from plain English — log in and submit the form, create the ticket, refund the charge. |
| `/muggle:muggle-pr-visual-walkthrough` | `/mpr` | Post per-test-case dashboard links, step-by-step screenshots, and a pass/fail summary to a PR. |
| `/muggle:muggle-pr-followup` | `/mprfollowup` | Watch one PR's review thread and dispatch the work to address incoming feedback. |
| `/muggle:muggle-feedback` | `/mfeedback` | Flag a generated action script, or one step in it, as wrong so Muggle can analyze and regenerate affected scripts. |
| `/muggle:muggle-bug-report` | `/mbugreport` | Report a bug in Muggle AI itself to the Muggle team, with harness context you review first; list, check or reply to your reports. |
| `/muggle:muggle-billing` | `/mbilling` | See your personal or an organization's wallet, buy tokens through a checkout link you pay in the browser, and set up, change or turn off auto top-up — each purchase and change confirmed first. |
| `/muggle:muggle-taste-profile` | `/mtaste` | Distill your review comments, E2E feedback and approved requests into a taste profile test runs use as guidance; view, compare, upload or clear it. |
| `/muggle:muggle-preferences` | `/mprefs` | View, set, or reset the preferences that gate Muggle Test behavior. |
| `/muggle:muggle-model-source` | `/mmodel` | Show or switch who supplies the model for local runs: Muggle AI credit, your own Anthropic key, a local or self-hosted model, or your Claude Code. |
| `/muggle:muggle-local-setup` | `/mlocalsetup` | Set up Claude Code and Muggle Studio on a local model chosen for this machine: installs Ollama, pulls the model, registers Works in your coding agents and points Studio at it. |
| `/muggle:muggle-status` | `/mstatus` | Health check for Electron browser test runner, MCP server, and authentication. |
| `/muggle:muggle-repair` | `/mrepair` | Diagnose and fix broken installation automatically. |
| `/muggle:muggle-upgrade` | `/mupgrade` | Update Electron browser test runner and MCP server to latest version. |
| `/muggle:muggle-init` | `/minit` | Run the onboarding walkthrough and save your preferences. |
| `/muggle:muggle-ci-install` | `/mci` | Add the Muggle walkthrough check to GitHub Actions. |
| `/muggle:muggle-login` | `/mlogin` | Sign in to Muggle AI, or switch accounts. |
| `/muggle:muggle-logout` | `/mlogout` | Sign out and clear stored credentials. |
| `/muggle:muggle-run-view` | `/mrun` | View a local run's steps beside the frames they produced. |
| `/muggle:muggle-board` | `/mboard` | Open the Workstream Board: every Claude and OpenAI session's tasks in PRs, specs and milestones, refreshing live. |
| `/muggle:muggle-cleanup` | `/mcleanup` | Remove old browser test runner versions and obsolete skills. |
| `/muggle:muggle-register` | `/mregister` | Create a new Muggle AI account with an email and password, no browser needed, and store its API key. |
| `/muggle:muggle-project-create` | `/mproject` | Create the project for a site (or reuse yours), scan the live site, approve its core flows so their tests get written, and point this repo at it. |

Every skill ships the short alias in the table above. Type `/m` (Claude Code), `m` (Cursor) or `$muggle:m` (Codex) to open the menu, or jump straight to one (e.g. `/mtest`, `$muggle:mtest`). Claude Code namespaces plugin commands, so the aliases resolve as `/muggle:mtest`; mirror them into `~/.claude/commands/` to type `/mtest` bare.

## MCP Tools

The plugin ships an MCP server with 70+ tools for project management, test case generation, browser automation, and reporting. The server starts automatically when the plugin is enabled.

## Hooks

A `SessionStart` hook ensures the Electron browser test runner is downloaded and up to date.

## Requirements

- Claude Code 1.0.33 or later
- Node.js 22+

## Upgrade

```
/plugin update muggleai@muggle-works            # Claude Code
codex plugin marketplace upgrade muggle-works   # Codex
```

## Uninstall

```
/plugin uninstall muggleai@muggle-works   # Claude Code
codex plugin remove muggle@muggle-works   # Codex
```

## Links

- [Muggle AI](https://www.muggle-ai.com)
- [GitHub](https://github.com/multiplex-ai/muggle-ai-works)
## License

Apache 2.0
