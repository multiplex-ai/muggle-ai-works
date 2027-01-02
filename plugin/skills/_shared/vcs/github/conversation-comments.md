# PR conversation comments

Top-level comments on the PR's Conversation tab — GitHub's issue comments, outside any review or thread. For the watcher's dispatch trigger and the address-reviews work set.

```bash
gh api repos/<owner>/<repo>/issues/<n>/comments --paginate \
  --jq '.[] | {id: .id, body: .body, ownText: (.body | split("\n") | map(select(test("^ *>") | not)) | join("\n")), author: .user.login, authorType: .user.type, createdAt: .created_at, url: .html_url}'
```

`ownText` is the body without its `>` quote lines: what the author wrote, apart from what a quote-reply copied. Classify and address a comment by its `ownText`.

A comment is **actionable** when all hold:

- `id > last_seen.lastConversationCommentId`
- `id` not in `last_seen.escalated_conversation_comment_ids`
- not posted by muggle: its `ownText` carries no `<!-- muggle-` marker (the loop marker `<!-- muggle-do:bot -->`, `<!-- muggle-works:signature -->`, the walkthrough and PR-section markers) and no visible Muggle Works signature link — see [`../../pr-followup-helpers/loop-signature.md`](../../pr-followup-helpers/loop-signature.md). A human quote-reply copies the quoted post's marker and signature, so quoted lines never count.
- feedback, not only an answer: its `ownText` has non-blank text and does not open with a decision-answer command (`muggle <n>`, `muggle other: <text>`, `muggle <id> <n>` or `muggle <id> other: <text>`, slash-prefixed). A quote-reply to a decision comment with text under the quote is feedback: the decision is settled by its tick or answer command, and the text under the quote is addressed like any comment. A quote-reply with nothing under the quote, or with only an answer command, is an answer only.
- not a bot: `authorType` is not `Bot`, the login does not end in `[bot]`, and it is not `github-actions`
- `author` is in the resolved reviewer allow-list

The watch loop applies the same exclusions in `scripts/pr-watch-state.jq` (`muggle_posted`, `bot_authored`, `has_own_text`, `is_muggle_command`); that file is the definition, this list mirrors it. It applies `is_muggle_command` to a review thread's newest comment too, which answers a decision copied into the thread ([`unresolved-threads.md`](unresolved-threads.md)).

Issue comments have no threading: GitHub offers no reply endpoint, and the loop never edits a human's comment. Each one is answered with its own loop-signed top-level PR comment that quotes and links it.

Issue-comment ids are a sequence of their own, separate from review and review-comment ids, which is why they keep their own watermark rather than sharing `lastBodyReviewId`.
