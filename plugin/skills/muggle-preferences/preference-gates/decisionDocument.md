# `decisionDocument`

Which document carries a decision when [`decisionChannel`](decisionChannel.md) is `document`. Allowed values: `auto` / `spec` / `pr` / `ticket`. Default `auto`.

**Not gated.** No skill fires this key and it has no picker or silent footer. The decision flow reads the saved value where it posts a decision ([decision channels](../../_shared/decision-channels.md)). Under `decisionChannel = chat` it picks the document a decision falls back to when no one can answer in chat.

## Under `auto`

The change's spec document when the slot records one in the PR's repo and it exists at the PR head; otherwise the pull request, with the fallback noted when the slot recorded a spec document that could not be used.

## Under `spec`

The change's spec document; when it cannot be used, the pull request, with the fallback always noted.

## Under `pr`

The pull request.

## Under `ticket`

A comment on the Linear issue the slot's `Ticket:` line names, posted with `LINEAR_API_KEY`, the agent's own key. With no ticket recorded, no key, or a refusal from Linear, the decision is asked on the pull request, with the fallback noted. Answers are replies in the comment's thread.
