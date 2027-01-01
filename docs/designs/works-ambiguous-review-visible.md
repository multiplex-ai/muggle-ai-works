# Ambiguous review escalations on the PR

An address-reviews round that classifies a review or conversation comment **ambiguous** posts a decision on the PR, with a copy in each thread the reviewer commented in, and the watcher resumes the round when the owner answers. A reply that rejects the proposal the loop just posted in the same thread is actionable, not ambiguous.

## Failure

Step 3 of `plugin/skills/do/address-reviews.md` adds an ambiguous review's id to `last_seen.escalated_review_ids`, defers its threads with `MUGGLE_REPLY_SKIP` and prints a session-only message; `classify.md` says "ambiguous: no bot reply". Nothing reaches GitHub. The watcher's dispatch excludes escalated ids, so the reviewer sees the comment ignored while the watch keeps running.

On multiplex-ai/muggle-ai-teaching-service#672 the owner replied in a thread "Not feeling like the right fix. Fixing one problem while creating new." The round classified it ambiguous against the example "this is wrong with no target or direction". It had both: the target was the fix the loop had just proposed in that thread, the direction was to drop it because it adds a problem.

## Approach

### Classification

`classify.md` gains a rule and a worked example. A thread reply's target includes the loop's latest reply in that thread. A reply that rejects that reply's proposal ("not the right fix", "this creates a new problem", "no, don't do that") is **actionable**: withdraw the proposal, find a fix that avoids the problem the reviewer named, and say in the reply which problem the withdrawn proposal introduced. The ambiguous example "this is wrong with no target or direction" is narrowed to a comment with no referent in its thread either.

### Escalation

For each ambiguous review, Step 3 posts one decision:

```sh
muggle decision post --slot <abs slot> --repo <owner/repo> --pr <n> --id review-<review id> \
  --channel pr --thread <line comment id> [--thread <line comment id> ...] \
  --question "Review <review id> from <login> reads two ways: \"<quoted comment>\". Which did you mean?" \
  --option "<interpretation 1> — muggle-do <what it changes>" \
  --option "<interpretation 2> — muggle-do <what it changes>" \
  --option "leave as is — muggle-do replies in the thread and changes nothing" \
  --blocks reviews
```

- A body-only review posts the same decision without `--thread`. An ambiguous conversation comment posts `conversation-<comment id>`, its question quoting and linking the comment.
- The id still goes into `escalated_review_ids` / `escalated_conversation_comment_ids`, which keeps the watcher from re-dispatching it and flags the `reviews_escalated` block. The block's reminder already skips the PR copy when an open decision stands (`blocked-reminder.md`).
- `MUGGLE_REPLY_SKIP` still defers the thread, with reason `decision review-<review id> posted`: the reply `post` writes is made by the CLI, which the reply-recording hook does not see.
- The session message (`escalation.md`, ambiguous section) shrinks to one line per decision: id, review, link.

### CLI: `--thread`

`muggle decision post --thread <review comment id>` (repeatable; refused unless the decision resolves to `--channel pr`):

1. Posts the decision comment on the PR, as today.
2. Replies under each named review comment (`POST repos/<repo>/pulls/<n>/comments/<id>/replies`) with the question, the options as a numbered list without checkboxes, and `Reply /muggle <n> here, or answer on the decision: <url>.`, signed with `signLoopBody`, so the thread's newest comment carries the loop marker.
3. Records `threadCommentIds` on the decision record in `last_seen.json`.

A recorded id re-posts nothing, threads included. A thread reply that fails is a warning on stderr; the decision comment stands, and the decision is still answerable there.

`muggle decision read`, for a record with `threadCommentIds`, also reads the PR's review comments (`GET repos/<repo>/pulls/<n>/comments`, paginated) and takes replies whose `in_reply_to_id` is one of those ids, written after the decision, by an author who may answer (the PR's author, OWNER, MEMBER, COLLABORATOR; never a bot or muggle), whose text outside `>` quote lines opens `/muggle <n>`, `/muggle other: <text>` or the id-qualified form. They join the existing candidates; the newest answer wins, as it does across channels today. The receipt goes where it goes today, on the decision comment's thread of the conversation.

### Watch projection

`pr-watch-state.jq` leaves a thread whose newest comment is a `/muggle` command out of `unanswered-thread-comments`, as it already leaves such conversation comments out of `conversation-comment-ids`. The new comment still moves `latest-comment`, so the loop wakes and the tick's Step 3.6 reads the answer; it never dispatches the command as feedback. `unresolved-threads.md` and address-reviews Step 1(b) state the same rule.

### Answer

`blocks=reviews` joins the Step 3.6 dispatch list (`contract.md`) and input-routing mode 0, routed to a new **Resuming on an answer** section of `address-reviews.md`:

1. Parse the id: `review-<id>` or `conversation-<id>`. When that id is no longer escalated, the decision is stale — a later round already addressed the thread — and the cycle does no work; respawn.
2. Remove the id from its escalated list (whole-file rewrite).
3. `leave as is` → one loop-marked reply per thread (top-level for body-only and conversation) saying nothing changes; fold body-only ids into `lastBodyReviewId`.
4. An interpretation, or `other: <text>` → Steps 0 and 4–7 with the review or comment as the work set, classified actionable, the chosen interpretation as its requirement. Each reply names the interpretation it acted on.
5. Respawn per `respawn-watcher.md`.

A reviewer who answers with free text in the thread instead is giving feedback: the thread turns actionable under a new review id, and the round addresses it with the thread's history. Step 5 of that round removes the original review id from `escalated_review_ids` once its thread has a loop-marked reply; the decision left open goes stale and step 1 above makes a later tick on it a no-op.

## Files

| File | Change |
| :--- | :----- |
| `src/cli/decision.ts`, `src/cli/decision-types.ts` | `--thread` flag |
| `src/pr-decision/decisionService.ts`, `decisionGithub.ts`, `decisionAnswer.ts`, `decisionStore.ts`, `types.ts`, `constants.ts` | thread replies on post, thread answers on read, `threadCommentIds` on the record |
| `src/test/pr-decision/decisionCli.test.ts`, `decisionAnswer.test.ts` | post with threads, refusal off the PR channel, idempotent re-post, thread answers (eligible, ineligible, older than the decision, quote-only) |
| `plugin/scripts/pr-watch-state.jq` + its fixture test | thread `/muggle` answers out of `unanswered-thread-comments` |
| `plugin/skills/do/address-reviews.md` | Step 3 posts decisions; Step 1(b) answer-command rule; Step 5 clears a superseded id; resume section |
| `plugin/skills/_shared/pr-followup-helpers/classify.md` | rejection-of-own-proposal rule and example; ambiguous reply shape is a decision |
| `plugin/skills/do/input-routing.md`, `muggle-pr-followup/contract.md` | `reviews` directive |
| `plugin/skills/muggle-pr-followup/state-schemas.md` | `reviews` in the `blocks` list, `threadCommentIds`, escalated-id clearing |
| `plugin/skills/muggle-pr-followup/output-templates/escalation.md`, `blocked-reminder.md` | decision shape, reminder reference is the decision |
| `plugin/skills/_shared/decision-channels.md` | thread answers |
| `plugin/skills/_shared/vcs/github/unresolved-threads.md`, `do/per-comment-replies.md`, `muggle-do/SKILL.md` | ambiguous path wording |
| `src/test/skills/pr-followup-tracking-flow.test.ts`, `decision-rules-contract.test.ts` | contract assertions for the new wording and directive |

## Decisions

- **Decision on the PR channel, pinned.** The reviewer spoke on the PR; a spec-document block or a Linear comment would move the question away from them, and chat does not reach a watcher-dispatched round. Rejected: following `decisionChannel` / `decisionDocument`.
- **Decision comment plus a thread copy, one record.** The copy makes it visible where the reviewer commented; the comment keeps ticks, defaults, receipts and the loop's existing wake. Rejected: a thread-only decision, which needs the loop to poll review-comment bodies for ticks and `read` to parse them — three surfaces changed for the same visibility.
- **Thread answers settled by `read`.** One answer path, one receipt, one dispatch. Rejected: letting address-reviews treat a thread `/muggle` reply as the answer, which leaves the record open and a later tick able to dispatch it again.
- **No default.** The interpretation is what the classifier judged it could not guess; applying one on a timer acts on that guess. Rejected: `--default 1 --default-after 24h`.
- **`leave as is` as an option.** A reviewer may only have been thinking aloud; without it the only way to close the decision is to pick a change.
- **`reviews` as the directive; no CLI enumeration.** `--blocks` is free text in the CLI, so the directive lives in routing docs and their contract tests only.
- **Escalated ids stay.** They already drive the watcher's exclusion and the `reviews_escalated` block; the decision adds visibility and a way out, not a second record of the same state.

## Out of scope

- GitLab: the decision CLI is GitHub-only, so an ambiguous GitLab discussion keeps today's path.
- The design-adjustment escalation keeps its session message.
- A never-block eval case for this path: those cases live in the brain repository.
