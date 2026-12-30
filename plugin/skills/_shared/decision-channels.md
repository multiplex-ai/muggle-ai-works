# Decision channels

A decision posted with `muggle decision post` lands in the owner's channel. The agent posts it once and follows what `post` prints; it never picks the channel itself. One decision, one place: `post` is idempotent per id, so a recorded id is returned as posted whatever the current preference says.

## Channels

`decisionChannel` is `chat`, `im` or `document`, default `document`. `decisionDocument` is `auto`, `spec` or `pr`, default `auto`.

- `auto`: the spec document when the slot records one in the PR's repo and it exists at the PR head; otherwise the PR. The fallback is noted when the slot recorded a spec document `post` could not use, and silent when it recorded none.
- `spec`: as `auto`, but the fallback to the PR is always noted.
- `pr`: the pull request.
- `im`: posted to the Slack channel connected to the change's Muggle Test project, whether or not anyone is in the session. It falls back to the document, noted, when the change resolves no single project, the project has no Slack connection or channel, the run is not signed in to Muggle, the decision has no `--default`, or the post fails.
- `chat`: asked in the session, only when someone can answer there. Chat is unreachable when `MUGGLE_UNATTENDED=1` or `CI` is set, or when `chatQuestions=never`; the post then falls back to the document, noted.

`post` prints one of these status lines first; `DECISION-CHAT` is followed by the question to ask:

- `DECISION-POSTED id=<id> channel=pr comment=<n> url=<url>`
- `DECISION-POSTED id=<id> channel=spec doc=<path> push=required`
- `DECISION-POSTED id=<id> channel=im url=<permalink>`
- `DECISION-CHAT id=<id>`

`url=` is empty when Slack minted no permalink; the decision is still posted. A fallback appends ` fallback-from=<channel>` to the line and renders `_Asked here because <reason>._` in the decision.

The slot's `state.md` tells `post` where to look: `Spec document:` and `Working tree:`, both under `## Pre-flight answers`. `post` picks the slot working tree whose origin and branch match the PR.

## After posting

A line ending in `fallback-from=<channel>` owes a report whatever channel it names: read `fallbackReason` from the decision's record in the slot's `last_seen.json`, and put `**Decision fallback:** <id> — asked on <channel the line names> instead of <fallback-from> because <fallbackReason>` in the cycle's closing message, including a closing message that ends the turn at a held case. Then follow the rule of the channel the line names:

- `channel=pr`: end the turn. The watcher resumes the blocked work on the answer.
- `channel=im`: nothing to push and nothing to ask; the decision waits in Slack. End the turn as for `channel=pr`: the watcher resumes the blocked work on the answer.
- `channel=spec push=required`: the block is written under `## Open decisions` in the working tree's spec file. Commit and push it per [`push-to-branch.md`](vcs/common/push-to-branch.md) before the work waits. When the push fails, re-post with `--channel pr --fallback-reason "<why>"`; that replaces the record and removes the block from the working-tree file. The commit that added the block is still unpushed: commit the removal, or reset that commit, before the next push, so no push publishes a block nothing reads. When `post` warns that it could not remove the block, remove it from the file the warning names the same way.
- `DECISION-CHAT`: no record is written, and the lines printed under it are the question to ask. Ask in chat with the question tool ([host equivalents](host-tool-equivalents.md)), carrying the decision's shape from those lines: question, options, default, what it blocks, and when the default applies. Never answer it with a line in the report or a note on the PR. The question tool is allowed in an active muggle-do slot only on a turn that printed `DECISION-CHAT`; chat is the one channel in which a muggle-do cycle asks in the session.

## Answers

- PR comment: tick a single box, or reply `/muggle <n>`.
- Spec block: tick a single box and commit it to the branch.
- PR and spec channels: reply `/muggle <id> <n>` or `/muggle <id> other: <text>` on the PR. A bare `/muggle <n>` never answers a spec block.
- Slack: click an option in the message, or reply `/muggle <id> <n>` on the PR. A bare `/muggle <n>` never answers a Slack decision. The first answer wins, in either place. When a reply or the default settles it, `muggle decision read` marks the Slack message answered; if Slack recorded a click first, the click is the answer.
- Replies count by their text outside `>` quote lines. A quote-reply with an answer command under the quote answers; text under the quote that is not an answer command is feedback, addressed like any conversation comment, and answers nothing in any channel.
- Chat: answered in the session through the question tool; it writes no record, so no reply on the PR answers it and no watcher dispatches it. Apply the answer in the same turn through the call site's Answers handler, as if it were dispatched with that choice.

The agent never ticks a box: it commits the block `post` wrote and nothing else, and the owner's tick is the answer.

When `muggle decision read` settles a spec decision, it marks the block `Decided: <n> — <option>.` in the working tree's spec file. Commit that file before the resumed work starts; the commit goes out with that work's next push, or is pushed on its own per [`push-to-branch.md`](vcs/common/push-to-branch.md) when the resumed work pushes nothing.

The watcher wakes when the PR head moves and a spec block shows one ticked box, and on each answered or defaulted Slack decision it watches. `muggle decision read` settles the decision.
