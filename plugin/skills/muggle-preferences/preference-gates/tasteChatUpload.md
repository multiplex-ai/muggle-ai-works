# `tasteChatUpload`

Controls whether the taste profile's chat-derived preferences, those backed by a `ChatChoice` signal that Muggle Watch captured from coding-agent chat, are uploaded with the rest of the profile. Only `always` sends them, through the same screen as every other preference: secrets, tokens, private keys, emails and password-like values redacted and profanity masked in every statement, scope, example and evidence excerpt. `ask` and `never` keep them on this machine. Way-of-working preferences never leave the machine, whatever this is set to. It changes nothing unless the profile is uploaded, which `tasteProfileUpload` gates. Fires in `/muggle-taste-profile` after an upload that kept chat-derived preferences local (`keptLocalChatPreferenceCount` > 0).

**Picker 1** — header `Chat upload`, question `"Upload the <n> preferences learned from your chat too? They go through the same screen as the rest: secrets and emails redacted, profanity masked. Way-of-working preferences stay on this machine either way."`
- `Upload them` — `Send them with your profile from now on; you can delete the profile remotely any time.` → `always`
- `Not now` — `Keep them on this machine.` → `ask`
- `Never` — `Keep them on this machine and don't ask again.` → `never`

**Picker 2 — overrides shared template.** Skipped: save the Picker 1 value, `ask` included, so the question is not repeated. On `Upload them`, call `muggle-remote-taste-profile-upload` again so they are sent now.

**Silent action**
- `always` → `Uploading your chat-derived taste with the profile`
- `ask` → `Keeping your chat-derived taste on this machine`
- `never` → `Keeping your chat-derived taste on this machine`
