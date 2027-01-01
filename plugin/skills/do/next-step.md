# Next-Step Suggestion

Closing step of a terminal `muggle-do` turn (post-merge or post-close). Advances silently when the session still has a plan; otherwise reports where this chat's work stands and posts the next-step options as the PR's closing comment. It never asks in the session ([`../_shared/never-block.md`](../_shared/never-block.md)).

## Input

- `slug` — the session.
- `teardownRan` — whether [`cleanup.md`](cleanup.md) already ran teardown (true on `merged` + `autoCleanup: always`; false on `closed` or a skipped gate).
- `terminalRecord` — `<slug>`'s [terminal record](cleanup.md#terminal-record), captured before teardown could delete its slot and completed with its `teardown` note.

## This chat's work

"This chat" is the session running the turn, identified by this session's id. Its work is `<slug>`, every PR in its [chat ledger](cleanup.md#chat-ledger) — PRs it finished, whose slots teardown may have deleted — and every slot under `~/.muggle-ai/muggle-do/sessions/` whose [`owner.json`](../muggle-pr-followup/state-schemas.md#ownerjson) records that id — the owned side of reconcile's split ([`reconcile.md`](../muggle-pr-followup/reconcile.md#step-1--enumerate-and-partition-slots)), finalized slots included. Every other slot holding a `prs.json` is another chat's work. If this session's id is unavailable, this chat's work is `<slug>` alone.

The sessions directory holds every chat's slots, so a selector drawn from the whole directory offers work this chat never touched. Report and follow-ups cover this chat only; other chats sit behind one explicit option.

## Procedure

1. Read the session plan — the session task list.
2. **Pending items remain** → do not prompt. Append `next-step: plan has <N> pending — advancing` to `followup.log` and continue to the next pending item. The user set a course; honor it.
3. **No pending items** → print `terminalRecord`'s [audit trail](audit-trail.md) and the [status block](#status-block), then post the [closing comment](#closing-comment) on `<slug>`'s PR and print its link. The turn ends there, on no question.
4. Append `next-step: closing comment <url>` to `followup.log`.

Both appends target `<slug>`'s `followup.log` and are skipped once teardown's report marks `Session slot cleared` ✅ — the log went with the slot, and an append would recreate the directory.

## Status block

One line per PR of this chat's work, `<slug>` first, the rest newest first, then the `Left over` line:

```
This chat's work:
  merged   acme/widget#142 — Add CSV export · cleaned up
  open     acme/widget#145 — Rate-limit login · CI green · 2 threads open · watcher live
  blocked  acme/widget#147 — Retry webhooks · awaiting you: resolve the rebase conflict
  closed   acme/widget#139 — Old approach · unmerged, branch kept
Left over: #145 shipped [E2E FAILING]; review 2210 on #142 escalated
```

- **`<slug>`** is built from `terminalRecord`, never from the slot on disk — teardown may have deleted it. Its teardown note is the record's `teardown`.
- **Finished PRs** — the ledger's other records, each line built from its record and its `teardown` note. A PR in the ledger is listed once, from the ledger, even while its slot is still on disk.
- **Other terminal slots** (`merged`, `closed`) not in the ledger read `prs.json` and `result.md`; the teardown note comes from the cleanup line in `followup.log`.
- **Open slots** refresh live. Resolve the provider per [`detect-vcs.md`](../_shared/vcs/detect-vcs.md) and use its PR-metadata and unresolved-thread recipes ([`github.md`](../_shared/vcs/github.md), [`gitlab.md`](../_shared/vcs/gitlab.md)); CI per [`ci-rollup.md`](../_shared/vcs/common/ci-rollup.md). The watcher reads `live` when [`watch-heartbeat`](../muggle-pr-followup/state-schemas.md#watch-heartbeat) is fresh, `stopped` otherwise.
- **Blocked** replaces `open` when `last_seen.json` carries `blocked`; the line names the pending act per [`blocked-reminder.md`](../muggle-pr-followup/output-templates/blocked-reminder.md).
- **`Left over`** lists what this chat's slots recorded as unfinished: a waiver or Blocker in `state.md`, an `[E2E FAILING]` ship, escalated review ids in `result.md` — for `<slug>` and every ledger record, the record's `waivers`, `e2eFailing` and `escalatedReviewIds`. `nothing` when empty.

No other chat's slot or ledger appears in the block.

## Brain lines

With a brain connected, the session message, and only it, ends with the record's `brainUpdate` and the proposals waiting for the user (`muggle brain propose --list`), each with its id. It asks nothing. The user approves one by saying so in a session → `muggle brain record --approved <id>`. Never approve one for them, and never write one they did not name.

## Closing comment

**Leave out the brain's PRs.** When the comment goes on a PR outside the brain, a PR in the brain is named nowhere in it — no status line, option, count, title or link — unless `muggle brain check --repo <owner/repo>` prints `target=private` for the repository being commented on. `target=public`, `target=unknown` and a failed check all leave it out. A PR is in the brain when its ledger record has `inBrain`, or its repo is the one its slot's `Brain:` line names; this covers other chats' slots too. The session's own status block still lists them. Then run the finished comment through the [brain check](../_shared/vcs/common/push-to-branch.md#brain-check).

One top-level comment on `<slug>`'s PR, signed with `--mode loop` per [`top-level-comment.md`](../_shared/vcs/github/top-level-comment.md) (`gitlab`: [`mr-note.md`](../_shared/vcs/gitlab/mr-note.md)): the status block first — options without it ask the user to decide blind — then the next steps, each with the command that runs it:

1. **This chat's follow-ups** — up to two, each naming the status-block line it acts on. Candidates, highest first: build a merged design spec — `terminalRecord`'s `designBuilds` entries with no `startedAt`, one build command each as [`cleanup.md`](cleanup.md#build-hand-off) spells it, linking the entry's `decision` under `ask`; unblock a `blocked` PR (link its open decision); **Clean up now** for `<slug>` when `teardownRan` is false (`muggle-do cleanup slug=<slug>`, which runs [`../_shared/post-merge-cleanup.md`](../_shared/post-merge-cleanup.md) under its own safety rules); re-arm a `stopped` watcher on an open PR (`muggle-pr-followup <pr-url> --resume`); address a `Left over` item. Anything the status block does not show is never offered — no generic suggestion, no other chat's PR.
2. **Other chats' work** — every unfinalized slot of another chat (no `result.md` recording `**Final state:** merged` or `closed`, name not ending in `.stopped`) as `<slug> → <owner>/<repo>#<n> — <title> (<state>)`, newest first, from each slot's `prs.json` and `last_seen.json`, each adoptable with `muggle-pr-followup adopt <slug>` ([`adopt.md`](../muggle-pr-followup/adopt.md)); or `No other chat has open work.` Listing adopts nothing.
3. **A new task** — `muggle-do <task>` starts a fresh forward run.

Under [`autoBuildAfterDesign`](../muggle-preferences/preference-gates/autoBuildAfterDesign.md) `always` a merged design spec's build has already started, so neither the comment nor the session offers to start it.

The session prints the full status block and the comment's link, and may summarize; it asks nothing, through the question tool or as text. The user's next message, whenever it comes, is a new instruction.
