# `tasteProfileUpload`

Controls whether `/muggle-taste-profile` uploads the distilled taste profile — a short summary of how the user likes products to look and behave, user-wide and per Muggle project. Muggle Test runs use its product taste as guidance when they explore and judge; Code taste is stored with it, is never served to runs, and is what coding agents read from the local copy. Fires after the profile is built or rebuilt, before `muggle-remote-taste-profile-upload`. Each preference carries its context and up to three short excerpts of the feedback behind it, review comments from private repositories included, so the user and whatever applies it can check the conclusion. The profile, excerpts included, is screened for secrets, tokens, private keys, emails and password-like values before it leaves the machine, and profanity is masked in the uploaded copy; the rest of the signal journal never does. Way-of-working preferences, and what the profile records about its own effect, never leave the machine; chat-derived preferences stay too unless [`tasteChatUpload`](tasteChatUpload.md) is `always`. An upload that would drop more than a quarter of a section's preferences or supporting signals from the server copy is held until the user confirms it. A declined profile stays local.

**Picker 1** — header `Taste profile`, question `"Upload your taste profile? Test runs judge your app by it, and your code taste is stored with it. Each preference keeps short quotes of your feedback as evidence; everything is screened for secrets and emails first, and the rest of your signals stay on this machine."`
- `Upload it` — `Send the screened profile; you can delete it remotely any time.` → `always`
- `Ask me next time` — `Upload this once and ask again after the next rebuild.` → `ask`
- `Keep it local` — `Never upload; the profile stays on this machine.` → `never`

Both `Upload it` and `Ask me next time` upload this time: call the tool with `hasUserApprovedThisUpload: true`, whatever Picker 2 saves.

**Silent action**
- `always` → `Uploading your screened taste profile`
- `ask` → `Asking before uploading your taste profile`
- `never` → `Keeping your taste profile on this machine`
