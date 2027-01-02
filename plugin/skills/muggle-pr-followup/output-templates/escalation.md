# Escalation messages

Emitted by `muggle-do` in address-reviews mode. One per invocation, at most. Anchored here so wording stays consistent.

## Ambiguous escalation

GitHub — each ambiguous review or conversation comment already carries its decision on the PR, so the message points at them, one line each:

```
**Review-followup escalation — <owner>/<repo>#<n>**

<count> comment(s) read more than one way; each is a decision on the PR:
- review-<id> — review #<id> from <login>: <decision-url>
- conversation-<id> — comment from <login>: <decision-url>
```

A decision whose post failed gets its line with `not posted: <reason>` in place of the link.

GitLab — no decision is posted, so the message carries the discussions:

```
**Review-followup escalation — <owner>/<repo>!<iid>**

I can't act on <count> discussion(s) without your input. Listed below; answer on GitLab by replying on the discussion with clearer direction.

Discussion <id> from <username>:
- <file>:<line> — <body>

[Repeat per ambiguous discussion in the batch.]
```

## Design-adjustment escalation

```
**Design-adjustment needed — <owner>/<repo>#<n>**

While addressing review #<id>, the cycle surfaced a conflict with the current design:

  <one-paragraph description of the conflict>

This is beyond a routine code change. Confirm the design intent on GitHub — reply on the review's thread, or submit a new review — before I retry.
```
