# Local model setup

Status: Designed — 2026-12-12.

One command, `muggle local setup`, takes a machine to Claude Code and Muggle Studio both running on a local model chosen for it, with Muggle Works installed in the coding agent. A skill, `muggle-local-setup` (`/mlocalsetup`), runs it from a coding agent.

It is the most local setup available today, not an offline one: sign-in, test cases and recorded scripts still use Muggle's cloud. Offline is designed in brain `product/2026-12-02-muggle-offline-design.md`.

## Approach

The command plans, confirms once, then runs seven steps. Each step checks whether its result is already in place and skips if so, so a second run finishes only what is missing.

| Step | Does | Proof |
| :--- | :--- | :---- |
| 1. Machine | Reads GPU vendor and memory (`nvidia-smi`; Apple Silicon unified memory), system memory and free disk; picks the tier | Tier and reason printed |
| 2. Ollama | Installs Ollama when absent, by the platform's own path; starts it | `GET /api/version` answers |
| 3. Model | Pulls the tier's model, then creates a derived tag with the context pinned | Loaded model reports 100% GPU in `ollama ps` |
| 4. Speed | Generates 192 tokens with the loaded tag; writes nothing, so it runs every time | Ollama's own timing reports at least 60 tokens a second |
| 5. Harness | Runs the existing host install for every detected coding agent | Host entry present |
| 6. Studio | Sets the model source to the local tag through the existing model-source service, with `MUGGLE_LLM_TIMEOUT_MS=300000` | The service's readiness check passes, including the image probe |
| 7. Claude Code | Runs one headless prompt through `ollama launch claude --model <tag> -- -p` | A reply arrives |

The plan lists the model, its size on disk, free disk, and every step not yet in place. `--dry-run` prints only the plan; `--yes` skips the one confirmation; `--json` prints the plan and results for the skill. The closing line names the command that opens Claude Code on the local model: `ollama launch claude --model <tag>`.

## Tiers

| Machine | Model | Basis |
| :------ | :---- | :---- |
| NVIDIA GPU, 24 GB or more | `qwen3.8:27b` | Measured: 27 of 47 passed against Opus 5.5's 33, 14.1 s a step. Reports vision, tools and thinking, so one loaded model serves Claude Code and Studio. |
| Apple Silicon, 64 GB or more | `qwen3.8:27b`, labelled not measured | Not measured on this hardware; prompt reading on these chips suggests about 50 seconds a step, and the plan says both |
| Any other machine | None | The plan says no measured model fits and names the two ways forward: `--model <tag>` on this machine, or `--base-url` for a team server |

`--model <tag>` overrides the tier on any machine; the plan then labels the model as not measured by Muggle unless it is in the table.

## Decisions

- **Measured tiers only.** A model is recommended without a label only where Muggle measured it with Studio; Apple Silicon gets the same model labelled not measured, as the offline design does. Rejected: picking the largest model that fits memory, because unmeasured models raise false passes — Qwen 3.6 35B passed 20 of 47 with 6 false passes.
- **Qwen 4 excluded.** It passed 30 of 47, but 175 of its 632 step replies came wrapped in an array, which shipped Studio drops. It joins the table when Studio accepts that shape. Rejected: shipping a reply-reshaping proxy inside Works, a second moving part between Studio and the model.
- **One model for both agents.** Claude Code and Studio share one loaded model. Rejected: a separate coder model, because two 27B-class models do not fit a 24–32 GB GPU together.
- **Context sized by measurement.** The derived tag `muggle-<model>` pins `num_ctx` to 65536, falls back to 32768 when the loaded model is not fully on the GPU, and stops with the reason when neither fits. Claude Code's system prompt and tools need the larger context; Studio's steps fit in 32k. Rejected: Ollama's default context, which truncates Claude Code's prompt, and the model's 262k maximum, which spills off a 32 GB GPU.
- **A speed floor of 60 tokens a second.** Below it, Studio's steps and Claude Code's replies are too slow to work with, so the run stops before either is pointed at the model. On an RTX 5090, `qwen3.8:27b` fully on the GPU generates 207–236 tokens a second at either pinned context; at Ollama's default 262144-token context it spills about a third of itself off the GPU and drops to 41. The check reads Ollama's own generation timing, which leaves out loading and prompt reading. A team server is not checked: its rate depends on the server, not this machine.
- **Claude Code's configuration untouched.** Claude Code runs on the local model only when launched through `ollama launch claude`. Rejected: writing `ANTHROPIC_BASE_URL` into Claude Code's settings, which would move every session, including ones on the user's subscription, onto the local model.
- **Ollama installed by the platform's own path.** `winget install Ollama.Ollama` on Windows, `brew install ollama` on macOS, Ollama's install script on Linux, each shown in the plan before it runs. Rejected: bundling Ollama in the Works package, which would ship a second runtime to every user and take over its updates.
- **Timeout written by Works.** The 300-second request timeout goes into the model-source settings, where re-selecting a local model keeps it. It works with every shipped Studio. Studio's own unused 300-second local default is fixed separately in Studio.
- **Sign-in stays.** When the CLI is not signed in, step 5 runs `muggle login` and the plan says why: test cases and recorded scripts live in the Muggle account.

## What changes where

| Repo | Change |
| :--- | :----- |
| muggle-ai-works | `local setup` command with plan, tier table, and one runner per step; reuses host install and the model-source service; unit tests for tier selection, plan, idempotence and failure reports |
| muggle-ai-works | `muggle-local-setup` skill and `/mlocalsetup` command, which run the command and relay its output |
| muggle-ai-works | README: a "Local model" section after Install, stating what stays on the machine and what still reaches Muggle's cloud |
| muggle-ai-works | `docs/local-model-recommendations.md`: each machine class, its model and the measurements behind it, kept in step with the tier table by a unit test |
| muggle-ai-docs | `local-testing/model-sources.md`: the local-model section leads with the command; manual `llmEnv` setup moves under it; the fixed `gpt-4o-mini` known issue and the statement that every model call is recorded are removed; zh-CN and zh-TW kept in step |

## Out of scope

- Offline running: sign-in, cloud test cases, telemetry.
- AMD and Intel GPUs, and NVIDIA GPUs under 24 GB, until a model is measured on them.
- Setting up a team GPU server; `--base-url` only points at one.
- Studio's acceptance of array-wrapped replies and its own timeout default; both are Studio changes.
