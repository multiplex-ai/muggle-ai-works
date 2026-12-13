# Taste capture callout

Every signal appended to `~/.muggle-ai/taste/signals.jsonl` is announced once, in a Claude Code session, as one line naming what was captured. Chat capture reads live sessions before backlog, so a day's model calls can no longer run out before the user's current choices are read.

## Root cause of the 2026-12-13 miss

State on disk at 19:45 UTC, `tasteChatCapture=always`:

- `taste/capture/model-calls.json` held `{ modelCallDay: "2026-12-13", modelCallCount: 24 }`, written 00:14 UTC. 24 is `MAX_MODEL_CALLS_PER_DAY`, so every later tick returned at `hasModelCallLeft` in `captureUnderLock`; `state.json` was last written at 00:14 UTC.
- 71 transcripts held 352 MB unread since `captureSince` (2026-12-04), 15 of them never read. `listUnreadTranscripts` sorts least recently modified first, so the backlog spent the day's 24 calls in the first 14 minutes of the UTC day and the live session sat last in the queue.
- The live session lost its place. On 2026-12-12 at 19:50 UTC the session entered a worktree and Claude Code moved its transcript from `projects/C--Users-stan4-Github-muggle-social/0393c502….jsonl` to `projects/…-qwen4-outreach-intro/0393c502….jsonl`. Positions are keyed by path, so `captureUnderLock` dropped the old one as missing and the new path started at offset 0: capture would re-read the whole 55 MB session and re-send turns since 2026-12-04 it had already journaled before reaching the new ones. Its choices from 2026-12-04 to 2026-12-11 are in the journal; none from 2026-12-12 on are.
- 9 of the user's messages in `0393c502` after 18:52 UTC were typed while the agent was busy. Claude Code records those as `attachment` lines of type `queued_command` (`commandMode: "prompt"`, `origin.kind: "human"`), never as a `user` line, and `collectChatTurns` reads only `user` lines. Even with calls left, those choices were invisible.

Neither long sessions nor compaction filtered anything: the compact summary is a `user` line without `origin.kind: "human"`, correctly skipped.

## Approach

### Reliability

1. **Live first.** `listUnreadTranscripts` returns transcripts most recently modified first, so the tick's byte budget and model calls reach the live session before backlog.
2. **Backlog budget.** A batch is *backlog* when its newest turn is older than `LIVE_WINDOW_MS` (6 h). A backlog batch may only call the model while today's count is below `MAX_BACKLOG_CALLS_PER_DAY` (12); the other 12 of the 24 stay reserved for live batches. `captureUnderLock` still returns early only when no call of either kind is left.
3. **Position follows a moved transcript.** Positions are keyed by session id, the transcript's file name. A session found at a new path keeps its offset when the file there is at least that long; a shorter file starts over. `state.json` written by the earlier release, keyed by path, is migrated on read.
4. **Queued messages.** `collectChatTurns` reads a `queued_command` attachment with `commandMode: "prompt"` and `origin.kind: "human"` as a typed turn, under the same slash-command, interrupt and screening rules as a typed `user` line.
5. **Session of origin.** `journalChoice` stores `sessionId` (the transcript file name without `.jsonl`) on each ChatChoice signal, so the callout can show it in the session it came from.

### Callout

1. **Format.** One line, always:
   `Taste captured (<Label>): <what>; rejected '<rejectedSample>'.`
   - `<Label>` is the ChatChoice subject (`Product`, `Writing`, `Way of working`), else the signal's discipline (`Code`, `Email`, `Web UI`, …).
   - `<what>` is `decided` when present, else `text`; newlines collapsed, cut at 100 characters with `…`.
   - `; rejected '…'` only when `rejectedSample` is present, cut at 40 characters.
   - Several signals in one announcement: the first, then ` (+N more)`. The whole line is cut at 200 characters.
2. **Command.** `muggle taste callout --session <id>` reads the journal from a shared cursor, picks the unannounced signals this session should show, marks them announced, and prints the hook JSON `{ "systemMessage": "<line>" }`, or nothing.
3. **Which session shows a signal.** A signal carrying a `sessionId` is shown in that session while its transcript was modified in the last 30 minutes; otherwise, and for signals without one (MCP appends, ReviewComment collection, ApprovedRequest), the first session whose hook runs shows it. Each signal is announced once across all sessions.
4. **Cursor.** `~/.muggle-ai/taste/callout/state.json` holds the journal byte offset everything before which is announced, plus the offsets of later signals already announced that were held for their own session. Under a file lock. A missing or corrupt cursor starts at the journal's current end, so installing the hook never replays history. `muggle-local-taste-signal-clear` and journal rewrites that shrink the file reset the cursor to the new end.
5. **Hooks.** `plugin/scripts/taste-callout.sh` runs on `UserPromptSubmit`, `Stop`, and `PostToolUse` for `mcp__.*muggle.*taste-signal-append`. It compares the journal's size and mtime to a per-session stamp file in shell and only starts node when the journal changed, so the common case costs a `stat`. Timeout 3 s; a failure prints nothing and never blocks the turn.

## Files

| File | Change |
| :--- | :----- |
| `src/taste-capture/constants.ts` | `LIVE_WINDOW_MS`, `MAX_BACKLOG_CALLS_PER_DAY`, `QUEUED_COMMAND_ATTACHMENT_TYPE` |
| `src/taste-capture/transcript-discovery.ts` | newest-first order |
| `src/taste-capture/turn-batching.ts` | `isBacklogBatch` |
| `src/taste-capture/capture-step.ts` | backlog budget check, `sessionId` on journaled choices |
| `src/taste-capture/capture-state.ts` | positions keyed by session id, migration from path keys |
| `src/taste-capture/transcript-turns.ts` | queued-command turns |
| `packages/mcps/src/shared/taste-profile/types.ts` | optional `sessionId` on `ITasteSignal` |
| `src/taste-callout/` (new) | `types.ts`, `constants.ts`, `callout-format.ts`, `callout-cursor.ts`, `callout-selection.ts` |
| `src/cli/taste-callout.ts` | `muggle taste callout` |
| `plugin/scripts/taste-callout.sh`, `plugin/hooks/hooks.json` | hook wiring |
| `src/test/taste-capture/*`, `src/test/taste-callout/*` | regression and unit tests |

## Decisions

- **Callout through a hook `systemMessage`.** Rejected: telling the agent to echo a line after each append (skipped under load, and the watch daemon has no agent), and an OS notification (not in the session).
- **One shared journal cursor.** Rejected: a cursor per session, which replays every signal into every open session.
- **Live first plus a reserved half of the daily calls.** Rejected: raising `MAX_MODEL_CALLS_PER_DAY` (spends the user's allowance and 3.1 GB of backlog still wins), and dropping backlog older than a cutoff (loses real choices).
- **Positions keyed by session id.** Rejected: keying by path and deduplicating journaled choices by quote, which still spends a model call per re-read batch.
- **Queued messages read as turns.** Rejected: reading `queue-operation` lines, which also record removals and duplicate the attachment.
- **Shell fast path before node.** Rejected: starting node on every hook, which adds ~150 ms to every prompt and tool call.

## Out of scope

- Codex hook wiring; the command is host-neutral and Codex can call it later.
- Backfilling choices missed before this change; they stay in the backlog and are read with the backlog budget.
- Changing what the model extracts or how the profile is distilled.
