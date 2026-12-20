# Custom discipline taste

How this user likes work a custom discipline covers (slide decks, podcast audio, a printed catalogue) made and judged, read from the profile on this machine. No upload or sign-in is needed. The session lists each custom discipline's name, `td_` id and covers line; `muggle-local-taste-discipline-list` returns them too.

**Read** before making, revising or judging work a covers line names: `muggle-local-taste-profile-get` with `disciplines: ["<its td_ id>"]`, which returns that discipline plus General preferences. Use `userSection` and, when the session has a Muggle Test `projectId`, that project's section.

**Apply** a preference only where its `appliesWhen` matches the work at hand; skip it when unsure. Each row is a terse rule; when it alone does not settle whether or how it applies, read its context entry — the same tool with `contextPreferenceIds` naming that row's `id` — for its context, examples and evidence. A check that judges such work reviews it against the rows, as the video check does.

**Record** once the work is made: `muggle-local-taste-application-record` with the `id` of each preference you applied, `consumer: "CodingAgent"`, `outcome: "Applied"` and `ref` the file or its source. None applied → record nothing. The record stays on this machine. When the user corrects the work, record the correction with `muggle-local-taste-signal-append`, `discipline` set to the `td_` id.

**Precedence**, highest first:

1. The user's instruction in the session.
2. The repository's written standards (`CLAUDE.md`, `AGENTS.md`, the playbook for that work, contributing docs).
3. The project section's taste.
4. The user-wide section's taste.

**Runs.** A custom discipline is never served to a Muggle Test run; a lesson reaches runs only through General.

No profile, nothing that matches, or a failed read: carry on without asking or reporting it.
