# Decision channels

A decision posted with `muggle decision post` lands in the owner's channel. The agent posts it once and follows what `post` prints; it never picks the channel itself. One decision, one place: `post` is idempotent per id, so a recorded id is returned as posted whatever the current preference says.

## Channels

`decisionChannel` is `chat` or `document`, default `document`. `decisionDocument` is `auto`, `spec`, `pr` or `ticket`, default `auto`. `--channel` overrides both for one decision; `--channel pr` with `--thread <review comment id>` (repeatable, refused on any other channel) also posts a loop-signed copy of the question under each named review comment, with the numbered options and the decision's link, and records those comments on the decision.

- `auto`: the spec document when the slot records one in the PR's repo and it exists at the PR head; otherwise the PR. The fallback is noted when the slot recorded a spec document `post` could not use, and silent when it recorded none.
- `spec`: as `auto`, but the fallback to the PR is always noted.
- `pr`: the pull request.
- `ticket`: a comment on the Linear issue the slot records in its `Ticket:` line, posted with `LINEAR_API_KEY`, the agent's own key, which is never printed or stored. When no ticket is recorded (`no ticket is recorded for this work`), the key is missing (`LINEAR_API_KEY is not set where this agent runs`) or Linear refuses the call, the post falls back to the PR, noted with Linear's reason. `--channel ticket` pins the ticket and refuses, rather than falls back, when it cannot be used.
- `chat`: asked in the session, only when someone can answer there. Chat is unreachable when `MUGGLE_UNATTENDED=1` or `CI` is set, or when `chatQuestions=never`; the post then falls back to the document, noted.

`post` prints one of these status lines first; `DECISION-CHAT` is followed by the question to ask:

- `DECISION-POSTED id=<id> channel=pr comment=<n> url=<url>`
- `DECISION-POSTED id=<id> channel=spec doc=<path> push=required`
- `DECISION-POSTED id=<id> channel=ticket issue=<identifier> url=<comment url>`
- `DECISION-CHAT id=<id>`

A fallback appends ` fallback-from=<channel>` to the line and renders `_Asked here because <reason>._` in the decision.

The slot's `state.md` tells `post` where to look: `Spec document:`, `Ticket:` and `Working tree:`, all under `## Pre-flight answers`. `post` picks the slot working tree whose origin and branch match the PR.

## After posting

- `channel=pr`: end the turn. The watcher resumes the blocked work on the answer.
- `channel=spec push=required`: the block is written under `## Open decisions` in the working tree's spec file. Commit and push it per [`push-to-branch.md`](vcs/common/push-to-branch.md) before the work waits. When the push fails, re-post with `--channel pr --fallback-reason "<why>"`; that replaces the record and removes the block from the working-tree file. The commit that added the block is still unpushed: commit the removal, or reset that commit, before the next push, so no push publishes a block nothing reads. When `post` warns that it could not remove the block, remove it from the file the warning names the same way.
- `channel=ticket`: the decision is a comment on the Linear issue. Keep working on what the decision does not block, report the issue link, and end the turn once nothing else is left: the watcher resumes the blocked work on the answer, as it does for a spec post. `LINEAR_API_KEY` must be set where the watch loop runs too, or the loop cannot see the answer.
- `fallback-from=ticket` on a `channel=pr` line: the decision is on the PR, so follow `channel=pr`. `post` prints the report line under the status line, `**Decision fallback:** <id> — asked on the PR instead of the ticket because <fallbackReason>`; copy it verbatim into the closing message that ends the turn, at a held case too, and onto the audit trail's `Missing:` line. With a ticket recorded and `LINEAR_API_KEY` unset, raise the `owner-linear-api-key` owner request once, posted with `--channel pr`: the ticket it would go to is the one that cannot be reached.
- `DECISION-CHAT`: no record is written, and the lines printed under it are the question to ask. Ask in chat with the question tool ([host equivalents](host-tool-equivalents.md)), carrying the decision's shape from those lines: question, options, default, what it blocks, and when the default applies. Never answer it with a line in the report or a note on the PR. The question tool is allowed in an active muggle-do slot only on a turn that printed `DECISION-CHAT`; chat is the one channel in which a muggle-do cycle asks in the session.

## Answers

- PR comment: tick a single box, or reply `/muggle <n>`. A decision posted with `--thread` also takes `/muggle <n>`, `/muggle other: <text>` or the id-qualified form as a reply in any thread carrying its copy, from the same authors, written after the decision; the newest answer across the conversation and those threads wins, and the receipt goes on the conversation. Free text in the thread answers nothing: it is review feedback, addressed like any thread reply.
- Spec block: tick a single box and commit it to the branch.
- Ticket: reply in the decision's thread with `/muggle <n>` or `/muggle other: <text>`. A top-level bare reply counts only when it was the sole ticket decision open on that issue when written, counting every PR's decisions there; `/muggle <id> <n>` anywhere on the issue, or id-qualified on the PR, answers that decision, unless another PR's open decision on the issue carries the same id, when only a reply in its thread does. Each decision's `Decision` line names its PR. When the decision is not among the issue's first 100 comments, only replies in its thread count, and `muggle decision read` warns. Any member of the Linear workspace can answer on the ticket; a comment Linear names no user for, such as one synced in from another tool, never answers. The first eligible answer wins, and one receipt reply lands in the thread.
- PR and spec channels: reply `/muggle <id> <n>` or `/muggle <id> other: <text>` on the PR. A bare `/muggle <n>` never answers a spec block.
- Replies count by their text outside `>` quote lines. A quote-reply with an answer command under the quote answers; text under the quote that is not an answer command is feedback, addressed like any conversation comment, and answers nothing in any channel.
- Chat: answered in the session through the question tool; it writes no record, so no reply on the PR answers it and no watcher dispatches it. Apply the answer in the same turn through the call site's Answers handler, as if it were dispatched with that choice.

`muggle decision read` reports a Linear error as a warning and exits 0; the decision stays open for the next read.

The agent never ticks a box: it commits the block `post` wrote and nothing else, and the owner's tick is the answer.

When `muggle decision read` settles a spec decision, it marks the block `Decided: <n> — <option>.` in the working tree's spec file. Commit that file before the resumed work starts; the commit goes out with that work's next push, or is pushed on its own per [`push-to-branch.md`](vcs/common/push-to-branch.md) when the resumed work pushes nothing.

The watcher wakes when the PR head moves and a spec block shows one ticked box. `muggle decision read` settles the decision.
