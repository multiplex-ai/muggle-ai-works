# Local model recommendations

The model `muggle local setup` picks for each machine, and the measurements behind it. The command runs from `MODEL_TIERS` in `src/cli/local-setup/local-setup-constants.ts`; this file lists the same rows, and `src/test/skills/muggle-local-setup-contract.test.ts` fails when the two drift apart.

## By machine

| Machine | Model | Size on disk | Context | Basis |
| :------ | :---- | :----------- | :------ | :---- |
| NVIDIA GPU, 24 GB or more | `qwen3.8:27b` | 17 GB | 65536 tokens; 32768 when 65536 does not fit on the GPU | Measured: 27 of 47 test cases passed against Opus 5.5's 33, 14.1 s a step. 207–236 tokens a second on an RTX 5090 (32 GB). |
| Apple Silicon, 64 GB or more | `qwen3.8:27b`, labelled not measured | 17 GB | As above | Not measured on this hardware; prompt reading on these chips suggests about 50 s a step. |
| Any other machine | None | — | — | No model is measured. Name one with `--model <tag>`, or a team server with `--base-url <url> --model <name>`. |

## Requirements

Every model in the table meets these on the machine it is recommended for. `muggle local setup` checks the first three when it sets the model up, and the speed again on every run.

- Runs fully on the GPU at the pinned context. A model that spills into system memory slows several-fold: `qwen3.8:27b` at Ollama's default 262144 tokens of context generates about 49 tokens a second on the same RTX 5090.
- Generates at least 60 tokens a second.
- Accepts an image: Studio sends a screenshot with every step.
- Supports tool calls, so one loaded model serves Claude Code and Studio.

## Measured and not recommended

| Model | Result | Why not |
| :---- | :----- | :------ |
| Qwen 4 (`qwen4-ctx32k`) | 30 of 47 passed | 175 of its 632 step replies came wrapped in an array, which shipped Studio drops. It joins the table when Studio accepts that shape. |
| Qwen 3.6 35B | 20 of 47 passed, 6 false passes | False passes mark broken flows as working. |

## Adding a row

Measure the model with Studio on the target hardware: test cases passed out of the same 47, false passes, seconds a step, and tokens a second fully on the GPU. Then add it to `MODEL_TIERS` and `MODEL_SIZES_ON_DISK_GB` and to the table above in the same pull request.
