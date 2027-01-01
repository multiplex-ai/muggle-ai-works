# Muggle Works

Muggle AI ([muggle-ai.com](https://www.muggle-ai.com)) helps you **ship faster to your taste without breaking anything**. We make an acceptance loop that uses your product on your behalf and holds your AI accountable for anything wrong, so you only review finished work. Your taste profile gets applied to every project, agent and platform. Our own team went from **3 to 37 merged pull requests a day** with Muggle Works, our AI agent harness.

[![npm](https://img.shields.io/npm/v/@muggleai/works.svg)](https://www.npmjs.com/package/@muggleai/works)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D22-brightgreen.svg)](https://nodejs.org)
[![MCP tools](https://img.shields.io/badge/MCP%20tools-183-blue.svg)](#mcp-tool-reference)
[![Glama](https://img.shields.io/badge/Glama-MCP%20server-blue.svg)](https://glama.ai/mcp/servers/multiplex-ai/muggle-ai-works)

Works in Claude Code, Codex, Cursor, Gemini CLI, GitHub Copilot, Windsurf, Kiro, JetBrains Junie, OpenCode, Cline, Factory, Augment, Qwen Code, Kimi Code, Codewhale, Mistral Vibe, xAI Grok Build, and any MCP client. Powered by [Muggle AI](https://www.muggle-ai.com).

AI agents: read [AGENTS.md](AGENTS.md) or [llms.txt](llms.txt).

## Install

Pick your client. Every path needs Node 22+.

### Claude Code

```bash
claude plugin marketplace add multiplex-ai/muggle-ai-works
claude plugin install muggleai@muggle-works
```

Installs the skills, MCP tools, browser runner, and guardrail hooks. Skills appear as `/muggle:<skill>`.

<details>
<summary>Install from inside a Claude Code session</summary>

```
/plugin marketplace add multiplex-ai/muggle-ai-works
/plugin install muggleai@muggle-works
```

The marketplace is `muggle-works`, its entry is `muggleai`, and the installed plugin is named `muggle`.

</details>

### OpenAI Codex

```bash
codex plugin marketplace add multiplex-ai/muggle-ai-works
codex plugin add muggle@muggle-works
```

Restart Codex and trust the plugin's hooks when it asks (or later, in `/hooks`). Skills run as `$muggle:<skill>`, such as `$muggle:muggle-do`, or pick one from `/skills`. See [Codex](#codex) for what differs.

### Cursor

```bash
npm install -g @muggleai/works
```

Writes `~/.cursor/mcp.json`, syncs the `muggle-*` skills and their short aliases into `~/.cursor/skills/`, and downloads the browser runner. Restart Cursor.

MCP tools only, no skills: [![Add to Cursor](https://cursor.com/deeplink/mcp-install-dark.svg)](https://cursor.com/en/install-mcp?name=muggle&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsIkBtdWdnbGVhaS93b3JrcyIsInNlcnZlIl19)

### Gemini CLI

```bash
gemini extensions install https://github.com/multiplex-ai/muggle-ai-works
```

Adds the MCP tools and loads [AGENTS.md](AGENTS.md) as context. Restart Gemini CLI.

### Every other harness

```bash
npm install -g @muggleai/works
```

The install registers Works in every supported harness it finds on your machine — GitHub Copilot (VS Code and CLI), Windsurf, Gemini CLI, Kiro, JetBrains Junie, Factory, Augment, OpenCode, Cline, Claude Desktop, Qwen Code, Kimi Code CLI, Codewhale, Mistral Vibe, xAI Grok Build — and keeps every other server in their configs. Restart the harness.

```bash
muggle host list                    # every supported harness, what it gets, and which are installed here
muggle host install --host kiro     # add one you installed later
muggle host uninstall --host kiro   # remove Works' entry, nothing else
muggle host print                   # the config and AGENTS.md block for any other MCP client
```

Harnesses that load no skill files still get every workflow: the MCP server serves the skills as prompts and through the `muggle-local-skill-get` tool.

**VS Code without npm** — one click adds the MCP tools: [![Install in VS Code](https://img.shields.io/badge/VS_Code-Install_MCP_server-0098FF?logo=visualstudiocode&logoColor=white)](https://insiders.vscode.dev/redirect/mcp/install?name=muggle&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22%40muggleai%2Fworks%22%2C%22serve%22%5D%7D)

## Local model

```bash
muggle local setup
```

Takes this machine to Claude Code and Muggle Studio both running on one local model chosen for it. It prints a plan first (the model, its size on disk, the disk space left, and each step not yet in place) and asks once before it installs anything:

1. Reads the GPU, memory and disk space, and picks the model Muggle measured for that hardware: `qwen3.8:27b` on an NVIDIA GPU with 24 GB or more, where it passed 27 of 47 test cases against Opus 5.5's 33. Apple Silicon with 64 GB or more gets the same model, labelled not measured. Every machine class, its model and the measurements behind it: [docs/local-model-recommendations.md](docs/local-model-recommendations.md).
2. Installs Ollama through the platform's own installer (`winget`, `brew`, or Ollama's install script) and pulls the model, with its context sized to stay fully on the GPU.
3. Checks the model generates at least 60 tokens a second, and stops before Studio or Claude Code use it when it does not.
4. Registers Works in your coding agents and signs you in.
5. Points Studio at the model, after checking it reads an image.
6. Proves Claude Code answers through it. Claude Code's own settings stay as they are: open it on the local model with `ollama launch claude --model muggle-qwen3.8-27b`.

Run it again any time; steps already in place are skipped. `--dry-run` prints only the plan, `--model <tag>` runs another Ollama model, and `--base-url <url> --model <name>` points Studio at a team server. In an agent: `/mlocalsetup`.

**Stays on your machine:** the browser Studio drives, and every model call a test step makes, which goes only to the model you set up. On a model you supply, prompts and replies are not uploaded to Muggle.

**Still reaches Muggle's cloud:** sign-in; projects, test cases and the scripts generation records; run results when you publish them; telemetry; Muggle's hosted inbox, phone and captcha services when a test uses them. The site under test is reached as always. This is the most local setup Works offers, not an offline one.

---

## Quick start

In your agent:

```
/minit                                     # Save preferences; optionally add the PR walkthrough check
/mtest                                     # Test your current change in a real browser
/mdo "Add a logout button to the header"   # Build it, test it, open the PR
```

The first command that needs an account opens a browser sign-in. In Codex, write `$muggle:` in place of `/` (`$muggle:mtest`). From a terminal: `muggle init`, `muggle login`.

Not working? `/mstatus` checks the install, `/mrepair` fixes it.

<details>
<summary>What a <code>/mdo</code> run prints</summary>

```
PRE-FLIGHT    → repo: frontend · branch: users/me/logout-button · target: localhost:3000
REQUIREMENTS  → Goal: logout button in header. AC: visible, ends session, redirects to /login.
DESIGN        → trivial — requirements.md is the spec
BUILD         → src/components/Header.tsx, src/hooks/useLogout.ts (+ unit tests)
IMPACT        → affects "User Login" and "Session" flows
UNIT TESTS    → 12/12 pass
PULL REQUEST  → #42 opened
ACCEPTANCE    → 3/3 test cases pass · runId a1b2c3 · 14 screenshots
WALKTHROUGH   → posted on #42
WATCHER       → armed on #42
```

</details>

---

## Commands

Every command is a skill with a short alias; both spellings work. In Codex, use `$muggle:<alias>`, such as `$muggle:mdo`.

| Command | Alias | What it does |
| :------ | :---- | :----------- |
| `/muggle:muggle-test` | `/mtest` | Change-driven acceptance testing on your diff, PR, or branch |
| `/muggle:muggle-do` | `/mdo` | The full cycle: request → pull request |
| `/muggle:muggle-test-feature-local` | `/mtestlocal` | Test one named flow against localhost |
| `/muggle:muggle-browser-task` | `/mbt` | Perform a real action on a website from plain English |
| `/muggle:muggle-pr-visual-walkthrough` | `/mpr` | Post screenshots and a pass/fail summary to a PR |
| `/muggle:muggle-pr-followup` | `/mprfollowup` | Watch a PR's reviews, CI, and base drift |
| `/muggle:muggle-status` | `/mstatus` | Health check: runner, MCP server, auth |
| `/muggle:muggle-repair` | `/mrepair` | Diagnose and fix a broken install |

<details>
<summary>All other commands</summary>

| Command | Alias | What it does |
| :------ | :---- | :----------- |
| `/muggle:muggle` | `/m` | Command router and menu |
| `/muggle:muggle-test-prepare` | `/mtestprep` | Verify and start the dev servers a run needs |
| `/muggle:muggle-test-import` | `/mimport` | Import Playwright, Cypress, or Gherkin tests |
| `/muggle:muggle-prd-import` | `/mprd` | Import a PRD or requirements doc: pick the use cases it proposes, get their test cases |
| `/muggle:muggle-test-regenerate-missing` | `/mregen` | Bulk-regenerate scripts for cases that have none |
| `/muggle:muggle-feedback` | `/mfeedback` | Flag a generated script or step as wrong |
| `/muggle:muggle-bug-report` | `/mbugreport` | Report a bug in Muggle AI and follow the ticket |
| `/muggle:muggle-billing` | `/mbilling` | See a wallet, buy tokens, manage auto top-up |
| `/muggle:muggle-taste-profile` | `/mtaste` | Build, view, compare, upload, or clear your taste profile |
| `/muggle:muggle-preferences` | `/mprefs` | View, set, or reset preferences |
| `/muggle:muggle-model-source` | `/mmodel` | Show or switch who supplies the model for local runs |
| `/muggle:muggle-local-setup` | `/mlocalsetup` | Set up Claude Code and Studio on a local model |
| `/muggle:muggle-upgrade` | `/mupgrade` | Update to the latest version |
| `/muggle:muggle-init` | `/minit` | Run the onboarding walkthrough |
| `/muggle:muggle-ci-install` | `/mci` | Add the walkthrough check to GitHub Actions |
| `/muggle:muggle-login` | `/mlogin` | Sign in, or switch accounts |
| `/muggle:muggle-logout` | `/mlogout` | Sign out |
| `/muggle:muggle-run-view` | `/mrun` | View a local run's steps and frames |
| `/muggle:muggle-cleanup` | `/mcleanup` | Remove old runner versions |
| `/muggle:muggle-register` | `/mregister` | Create a new account from the terminal |
| `/muggle:muggle-project-create` | `/mproject` | Start a project for a site: scan it and approve its core flows |

</details>

---

## Highlights

- **Know the change works before you merge.** A real browser runs the user flows your diff touches; no Playwright or Cypress code to write.
- **Proof on the PR.** Each run posts a step-by-step screenshot walkthrough; the walkthrough check fails until it does.
- **Logins and emailed codes just work.** Every test profile owns a live inbox: magic links, OTPs, email 2FA, and password resets need no mail stub.
- **Tests that stay.** Describe a flow in plain English once; it replays as a regression test on every later change.
- **Request to merge-ready PR.** `/mdo` designs, builds, unit-tests, opens the PR, and runs browser acceptance, then handles reviews, red CI, and stale branches while your session is open.
- **Fits your stack.** Claude Code, Codex, Cursor, or any MCP client; GitHub or GitLab, self-hosted included.

**Write code for a living?** It's the discipline you'd apply every time if you had the patience. **Vibe-coding?** You see the feature clicked through like a user, with screenshots, and failures explained in plain English.
---

## Benchmark

The browser agent behind every run completes **83.0%** of [WebVoyager](https://arxiv.org/abs/2401.13919): 524 of 631 scored tasks across 15 live websites.

![WebVoyager completion on the same 86 tasks: 47.7% in September 2026, 66.3% in November 2026, 82.6% in December 2026](assets/benchmark/webvoyager-progress.svg)

<details>
<summary>Method, per-site results, and caveats</summary>

![WebVoyager completion by site, November 2026 versus December 2026, on the 627 tasks scored in both runs](assets/benchmark/webvoyager-by-site.svg)

| Measure | Value |
| :--- | :--- |
| Tasks | All 643 WebVoyager tasks, run against the live sites, with no site-specific tuning |
| Judging | WebVoyager's protocol: a vision model (Claude Opus 5) reads the task, the agent's screenshots and its final answer |
| Step limit | 80 actions per task, the same limit a Muggle test run uses; the November run was capped at 15 |
| Dates | 63 tasks name travel dates that have passed; each was moved to its next occurrence |
| Excluded | 12 of 643: 11 where Hugging Face refused automated access, 1 run that stopped on an internal error |
| Run-to-run spread | About 2 to 3 points, because live sites change between runs |

Each chart compares runs on identical tasks. The November-to-December gain combines agent fixes (recovering from a crashed page, custom date pickers, consent dialogs served from another site) with the higher step limit: 60 of the December passes took more than 15 steps. Published WebVoyager scores from other agents use different judges, task subsets and step limits, so they are not shown here. Scoring a site's generic error page in place of results as blocked rather than failed puts the December run at 85.6% (527 of 616): 15 more tasks drop out as site refusals, 14 of them on Google Flights, and 3 failures are rescored as passes.

</details>
---

## Troubleshooting

**`unauthorized_client` during login** — the MCP server is pointed at one environment and you're authenticating against another. Fix `MUGGLE_MCP_PROMPT_SERVICE_TARGET` and restart the client.

**Browser runner not found**

```bash
muggle setup --force
muggle doctor
```

**Authentication keeps expiring**

```bash
muggle logout
rm ~/.muggle-ai/oauth-session*.json ~/.muggle-ai/api-key.json
muggle login
```

---

## Client support

| Client | MCP tools | Skills | Guardrail hooks |
| :----- | :-------- | :----- | :-------------- |
| **Claude Code** | Yes | Yes — slash commands | Yes |
| **Codex** | Yes | Yes — `$muggle:<skill>` | Yes, once trusted |
| **Cursor** | Yes, auto-configured | Synced to `~/.cursor/skills/` | Advisory |
| **Every harness in `muggle host list`** | Yes, auto-configured | Served by the MCP server — prompts and `muggle-local-skill-get` | No — the walkthrough CI check still gates PRs |
| **Any other MCP client** | Yes, via `muggle host print` | Served by the MCP server | No |

Slash commands are plugin-managed; update them with `/plugin update muggleai@muggle-works` (Claude Code) or `codex plugin marketplace upgrade muggle-works` (Codex).

### Codex

The Codex plugin ships the same skills, MCP server, and hooks as the Claude Code one, with what Codex needs written in rather than left to defaults:

- **Long local runs.** Codex cancels an MCP call after 60 seconds unless told otherwise, and a local browser run takes minutes. The plugin's server allows 30 minutes per call and two minutes to start.
- **Your environment.** Codex starts MCP servers with only `HOME`, `PATH` and the locale. The plugin forwards what the server reads — `MUGGLE_MCP_PROMPT_SERVICE_TARGET`, the `AUTH0_*` and service-URL overrides, `HTTPS_PROXY`/`NO_PROXY`, and on Linux the display variables the browser runner needs.
- **Claude Code tools in the skills.** Codex has no `AskUserQuestion`, `Skill` tool, or background monitor. Each skill points at [`_shared/host-tool-equivalents.md`](plugin/skills/_shared/host-tool-equivalents.md), which maps them to Codex, and the session-start hook names it too.
- **PR watching.** Codex cannot wake a session when a reviewer comments, so `$muggle:muggle-pr-followup` handles what is outstanding each time you run it rather than watching in the background.
- **Sandbox.** Codex's default sandbox blocks the network and writes outside the workspace, so `gh`/`glab` and state under `~/.muggle-ai/` ask for approval. To stop the prompts, allow both in `~/.codex/config.toml`:

  ```toml
  [sandbox_workspace_write]
  network_access = true
  writable_roots = ["/absolute/path/to/home/.muggle-ai"]
  ```
- **Headless runs.** `codex exec` cannot ask you anything. It refuses every muggle MCP call ("requires approval, but approval policy is never"), and it runs only hooks you have already trusted. Trust the hooks once in the TUI (`/hooks`), and approve the muggle tools in `~/.codex/config.toml`:

  ```toml
  [plugins."muggle@muggle-works".mcp_servers.muggle]
  default_tools_approval_mode = "approve"
  ```

  `--dangerously-bypass-hook-trust` skips the trust step for one run. It is meant for automation that already vets hook sources.

Registering only the MCP server, without the plugin? Keep the timeout, or local runs are cut off at a minute:

```toml
[mcp_servers.muggle]
command = "muggle"
args = ["serve"]
tool_timeout_sec = 1800
startup_timeout_sec = 120
env_vars = ["MUGGLE_MCP_PROMPT_SERVICE_TARGET"]
```

`muggle doctor` checks whichever of the two you set up.

### xAI Grok Build

`npm install -g @muggleai/works` registers Works in Grok Build when it finds `~/.grok` (or `$GROK_HOME`); `muggle host install --host grok-build` adds it later. The entry is one table in `~/.grok/config.toml`, and every other server and setting in the file stays as it was:

```toml
[mcp_servers.muggle]
command = "muggle"
args = ["serve"]
env = { MUGGLE_MCP_HOST = "grok-build" }
```

Paste it by hand if `muggle host list` does not list Grok Build yet. Confirm Grok Build loads it:

```bash
grok mcp list            # muggle: muggle serve
grok mcp doctor muggle   # handshake OK, every Works tool discovered
```

- **Skills.** Grok Build loads no Works skill files; the agent opens each skill through the `muggle-local-skill-get` tool. Ask for it by name: "Use muggle-test to test my changes".
- **Guardrails.** Grok Build runs no Works hooks. The pull-request walkthrough check still gates every PR in CI.
- **Long local runs.** Grok Build allows 6,000 seconds per MCP call by default, so local browser runs finish without a timeout override.
- **PR watching.** Run `muggle-pr-followup` to handle what is outstanding on a PR; it does not wake Grok Build in the background.

`muggle host uninstall --host grok-build` removes the table and nothing else.

---

## Configuration

**Environment targeting.** Set `MUGGLE_MCP_PROMPT_SERVICE_TARGET` (`production`, `staging`, or `dev`) in the MCP server's `env` block — in Codex, export it in your shell; the plugin forwards it. Mismatching it against the account you log in with is the usual cause of `unauthorized_client`.

**Headless sign-in.** An agent with no GUI (CI, a sandbox, a background job) signs in with an API key instead of the device-code login. Create a key once from a signed-in session with `muggle-remote-auth-api-key-create`. Then either set `MUGGLE_API_KEY` in the agent's environment, which wins over every stored credential, or store the key with `printf '%s' "$KEY" | muggle login --api-key-stdin`, which verifies it first. `muggle status` and `muggle-remote-auth-status` then report the agent as signed in, with `credentialSource` `api-key-env` or `api-key-file`, and skills never start a browser login for it. Cloud workflows and local browser runs both run with the key alone; a local run belongs to the key's owner. Under Codex, add `MUGGLE_API_KEY` to a hand-written config's `env_vars`; the plugin already forwards it.

**Multi-repo cycles.** Name several repos in one `/muggle-do` request. Pre-flight decides whether they ship as a wave — one PR per repo, one E2E run against the combined stack, the same result posted to every PR — or as independent changes.

**Preferences.** `/mprefs` (or `muggle init`) controls the gates — whether to use a worktree, rebase onto the base branch, run acceptance tests every cycle, open the PR automatically, and arm the watcher. Each gate takes `always`, `ask`, or `never`.

**Muggle Brain.** Connect your own knowledge base, and agents read your past decisions before they build. `muggle init` or `muggle brain setup` asks where it is: a folder, synced ones included, or a Git repository. `/muggle-do` then looks up related decisions, files each design there for you to approve, and records what you approved once the change ships. Muggle AI hosts no copy. While it is private, a hook refuses any push, pull request or comment that would name, link or quote it where others can read it; `muggle brain check` runs the same check by hand. The idea and a recommended layout: [What Is a Muggle Brain?](https://www.muggle-ai.com/docs/concepts/muggle-brain)

**Muggle Watch.** `muggle init` asks whether to install the standing watch and which of its capabilities to switch on (`watch*` preferences: restore offline sessions, relink Remote Control, align claude.ai titles, arm open pull requests, restart reaped work, monitor local E2E). It restarts only idle sessions with 2 GB free and touches only `~/.claude`, `~/.codex` and `~/.muggle-ai`; see [scripts/muggle-watch/README.md](scripts/muggle-watch/README.md) for what is enforced where.

**Chat capture.** Off until `tasteChatCapture` is `always`. Muggle Watch then records your product, writing and way-of-working choices from Claude Code chat in the local taste journal: only what you type or pick from the opt-in on, screened for secrets and personal data, read by a small model on your own agent allowance, and not uploaded unless `tasteChatUpload` is `always`, which sends the chat-derived preferences with your taste profile through the same screen (way-of-working ones never leave the machine). `/mtaste` shows what was captured, turns capture off and deletes it.

**Review comment collection.** Off until `tasteReviewCollection` is `always`. Muggle Watch then records the review comments you write on pull and merge requests, in repositories you used a coding agent in on this machine, the last 12 months and then new ones, through your own `gh` or `glab` sign-in and read-only. Only your own words are kept: comments an agent or tool posted, or whose authorship is in doubt, are left out. Short screened excerpts leave the machine only if you upload your taste profile. `/mtaste` shows what was collected, turns it off and deletes it.

When installed as a Claude Code plugin, MCP configuration ships with the plugin (`plugin/.mcp.json`; Codex reads `plugin/.codex-mcp.json`) — there is nothing to copy by hand.

---

## GitHub and GitLab

The harness resolves one provider token — `github` or `gitlab` — from the URL you passed or the `origin` remote, then picks the matching recipe set. GitHub goes through `gh`, GitLab through `glab`. Self-hosted GitLab resolves by matching the remote host against `glab`'s configured host, so `git.acme.com` works without configuration.

| Capability | GitHub | GitLab |
| :--------- | :----- | :----- |
| Open and update the change | Pull request | Merge request |
| Read review feedback | Review threads + line comments | Discussions + notes |
| Reply per comment, resolve threads | Yes | Yes |
| Read CI status and re-enter on red | Actions | Pipelines |
| Rebase onto a drifted base | Yes | Yes |
| Signed commits | Yes | Yes |

Nested GitLab namespaces of any depth are handled — the project path is everything before the `/-/` segment, never assumed to be two levels.

### The pull-request walkthrough check

When a PR is opened from a session running this plugin, Muggle reserves a comment for the acceptance walkthrough and holds the turn open until it's settled. The comment moves through three stages, edited in place: **waiting for the E2E feasibility check**; then **E2E running — waiting for the report** or **E2E not feasible** with the reason; then the E2E report. A PR that changes only docs, tests, lint/format config, or CI config opens straight at its reason. A session that ends without a run or a reason leaves the comment at the stage it reached, and the check stays unsettled.

A PR opened any other way — the web UI, a teammate without the plugin — never passes through that session, so the same check also runs in GitHub Actions. It fails while the comment is still empty, and whenever the walkthrough reports a failed or inconclusive test case — unless every failure is verified to fail on the base branch too, in which case the check is neutral and lists them. The check's summary names each one with its failing step and a link to the run. While a new E2E run is underway on the PR, the check stays in progress until that run's walkthrough replaces the previous one. When the Muggle PR watcher sees it red, it repairs the cases, re-runs the whole suite, and re-settles the comment.

The `autoInstallCiWorkflow` preference, chosen during `muggle init`, decides whether Muggle adds the workflow itself: `always` installs it in the repository `muggle init` runs in and in any repository `/muggle-do` opens a PR from, `ask` (the default) asks first, `never` leaves CI alone. To add it to a repository by hand:

```bash
muggle ci-install
```

That writes `.github/workflows/muggle-walkthrough.yml`. Run again later, it replaces a copy an earlier release wrote with the current one, and leaves a copy you edited alone unless you pass `--force`; `muggle init` and `/muggle-do` do the same refresh on their own unless `autoInstallCiWorkflow` is `never`. To add it by hand instead:

<!-- muggle:ci-workflow-snippet -->
```yaml
name: muggle-walkthrough

on:
  pull_request:
    types: [opened, synchronize, reopened, ready_for_review]
  issue_comment:
    types: [created, edited]

permissions:
  contents: read
  checks: write
  pull-requests: write

concurrency:
  group: muggle-walkthrough-${{ github.event.pull_request.number || github.event.issue.number }}
  cancel-in-progress: false

jobs:
  walkthrough-comment:
    if: github.event_name == 'pull_request' || github.event.issue.pull_request
    runs-on: ubuntu-latest
    steps:
      - name: Check the walkthrough comment
        env:
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
        run: npx -y -p @muggleai/works muggle pr-walkthrough-check --check-run
```
<!-- /muggle:ci-workflow-snippet -->

Four things worth knowing:

- The verdict is published as a check run against the pull request's head commit, not as this job's own status. An `issue_comment` run executes against the default branch, and only a head-commit check reaches the pull request from there — which is what lets settling the comment turn the check green without a new push.
- GitHub reads the `issue_comment` trigger from the **default branch's** copy of the workflow, so comment-driven re-runs start working only once it is merged.
- Runs for one pull request queue rather than cancel. Settling the comment starts a run while the one checking the push may still be going, and cancelling that run would leave a cancelled job on the pull request — red beside a green check. An installed copy that still says `cancel-in-progress: true` shows exactly that; `muggle ci-install` updates it.
- On a pull request from a fork, `GITHUB_TOKEN` is read-only and the check run cannot be published. The command fails open and reports nothing rather than blocking the pull request.

---

## The cycle

| # | Stage | What it does | Evidence it leaves |
| :- | :---- | :----------- | :----------------- |
| 1 | Pre-flight | Detects repo, branch, dev server, project, credentials; takes your saved defaults and asks nothing — open decisions go on the PR as comments | `state.md` |
| 2 | Requirements | Freezes goal and acceptance criteria before a line is written | `requirements.md` |
| 2.5 | Design | Opens a `[DESIGN]` PR with the spec — merging it approves the design and starts the build; no code before it. Skipped when you supply the spec or the change is trivial | Design PR |
| 3 | Build | Builds the approved design through a plan → subagent build, then commits (signed) | Conventional commits |
| 4 | Impact analysis | Maps the diff to the user flows it can break | Affected-flow list |
| 5 | Unit tests | Runs the suite authored in stage 3 | Exit code |
| 5.5 | Pull request | Opens the PR/MR before the browser run, its walkthrough check red until stage 7 | PR URL |
| 6 | Acceptance | Drives a real browser through the affected flows, its progress showing on the PR | Verdict + `runId` + per-step screenshots |
| 7 | Walkthrough | Settles the PR's walkthrough comment with the run's evidence | Walkthrough comment |
| 7.5 | Repair | Investigates and fixes acceptance failures, up to 3 iterations | Repair log |
| 8 | Watcher | Polls reviews, CI, and base-branch drift; re-enters the cycle on each | `followup.log` |

Stage 5.5 refuses to open the PR until build and unit tests meet the Definition of Done, and stage 7 refuses to settle its walkthrough without an E2E verdict. Stage 8 arms once stage 7.5 finishes: failures it could not repair stay on the PR, retitled `[E2E FAILING]` with a decision comment, and the watcher resumes the cycle when you answer it.

---

## CLI reference

```bash
# Server
muggle serve                  # Start the MCP server with all tools
muggle serve --e2e            # Cloud tools only (muggle-remote-*)
muggle serve --local          # Local tools only (muggle-local-*)

# Setup and diagnostics
muggle init [--json | --apply <file>]  # Guided setup; saves preferences, offers the CI check
muggle llm-source [--show]    # Who supplies the model for local runs: Muggle AI credit, your Anthropic key, a local model, or your Claude Code (in an agent: /mmodel)
muggle llm-source --use <source> [--base-url <url> --model <name>]  # Set it without prompting
muggle local setup [--dry-run] [--yes] [--json] [--model <tag>] [--base-url <url>]  # Claude Code and Studio on a local model chosen for this machine (in an agent: /mlocalsetup)
muggle setup [--force]        # Download or update the browser runner
muggle upgrade [--check | --version <v>] [--force]  # Update the runner (or install a given one), then @muggleai/works on its release lane
muggle versions               # List installed runner versions, with each one's run data
muggle cleanup [--dry-run] [--all] [--keep-run-days <days>] [--skills]  # Remove old versions on every release lane, run data older than 7 days, obsolete skills
muggle doctor                 # Diagnose installation problems

# Local generation
muggle scan --project-id <id> --url <siteUrl> [--local] [--max-candidates <n>] [--json]  # Scan a site for use-case candidates (never approves them)
muggle generate --local --project-id <id> --test-case-id <id> [--light] [--show-ui] [--json]  # Generate one cloud test case's script in the local runner and upload the run

# Inspecting runs
muggle run-view [runId]       # A run's steps beside the frames they produced (newest run by default)
muggle run-view --html [--out-dir <dir>]  # Render those frames as a self-contained page
muggle run-view --open        # Render it and open it in the browser
muggle checkout-freshness [--base <branch>] [--no-fetch]  # Fetch the base and check this checkout is built on its latest commit

# Authentication
muggle login [--key-name <name>] [--key-expiry 30d|90d|1y|never]
muggle login --api-key-stdin  # Sign in with an existing API key piped on stdin; no browser
muggle login --api-key <key>  # The same, with the key in argv (visible in the process list)
muggle logout
muggle status                 # Shows the credential source: api-key-env, api-key-file or oauth-session

# Secrets
muggle secret enter --project <id> --purpose <text> --field <name>=<description>[:masked] ...  # Type API keys, tokens or passwords into a local form; they go to the project's secrets
muggle secret enter --destination safe --purpose <text> --field <name>=<description>[:masked][:file] ...  # Or keep them encrypted on this machine, as safe:<name>
muggle secret safe list       # The local safe's entries by name; values are never shown
muggle secret safe remove <name>  # Remove one entry

# Pricing
muggle pricing [--json]       # Plans, token price, token packages and advanced feature price from the live catalog

# Pull requests
muggle ci-install [--force]   # Add or update the walkthrough check in GitHub Actions
muggle pr-walkthrough-check [--pr <n>] [--check-run]  # Verify a PR's walkthrough comment is settled
muggle build-pr-section [--base <branch>]  # Render a PR evidence block from a report on stdin
muggle e2e-plan [--pr <url>]  # Post the test cases a local run is about to execute (JSON on stdin) to the walkthrough

# Shared local services, between agents in different checkouts
muggle stack claim --need <port>=<run-dir>[@sha] ... [--label <name>] [--wait <seconds>]  # Claim the ports this checkout's E2E run needs
muggle stack check [--port <port>]     # Confirm the stack still serves this checkout's claim
muggle stack release                   # Give up the lease and place in line
muggle stack status                    # Every lease, the line, and tracked services

# Your knowledge base (Muggle Brain)
muggle brain setup [--json]            # Choose where project knowledge is kept
muggle brain connect <folder|git-url> [--this-repo] [--create] [--shared | --only-me]  # Save it without the questions; --none uses none
muggle brain resolve [--json]          # The knowledge base for this repository, and which rule chose it
muggle brain find <words...>           # Search it
muggle brain read <doc>                # Print one document
muggle brain propose --list            # Decisions waiting for your approval
muggle brain record --approved <id>    # Write one you approved
muggle brain check --push              # Would this push give a private knowledge base away?
muggle brain check --repo <owner/repo> [--text <file>]  # Who can see a repository, or whether a text is safe to post there

# Session and PR-watcher supervision
muggle watch install [--uninstall]     # Schedule the watch with the OS scheduler; --uninstall disables it, keeping the ledger
muggle watch tick                      # Run one watch pass
muggle watch status                    # Last pass: sessions, processes, PR watches, findings
muggle watch sessions [--all] [--json]  # Every session with its health, what needs action first; --dismiss <session> hides one
muggle watch park <session> | --finished  # Stop sessions you are done with to free memory, keeping their history
muggle watch usage-tap on|off          # Save your Claude usage from the status line, so the watch sees a limit coming
muggle watch reload-plugins [--dry-run]  # Reload plugins across active Claude sessions
muggle watch register --slot <dir>     # Opt a PR-watch slot into out-of-session recovery
muggle watch unregister --slot <dir>   # Withdraw it
muggle watch hold|release <session>    # Keep a session down, or let the watch restart it again
muggle watch audit                     # Folders and programs the watch may use, and how each is enforced
muggle watch ui [--open] [--fixture]    # Local control plane on 127.0.0.1; --fixture serves sample data for browser tests
muggle decision post --slot <dir> --repo <owner/repo> --pr <n> --id <id> --question <text> --option <text> ... --blocks <directive> [--default <n>]  # Ask the user on the PR
muggle decision read --slot <dir> --repo <owner/repo> --pr <n> [--id <id>]  # Read the answers

muggle --version
muggle --help
```

---

## MCP tool reference

183 tools across authentication, projects, project access, use cases, test cases, test states, scripts, workflows, local execution, iOS runs, schedules, integrations, reporting, secrets, pricing, billing, and administration. Call them directly from any MCP client to build your own pipeline.

**Authentication** — `muggle-remote-auth-status`, `-login`, `-poll`, `-logout`, `-register` (create an account from an email and password, no browser), plus `-api-key-create`, `-list`, `-get`, `-revoke`.

**Projects** — `muggle-remote-organization-list` names the organizations an `organizationId` can make a project belong to. `muggle-remote-project-create`, `-list`, `-get`, `-update`, `-delete`, plus per-project rollups: `-test-results-summary-get`, `-test-runs-summary-get`, `-test-scripts-summary-get`. Pass `primaryResolution`, `compatibleResolutions` and `runStrategy` (`primaryOnly`, the default, `primaryFirst` or `allAtOnce`) to `-create` or `-update` to verify every test case at more than one viewport; `muggle-remote-project-display-resolutions-get` reads a lane's primary, compatible and enabled resolutions and its run strategy.

| Use cases | Purpose |
| :-------- | :------ |
| `muggle-remote-use-case-list` / `-get` | Read use cases |
| `muggle-remote-use-case-create` / `-update` | Persist a fully-specified use case (no LLM) |
| `muggle-remote-use-case-create-from-prompts` | Create from natural language |
| `muggle-remote-use-case-prompt-preview` | Preview before creating |
| `muggle-remote-use-case-update-from-prompt` | Regenerate from a new prompt |
| `muggle-remote-use-case-discovery-memory-get` | Candidates a site scan discovered |
| `muggle-remote-use-case-candidates-approve` | Approve discovered candidates; starts one test case detection batch |
| `muggle-remote-use-case-bulk-preview-submit` | Async batch preview (~50% cheaper) |
| `muggle-remote-use-case-delete` | Delete (cascades to test cases + scripts) |

| Test cases | Purpose |
| :--------- | :------ |
| `muggle-remote-test-case-list` / `-list-by-use-case` / `-get` | Read test cases |
| `muggle-remote-test-case-create` / `-update` / `-delete` | Manage test cases |
| `muggle-remote-test-case-generate-from-prompt` | Generate from a prompt |
| `muggle-remote-test-case-ancestors-get` | Walk prerequisite chains |
| `muggle-remote-run-settings-list` | A test case's runSettings records in one lane |
| `muggle-remote-test-case-display-resolutions-get` | The resolutions a test case runs at in one lane, primary first |
| `muggle-remote-test-case-display-resolutions-update` | Set the resolutions a test case is generated and run at in one lane |
| `muggle-remote-fan-out-plan` | A lane's records in start order, and whether the rest wait on the primary |
| `muggle-remote-test-case-bulk-preview-submit` | Async batch preview (~50% cheaper) |
| `muggle-remote-test-plan-graph-rebuild` | Rebuild the prerequisite graph |

| Test states | Purpose |
| :---------- | :------ |
| `muggle-remote-test-chaining-catalog-get` / `-settings-update` | Read a project's states and roles; set its fresh account set state, parallel account set limit, and whether test case changes start the test state graph agent |
| `muggle-remote-test-state-create` / `-update` / `-delete` | Manage states: facts about one account set's data, plus a check |
| `muggle-remote-test-role-create` / `-update` / `-delete` | Manage roles: created or supplied accounts a test acts as |
| `muggle-remote-test-chaining-plan-get` | Preview the account set plan without running anything |
| `muggle-remote-test-state-graph-run-start` | Start a test state graph agent run that places the project's test cases (spends from the wallet) |

Bulk-preview submissions return a `jobId` immediately. Poll `muggle-remote-bulk-preview-job-get` until terminal, then persist with the matching `-create` tool. `-list` and `-cancel` round out the set.

| Scripts and workflows | Purpose |
| :-------------------- | :------ |
| `muggle-remote-test-script-list` / `-get` / `-delete` | Manage test scripts |
| `muggle-remote-action-script-get` / `-delete` | Manage recorded action scripts |
| `muggle-remote-workflow-start-website-scan` | Scan a site for use cases |
| `muggle-remote-workflow-start-test-case-detection` | Generate test cases |
| `muggle-remote-workflow-start-test-script-generation` | Generate a script |
| `muggle-remote-workflow-start-test-script-generation-bulk` | Generate in bulk |
| `muggle-remote-workflow-start-test-script-replay` | Replay one script |
| `muggle-remote-workflow-start-test-script-replay-bulk` | Batch replay |
| `muggle-remote-workflow-start-prd-file-process` | Propose use cases from an uploaded requirements doc |
| `muggle-remote-workflow-cancel-run` / `-cancel-runtime` | Cancel in flight |
| `muggle-remote-workflow-get-website-scan-latest-run`, `muggle-remote-wf-get-*` | Poll the latest run of each workflow type |
| `muggle-remote-workflow-list-website-scan-runtimes`, `muggle-remote-wf-list-*` | List a workflow type's runtimes |

| Local execution | Purpose |
| :-------------- | :------ |
| `muggle-local-check-status` | Browser runner status |
| `muggle-local-list-sessions` | Stored local run sessions |
| `muggle-local-execute-test-generation` | Generate a script by driving the browser |
| `muggle-local-execute-replay` | Replay an existing script |
| `muggle-local-cancel-execution` | Cancel the active run |
| `muggle-local-run-result-list` / `-get` | Results, screenshots, and cloud refs (`viewUrl`) |
| `muggle-local-run-steps-get` | A run's ordered steps beside the frame each produced |
| `muggle-local-test-script-list` / `-get` | Read locally cached scripts |
| `muggle-local-last-host-*` / `-last-project-*` | Remember the host and project between runs |
| `muggle-local-skill-get` | A skill's instructions, or the skill list, for harnesses that load no skill files |
| `muggle-local-preferences-set` / `-preferences-reset` | Set harness preferences, or restore their defaults |
| `muggle-local-telemetry-skill-emit` / `-event-emit` | Usage telemetry the skills record |
| `muggle-remote-local-run-upload` | Publish a local run to the cloud |

**Pricing and billing** — `muggle-remote-pricing-get` reads the live plans, token price, token packages and the advanced feature invocation price without sign-in; `muggle-remote-report-cost-query` with filterType `workflowRun` lists one run's cost details, advanced feature invocations included. `muggle-remote-wallet-package-list` lists the packages the signed-in user can buy, with the `packageId` that `muggle-remote-wallet-topup` and `-wallet-auto-topup-update` take. `muggle-remote-wallet-balance-get` and `-wallet-auto-topup-get` read the personal wallet's balance and auto top-up settings; `-wallet-payment-method-list`, `-wallet-pm-create-setup-session` and `-wallet-auto-topup-set-payment-method` list, add and pick the card it charges. For an organization wallet, `muggle-remote-organization-wallet-balance-get` and `-wallet-settings-get` read the balance and the low-balance and auto top-up settings, `-wallet-topup` opens a checkout for a whole-dollar amount (Owners and Admins), and `-wallet-settings-update` turns its auto top-up on or off or changes its amount (Owner). `muggle-remote-wallet-low-balance-alert-get` reads the personal wallet's low-balance alert threshold in dollars, and `-wallet-low-balance-alert-update` sets it, personal or organization; an organization's threshold is also the level its auto top-up fires below. `/mbilling` walks through each with a confirmation before anything is bought or authorized.

**Reporting** — `muggle-remote-report-stats-summary-get`, `-cost-query`, `-final-generate` (PDF/HTML/Markdown), `-export-create` (re-export an existing report) / `-export-get` (export state and download link), `-preferences-upsert`, and `-generation-list` / `-get` / `-update` for generated reports.

**Project access** — `muggle-remote-project-access-list`, `-access-grant`, `-access-revoke`, `muggle-remote-project-invite` and `-invitation-list` (invite by email), `-ownership-transfer`, `-pin` / `-unpin`.

**Project settings** — `muggle-remote-project-feature-flags-get` / `-update`, `muggle-remote-project-workflow-config-get` / `-update` / `-delete`, `muggle-remote-run-settings-bump`, and `muggle-remote-managed-profile-regenerate` / `-field-set` for a lane's managed login profile.

**iOS** — `muggle-remote-ios-build-upload` (a zipped simulator `.app`), `-ios-build-list`, `-ios-run-create`, `-ios-run-get`, `-ios-run-steps-get`, and `muggle-local-ios-run-view-open` to watch a run live in the Studio iOS run view.

**Schedules** — `muggle-remote-schedule-update` (change or pause) and `-schedule-delete` for scheduled bulk replays.

**Integrations** — Slack: `muggle-remote-slack-channel-list`, `-slack-channel-set`, `-slack-disconnect`. GitHub: `muggle-remote-github-repository-list`, `-github-config-set`, `-github-disconnect`.

**Administration** — `muggle-remote-prd-file-*` (upload, list and delete requirements docs), `muggle-remote-secret-*` (credentials for test environments, with `-secret-group-*` and `-secret-type-list`), `muggle-local-secret-entry-request` (the user types secrets such as API keys, tokens or passwords into a local form, stored in the project or the local safe without the agent seeing them) with `muggle-local-secret-safe-list` / `-remove`, `muggle-remote-wallet-*` (top-ups, payment methods, auto-topup), `muggle-remote-recommend-cicd-setup` / `-recommend-schedule`, `muggle-remote-user-feedback-*`, `muggle-remote-bug-report-*` (file, list, read and reply to bug reports about Muggle AI, with `muggle-local-bug-report-context-get` gathering the harness context they carry), `muggle-remote-taste-profile-*` (upload, get and delete the taste profile, kept locally by `muggle-local-taste-signal-*` and `muggle-local-taste-profile-*`), `muggle-local-taste-application-record` / `muggle-local-taste-comparison-record` (record, on this machine only, which preferences each consumer applied and what an on-demand comparison measured), `muggle-local-taste-artifact-check` (judge what the agent made this session against the user's taste and return each violation to fix or keep; Claude Code and Codex hooks run it when a turn ends, other hosts before they report).

**Resources** — `muggle://docs/agents` ([AGENTS.md](AGENTS.md)) and `muggle://docs/llms` ([llms.txt](llms.txt)), read from the installed package through `resources/list` and `resources/read`.

---

## Architecture

Test management lives in the cloud; execution is local and stateless. `muggle-remote-*` tools own projects, use cases, test cases, and scripts. `muggle-local-*` tools receive what they need and run the browser — so a local run never waits on cloud replay capacity.

### Entity model

```
Project ("My App")
  └── Use Case ("User Login Flow")
       └── Test Case ("Login with valid credentials")
            └── Test Script (recorded browser steps)
                 └── Run Result (pass/fail + screenshots)
```

### Execution flow

```
Your agent describes what to test
         │
         ▼
muggle-remote-*  create or find the test cases
         │
         ▼
muggle-local-execute-test-generation  launches the browser runner
         │
         ▼
An agent drives the browser step by step (click, type, navigate, assert)
         │
         ▼
Per-step screenshots → action-script.json recorded
         │
         ▼
Results at ~/.muggle-ai/sessions/{runId}/ — published during the run,
so the result carries a viewUrl straight to the dashboard
```

### Data directory

```
~/.muggle-ai/
├── oauth-session.json    # OAuth tokens (short-lived, auto-refresh); -staging / -dev variants per target
├── api-key.json          # Long-lived key for service calls
├── preferences.json      # Harness preferences
├── brain.json            # Where your knowledge base is, by default and per repository
├── sessions/             # Run sessions — read one with `muggle run-view [runId]`
│   └── {runId}/
│       ├── action-script.json            # Recorded browser steps
│       ├── stdout.log / stderr.log       # Runner output
│       └── electron-runtime/screenshot/  # Per-step images
├── run-results/          # One record per local run, read by muggle-local-run-result-*
├── test-scripts/         # Locally generated scripts, read by muggle-local-test-script-*
├── safe/                 # Local secret safe
├── taste/                # Local taste profile and signals; effect/ holds applications and comparison reports
├── telemetry/            # Local telemetry event log
├── muggle-do/sessions/   # Cycle state, iterations, PR watchers
└── electron-app/{version}/
```

---

## The ecosystem

| Package | Purpose | Install |
| :------ | :------ | :------ |
| **Muggle Works** (this repo) | AI agent harness, MCP server, acceptance loop | `/plugin install muggleai@muggle-works` · `codex plugin add muggle@muggle-works` |
| **[muggle-ai-teams](https://github.com/multiplex-ai/muggle-ai-teams)** | Agent orchestration, workflow steps, rules | `npm install @muggleai/teams` |

With both installed, muggle-ai-teams folds the acceptance loop into each workflow step: test instructions written per slice at **Plan**, per-slice browser tests at **Build**, a full regression sweep at **Verify**, and results published and linked in the PR at **Ship**. Frontend slices get browser tests; backend-only slices are covered by unit tests, with the skip reasoned in writing.

Want it hosted, with nothing to configure? [Muggle AI](https://www.muggle-ai.com).

---

## Contributing

```bash
pnpm install              # This repo is pnpm-only
pnpm run build            # tsup + plugin artifact
pnpm test                 # Tests impacted since origin/master, on 25% of cores (full suite in CI; MUGGLE_VITEST_FULL=1 forces it locally)
pnpm run lint             # Lint (auto-fix)
pnpm run typecheck        # Type check
pnpm run dev              # Watch mode
```

Verification gates (run in CI, the weekly upgrade check, or the publish workflow):

```bash
pnpm run verify:versions   # Committed manifests carry package.json's version (run before build)
pnpm run verify:plugin     # Plugin and marketplace metadata agree
pnpm run verify:contracts  # CLI/MCP/plugin/skill surface contracts hold
pnpm run verify:skill-deps # Skill dependencies stay one-way
pnpm run verify:signatures # Skill recipes that post to a PR sign the body
pnpm run verify:upgrade-experience        # Existing-user upgrade still works
pnpm run verify:electron-release-checksums
```

Codex has its own layers, from static contracts up to model-driven evals. See [docs/compatibility-strategy.md](docs/compatibility-strategy.md#codex):

```bash
CODEX_BIN=$(command -v codex) pnpm run test:codex   # The plugin under the real Codex CLI, against a scripted model
```

### Repository layout

```
muggle-ai-works/
├── plugin/               # Claude Code, Codex and Cursor plugin — source of truth
│   ├── skills/           #   Skill definitions (muggle-do, muggle-test, _shared/vcs, …)
│   ├── hooks/            #   Session hooks (codex-hooks.json is generated from hooks.json)
│   ├── .mcp.json         #   MCP server config
│   ├── .codex-mcp.json   #   The same server, with Codex's timeouts and env passthrough
│   └── .codex-plugin/    #   Codex manifest
├── src/
│   ├── cli/              # CLI entrypoint and command implementations
│   └── server/           # MCP server — tool registration, stdio transport
├── packages/
│   ├── mcps/             # Tool registries, schemas, services
│   ├── commands/         # CLI program: subcommand and flag registration
│   └── workflows/        # Workflow contracts
├── scripts/              # Build, verification, postinstall
├── config/compatibility/ # Surface contract baselines
├── internal/             # Eval harnesses and maintainer docs (not published)
├── .claude/skills/       # Maintainer skills (/mrelease)
├── .claude-plugin/       # Marketplace catalog (Claude Code)
├── .cursor-plugin/       # Marketplace catalog (Cursor)
└── .agents/plugins/      # Marketplace catalog (Codex)
```

### Releases

| Workflow | Trigger | What it does |
| :------- | :------ | :----------- |
| `ci.yml` | Push/PR to `master` | Lint, test, build, contract verification across platforms; on `master`, dispatches a staging pre-release |
| `verify-end-user-upgrade.yml` | Weekly, manual, and PRs touching upgrade code | Existing-user upgrade validation |
| `publish-works-to-npm.yml` | Tag `v*`, CI dispatch (staging), or manual (defaults to staging) | Verify, audit, smoke-install, publish to npm and the MCP registry |

Tag tracks: `vX.Y.Z` publishes `@muggleai/works` to npm; `electron-app-vX.Y.Z` publishes browser-runner binaries consumed by `muggle setup` and `muggle upgrade`; `electron-app-staging-vX.Y.Z` is the staging runner stream.

Maintainers cut releases with the repo-local `/mrelease` skill rather than tagging by hand — CI can otherwise publish a version that disagrees with the checked-in manifests.

Agents pick tools by reading descriptions, so that text is tuned deliberately rather than written once. `internal/skills/optimize-descriptions/SKILL.md` documents the five layers of agent-facing text, where each lives, and how to build and run trigger eval sets against them. It is maintainer-only and ships in neither the npm package nor the plugin.

---

## License

[Apache 2.0](LICENSE). Use it, fork it, make it yours.

If it saves you a bad merge, a star helps others find it.
