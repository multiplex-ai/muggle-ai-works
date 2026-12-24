---
name: muggle-model-source
model: haiku
description: "Show or switch who supplies the model for Muggle's local test runs: Muggle AI credit, the user's own Anthropic API key, a local model (Ollama, LM Studio, vLLM), or their Claude Code subscription. Use for 'which model does muggle use', 'use my Claude subscription', 'point muggle at ollama', 'use my own anthropic key'. Not for the user's own app's model settings, buying credit, or other Muggle preferences."
---

# Muggle Model Source

> Telemetry first step: see [`_shared/telemetry-emit.md`](../_shared/telemetry-emit.md). Use `skillName: "muggle-model-source"`.

> Tool and command names here are host-neutral: [`../_shared/host-tool-equivalents.md`](../_shared/host-tool-equivalents.md) maps each to Claude Code, Codex and any other host.

Who supplies the model for tests Studio runs on this computer. Cloud runs always use Muggle AI credit.

## Steps

1. **Current source.** Run `muggle llm-source --show` and print its line.
2. **A question only** ("which model does Muggle use", "can Muggle use my own model") — run `muggle llm-source --json` and list each entry of `options` as one line, `label` then `description`. Stop there.
3. **A named source** — switch to it without asking which, per Step 3 of [`../muggle-preferences/ops/llm-source.md`](../muggle-preferences/ops/llm-source.md):

   | The user names | Source |
   | :------------- | :----- |
   | Ollama, LM Studio, vLLM, a local or self-hosted model | `local-model` |
   | their Claude subscription, Claude plan, or Claude Code | `claude-code` |
   | their own Anthropic API key | `anthropic-api-key` |
   | Muggle AI credit | `muggle-credit` |

   For `local-model` with no endpoint named, use `http://localhost:11434/v1`. With no model named, ask which; when the CLI refuses a model the endpoint does not serve, its refusal lists the ones it does — offer those.
4. **No source named** — run that op from its Step 1.
5. **Relay the CLI's output verbatim.** Muggle itself checks a local endpoint before saving it and refuses with what to start or pull; after saving Claude Code it states the token trade-off. Do not restate, soften, or add a figure to either.

## Unattended

An unattended run ([definition](../_shared/decisions/project-resolution.md#ask-when)) takes the model from its environment, not from `muggle llm-source`, which needs a terminal for a key. Export `MUGGLE_LLM_PROVIDER` and `MUGGLE_LLM_API_KEY`, plus `MUGGLE_LLM_BASE_URL` and `MUGGLE_LLM_MODEL` when the provider needs them. Exported variables outrank the stored choice. `ANTHROPIC_API_KEY` is not read, so a coding host's own key never bills a run. With no key exported, raise an `owner-secret-muggle-llm-api-key` request per [owner requests](../_shared/decisions/owner-requests.md), naming the variable and never asking for the value.

**Never collect an API key in chat** — not an Anthropic key, not an endpoint key. Send the user to run `muggle llm-source` in their own terminal, where the key is entered at a hidden prompt.
