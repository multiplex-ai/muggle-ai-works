# `decisionChannel`

Where a decision posted with `muggle decision post` lands. Allowed values: `chat` / `im` / `document`. Default `document`.

**Not gated.** No skill fires this key and it has no picker or silent footer. The decision flow reads the saved value where it posts a decision ([decision channels](../../_shared/decision-channels.md)).

## Under `document`

The decision is written into a document, and [`decisionDocument`](decisionDocument.md) says which one.

## Under `chat`

The decision is asked in the session, when someone is there to answer.

## Under `im`

The decision is posted to the Slack channel connected to the change's Muggle Test project. It falls back to the document, noted, when the change resolves no single project, the project has no Slack connection or channel, or the post fails.

`ticket` is not a value.
