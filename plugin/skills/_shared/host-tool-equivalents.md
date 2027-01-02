# Host Tool Equivalents

Skills name tools and commands in host-neutral terms. This table is the one place each term meets a host's own tool. Everything the skills do through the muggle MCP tools, the `muggle` CLI, `gh`/`glab`, and the shell works the same in every host.

| The skill says | In Claude Code | In Codex | In any other host |
| :------------- | :------------- | :------- | :---------------- |
| A skill name shown for the user to type — `muggle-test`, `mtest` | `/muggle-test`, `/mtest` (namespaced: `/muggle:muggle-test`) | `$muggle:muggle-test`, `$muggle:mtest`; the user can also pick it from `/skills` | The host's own skill-invocation syntax; with none, the skill name in plain words |
| Invoke the `<skill>` skill (with arguments) | The `Skill` tool, the arguments as its `args` | Open that skill's `SKILL.md` — every skill is listed with its path — and follow it with those arguments | As in Codex |
| The question tool | `AskUserQuestion`; a multi-select question sets `multiSelect: true` | `request_user_input` where Codex offers it. Check the `message_user` namespace too. If only `request_user_input_async` is available, use it and wait for the answer before proceeding with dependent work. Otherwise end your turn on the question, with the options numbered, and treat the user's reply as their pick. Never pick for them. That numbered list is the question tool here, so a skill's rule against asking for a typed number does not forbid it. | As in Codex's fallback |
| The session task list | `TodoWrite` | `update_plan` | The host's plan or todo tool; with none, a checklist in your reply |
| This session's id | `$CLAUDE_CODE_SESSION_ID` | `$CODEX_SESSION_ID` — the same id the hooks receive as `session_id` | The host's session id; with none, treat the session as unidentified |
| `${CLAUDE_PLUGIN_ROOT}` in a command | Set wherever a command runs | Set for hooks only, never in your shell. Set it at the start of the same command that uses it: `CLAUDE_PLUGIN_ROOT='<plugin root>'; bash "${CLAUDE_PLUGIN_ROOT}/scripts/sign-body.sh" …`. The plugin root is the directory that holds this `skills/` folder. Prefixing the variable to the command name alone (`CLAUDE_PLUGIN_ROOT=… bash "${CLAUDE_PLUGIN_ROOT}/…"`) does not work: the shell expands the path before the assignment applies. | As in Codex |
| Dispatch the `<agent>` agent (`plugin/agents/<agent>.md`, namespaced `muggle:<agent>`) | The `Agent` tool with `subagent_type: "muggle:<agent>"` (bare `<agent>` where the plugin namespace is absent) | `spawn_agent` with that agent file's instructions as the task, when multi-agent is enabled; otherwise run the agent file inline, as each skill already allows for a host with no subagents | As in Codex |
| A general-purpose subagent | The `Agent` tool with `subagent_type: "general-purpose"` | `spawn_agent` | The host's subagent tool; with none, run the task inline |
| Dispatch in the background | The `Agent` tool or `Bash` with `run_in_background: true`; the session wakes when it finishes | No background wake: run it in the foreground | As in Codex unless the host wakes a session from a background task |
| The host's scheduler — the PR watcher's recurring tick, its scheduled jobs, listing and deleting them | `/loop`, `CronCreate`, `CronList`, `CronDelete`. These are tool calls, never shell commands. | Run the drain tick and register the slot with `pr-watch-arm.sh … --no-exec` from the owning session. The installed Muggle watch service can resume an idle owner by its exact Codex session id through `codex exec resume`. A launch leaves the report queued until its owner drains it. If the service or CLI is unavailable, invoke `$muggle:muggle-pr-followup <slug> <pr> --wake=follow-through` in the owner session. A busy stack claim's `waitCommand` runs in the call instead, in the foreground. | As in Codex unless the host has a scheduler that re-invokes the session |
| Reload the plugin — pick up skills, agents and hooks a new version installed | Run `/reload-plugins` | Start a new Codex session; a running one keeps the skills it loaded | Restart the session, or the host's own plugin-reload action |
| Muggle's artifact check when your turn ends | Runs itself: the Stop hook judges what the turn made and wakes you with each violation | The Stop hook asks you to run `muggle-local-taste-artifact-check` with the session id it names, and holds the turn until each violation is fixed or kept | Run `muggle-local-taste-artifact-check` before you report, naming what you made in `artifactPaths` and `publishedTexts` |
| `model:` in a skill's frontmatter | Runs the skill on that model | Ignored — the session's model runs every skill | Ignored unless the host reads it |
| `disable-model-invocation: true` in an alias's frontmatter | The model never picks the alias on its own | `agents/openai.yaml` carries `allow_implicit_invocation: false` for the same effect | Ignored unless the host reads it |

## Codex's sandbox

Codex runs your shell commands in a sandbox that, by default, blocks the network and writes outside the workspace. The muggle MCP tools are not affected — they run outside it — but `gh`, `glab`, and writes under `~/.muggle-ai/` (session state, PR-watch slots) are. When one of those commands is refused, ask for it to run with escalated permissions rather than working around it. A user who wants fewer prompts can allow the network and that directory in `~/.codex/config.toml`:

```toml
[sandbox_workspace_write]
network_access = true
writable_roots = ["/absolute/path/to/home/.muggle-ai"]
```

Codex also strips variables whose names contain `KEY`, `SECRET`, or `TOKEN` from your shell, so a `gh` that authenticates through `GH_TOKEN` alone sees no token there; `gh auth login` stores one `gh` can read without it.
