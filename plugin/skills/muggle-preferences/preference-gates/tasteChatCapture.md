# `tasteChatCapture`

Controls whether Muggle Watch captures the user's product, writing and way-of-working choices, rejections in their own words, from Claude Code chat into the local taste journal. It needs Muggle Watch (`muggle watch install`), reads only what the user types or picks from the opt-in on, screens it for secrets and personal data, and runs a small model on the user's own agent allowance. Nothing from chat is uploaded unless [`tasteChatUpload`](tasteChatUpload.md) is `always`. Only `always` captures; `ask` and `never` read nothing. Asked once, by `muggle init` or `/muggle-upgrade`.

**Picker 1** — header `Chat capture`, question `"Capture your choices from coding-agent chat? It needs Muggle Watch (muggle watch install), reads only what you type from now on, runs a small model on your own agent allowance, and uploads nothing from chat unless you allow it."`
- `Capture my choices` — `Record what you choose and turn down on this machine; turn it off or delete it any time.` → `always`
- `Not now` — `Leave your chat unread.` → `ask`
- `Never` — `Leave your chat unread and don't ask again.` → `never`

**Picker 2 — overrides shared template.** Skipped: save the Picker 1 value, `ask` included, so the question is not repeated.

**Silent action**
- `always` → `Capturing your choices from chat`
- `ask` → `Asking before capturing choices from chat`
- `never` → `Leaving your chat unread`
