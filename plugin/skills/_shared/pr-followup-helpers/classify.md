# Classify

Classify the **review as a unit** — but reply per line comment (threaded), not per review.

## Pre-check: self-loop filter

GitHub auto-creates a synthetic review every time the agent posts `POST /comments/<id>/replies`. In single-account workflows the loop posts under the PR author's own identity, so that synthetic review is indistinguishable from a human's thread reply by author or structure alone — both are reply-only wrappers. The **loop signature** is what separates them (see [`loop-signature.md`](loop-signature.md)).

A review is a **self-loop** iff **every** line comment under it is a reply (`in_reply_to_id != null`) **and** carries the loop marker `<!-- muggle-do:bot -->`.

If any comment in a reply-only wrapper **lacks** the marker, it is a **human follow-up** on an existing thread — not a self-loop. It carries reviewer intent; treat it as actionable and address it in this round (the caller's unresolved-thread sweep picks up the thread context).

Self-loops bypass the actionable/ambiguous decision entirely. Action: skip silently — a body-only echo folds its id into `lastBodyReviewId`; a line-comment echo already drops out of the actionable set via the marker. No push, no reply, no resolve-reminder, no escalation, no entry in `escalated_review_ids`. Telemetry: emit one `cycle` event with `outcome: "self-loop-skip"`.

Only reviews that survive the self-loop check proceed to classify below.

## Actionable vs ambiguous

| Class | Signal | Action |
| :---- | :----- | :----- |
| **actionable** | Review names at least one concrete change or asks an answerable question. Soft phrasing counts when there's a concrete referent. | Treat as amended requirements; run **one** implementation cycle for the whole review; reply **threaded per line comment** referencing the new SHA (top-level only when the review is body-only). |
| **ambiguous** | No actionable signal — pure vibes, contradictory, or depends on knowledge the loop can't access. | Escalate once: a decision on the PR whose options are the competing interpretations plus **leave as is**; pause that review. |

Default to **actionable**. CI catches wrong attempts; reviewers correct on the next round. Escalation is a round-trip with an absent user — reserve it.

A thread reply's target includes the loop's newest reply in that thread. A reply that rejects the proposal the loop just posted there ("not the right fix", "this creates a new problem", "no, don't do that") is **actionable**, its target that proposal: withdraw it, find a fix that avoids the problem the reviewer named, and say in the reply which problem the withdrawn proposal introduced.

Classification decides only whether to act. How much of the cycle runs is decided later, by the caller, from the diff the work produced — never from how the review was worded or how many comments it carried.

Reply shape (all replies for one review reference the same SHA):

- **threaded** (default): `Done in <sha> — <attribution>. (Review #<review_id>, cycle <status>.)`
- **top-level** (fallback, body-only reviews): `Re: review #<review_id> — addressed in <sha>, cycle <status>.`
- **ambiguous**: no reply of its own. The decision's copy, which `muggle decision post --thread` posts in each of the review's threads, is what the reviewer sees there.

## Worked examples — Actionable

| Review (summarized) | Why actionable |
| :------------------ | :------------- |
| 3 comments: "rename `fooBar` to `foo_bar`", "use `const` here", "fix this typo" | Three concrete edits |
| 1 comment: "could the procedure be simpler?" | Soft-phrased but the intent is clear — simplify |
| Review body: "Two things: extract validation into a helper, add a null check before the lookup." + 0 line comments | Two concrete directives in the body |
| 4 comments: "why this approach?", "is this called from X?", "does this need to handle empty array?", "what's the perf here?" | All questions, each answerable |
| 1 comment: "rewrite this module — the architecture doesn't match the spec" | Substantive rebuild, but direction is clear |
| 1 comment: "I'd lean toward the bar.ts pattern" | Concrete referent (bar.ts) — apply that pattern |
| Thread reply under the loop's proposed fix: "Not feeling like the right fix. Fixing one problem while creating new." | The target is the loop's proposal in that thread, the direction is to drop it for a fix that adds no new problem — withdraw it and reply naming the problem it introduced |

## Worked examples — Ambiguous

| Review (summarized) | Why ambiguous |
| :------------------ | :------------ |
| 1 comment: "👀" / "hmm" / ":thinking:" | No signal at all |
| 1 comment: "this is wrong" with no target or direction — nothing in its thread either, not even a loop reply it could be rejecting | Asserts a problem but doesn't propose a fix |
| 2 comments: "use X" + "but actually don't use X" | Self-contradicting |
| 1 comment: "we discussed this offline — please address" | References context the loop doesn't have |
| 1 comment: "won't this break the prod migration we did last week?" | Implicit change request gated on knowledge the loop can't access |
| Mixed: 2 concrete directives + 1 "rethink the whole approach" | The "rethink" subverts the others; escalate to confirm scope |

Escalate per the caller's procedure: add the review id to `escalated_review_ids` and post one decision on the PR for it. Only that review pauses; the rest of the PR's feedback keeps being addressed.

## Conversation comments

A top-level PR comment (Conversation tab) is classified on its own, as a body-only review is, with one extra class. The Conversation tab carries talk that asks nothing of the PR, and escalating it would pause the PR over a "thanks".

| Class | Signal | Action |
| :---- | :----- | :----- |
| **actionable** | Same as a review: a concrete change or an answerable question about the PR. | Address in the round; reply with one top-level comment that quotes and links it. |
| **informational** | Asks nothing: thanks, LGTM, a status or merge-timing note, an exchange between other people. | No reply, no escalation; folded into `lastConversationCommentId`. |
| **ambiguous** | Addresses the PR but carries no actionable signal (the ambiguous table above). | Escalate: add the id to `escalated_conversation_comment_ids` and post one decision on the PR for it. |

The self-loop pre-check does not apply: the watcher already drops every comment muggle posted, so none reaches classification.

## Borderline rule

If you can paraphrase the review's intent as **"do X"** (X concrete) → actionable. Pick the best interpretation; dispatch.

If you can only paraphrase as **"the reviewer is dissatisfied but I can't tell with what"** → ambiguous.

Mixed ("3 concrete + 1 dissatisfaction") usually splits: action the concrete; ask about the dissatisfaction in the reply summary. Pure ambiguity means *nothing* in the review is actionable.
