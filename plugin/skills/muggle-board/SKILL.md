---
name: muggle-board
model: haiku
description: "Open the Workstream Board: every Claude and OpenAI session's tasks in deliverables (PRs, specs, milestones), live. Use on muggle board, to see where my sessions stand or what is blocked on me, or to record a task's milestone."
---

# Muggle Board

> Telemetry first step: see [`_shared/telemetry-emit.md`](../_shared/telemetry-emit.md). Use `skillName: "muggle-board"`.

> Tool and command names here are host-neutral: [`../_shared/host-tool-equivalents.md`](../_shared/host-tool-equivalents.md) maps each to Claude Code, Codex and any other host.

The board is a local page `muggle board` serves on 127.0.0.1. It reads session records, muggle-do slots and task ledgers, writes only its own layout, and stops a few minutes after its last window closes.

## Open

1. Pick the window from the arguments: none or `list` opens the List, `graph`, `buckets`, or `card <task id>`.
2. Start `muggle board --open --view <window>` (add `--task <id>` for a card) as a background command: it keeps serving while a window is open. `--browser-tab` opens a browser tab instead of the compact app window.
3. Report the address it prints in one line. In a session with no display, report the address only; the user opens it.

## Declare

When asked to record where a task stands, run `muggle board declare`:

| To record | Command |
| :-- | :-- |
| A task | `muggle board declare task --goal "<goal>" [--task <id>] [--parent <task id>] [--session <this session's id>]` |
| A milestone | `muggle board declare milestone --task <id> --title "<title>" --state pending\|done\|failed` |
| A spec | `muggle board declare spec --task <id> --title "<title>" --state drafting\|in-review\|approved [--url <link>]` |
| A PR | `muggle board declare pr --task <id> --url <PR url> --state open\|e2e-passing\|e2e-failing\|merged\|closed` |
| A session joining a task | `muggle board declare join --task <id> --session <session id>` |
| A sub-task link | `muggle board declare parent --task <id> --parent <task id or none>` |

PRs a muggle-do cycle opens and its design specs already appear on their own; declare only what the board cannot observe.
