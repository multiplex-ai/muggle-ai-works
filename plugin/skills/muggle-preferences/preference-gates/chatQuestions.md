# `chatQuestions`

Whether the agent may ask the user anything in chat during Muggle work. Allowed values: `ask` / `never` — there is no `always`. Default `ask`.

**Not gated.** No skill fires this key and it has no picker or silent footer. Works' hooks enforce it, and only a value set in the user's own `~/.muggle-ai/preferences.json` switches it on, because `never` also approves permission prompts.

## Scope

`never` applies while the session does Muggle work: from a Muggle skill's invocation until the user's next prompt, and for as long as a muggle-do slot is active. In any other session, or once the user moves on to something else, question popups, closing questions and permission prompts reach the user as if the key were `ask`.

## Under `never`

- **No question tool.** Every question-tool call is denied. The run takes the best-effort default — the gate's shipped default, else the option a skill marks recommended, else the option that changes nothing outside the session — and records `Defaulted: <question> → <choice> (<reason>)`. An up-front batch under [`frontloadQuestions`](frontloadQuestions.md) is defaulted the same way.
- **No closing question.** A turn whose last line ends on `?` or opens with `needs input:` is held until it ends on a report. A decision only the user may make (merging, paying, posting publicly, deleting user data, waiving a failing test) is never defaulted: it stays undone and is stated as `Open: <decision>`. With a muggle-do slot active it is posted with `muggle decision post` into the owner's channel instead ([decision channels](../../_shared/decision-channels.md)).
- **No permission pause.** The host's permission prompt for a tool call is answered with allow.

## Under `ask`

Questions and permission prompts reach the user as each skill and the host decide. A muggle-do slot still moves its questions to the PR.
