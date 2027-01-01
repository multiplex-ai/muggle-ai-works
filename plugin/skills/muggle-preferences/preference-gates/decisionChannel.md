# `decisionChannel`

Where a decision posted with `muggle decision post` lands. Allowed values: `chat` / `document`. Default `document`.

**Not gated.** No skill fires this key and it has no picker or silent footer. The decision flow reads the saved value where it posts a decision ([decision channels](../../_shared/decision-channels.md)).

## Under `document`

The decision is written into a document, and [`decisionDocument`](decisionDocument.md) says which one.

## Under `chat`

The decision is asked in the session, when someone is there to answer.

`im` is not a value. `ticket` is not a value of `decisionChannel`; it is `decisionDocument=ticket`, a document kind.
