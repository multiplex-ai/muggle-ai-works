# LLM source

Who supplies the model for tests Studio runs on this computer: Muggle AI credit (default), the user's own Anthropic API key, a local / self-hosted model, or the user's own installed Claude Code. Cloud runs always use Muggle AI credit.

The CLI owns the options, labels, and storage. Render what `muggle llm-source --json` returns — never hardcode labels, and never write `preferences.json` or the credentials file directly.

**Never collect an API key in chat.** A key typed here lands in the conversation transcript. The key is accepted only at the CLI's hidden terminal prompt.

An unattended run does not use this op: it sets `MUGGLE_LLM_PROVIDER` and `MUGGLE_LLM_API_KEY` in its environment, which outrank the stored choice.

## Step 1 — load the question

Run `muggle llm-source --json`. It returns `header`, `prompt`, `scopeNote`, `options` (each `source`, `label`, `description`), and `current` (the source in effect; any key is already masked).

## Step 2 — ask

One question-tool call: `header` = `header`, question text = `prompt` followed by `scopeNote`, one option per entry in `options` using `label` and `description`. Pre-select the option whose `source` equals `current.source`.

## Step 3 — apply

| Picked `source` | Do |
| :-------------- | :- |
| `current.source` again | Nothing to change. Say which source stays in effect. |
| `muggle-credit` | `muggle llm-source --use muggle-credit` |
| `local-model` | Ask in chat for the endpoint URL and the vision-capable model name (neither is secret), then `muggle llm-source --use local-model --base-url <url> --model <name>`. If the endpoint needs its own key, tell the user to run `muggle llm-source` in a terminal instead. |
| `anthropic-api-key` | Do not run anything. Tell the user to run `muggle llm-source` in their own terminal and paste the key at the hidden prompt. |
| `claude-code` | `muggle llm-source --use claude-code`. The CLI asks Claude Code whether it is installed and signed in, and refuses the choice when it is not. On a refusal, relay the CLI's message: the user installs Claude Code from Anthropic or signs in by running `claude` in their own terminal, then picks this source again. Never start a Claude sign-in or read Claude Code's stored credentials. |

## Step 4 — confirm

Print the line the CLI reported. To show the source later: `muggle llm-source --show`.
