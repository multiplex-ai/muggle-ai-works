# Code taste

How this user likes code written, read from the profile on this machine. No upload or sign-in is needed.

**Read** before writing or judging code: `muggle-local-taste-profile-get` with `disciplines: ["Code"]`, which returns Code plus General preferences. Use `userSection` and, when the session has a Muggle Test `projectId`, that project's section.

**Apply** a preference only where its `appliesWhen` matches the work at hand; skip it when unsure. Each row is a terse rule; when it alone does not settle whether or how it applies, read its context entry — the same tool with `contextPreferenceIds` naming that row's `id` — for its context, examples and evidence.

**Record** once the work is written: `muggle-local-taste-application-record` with the `id` of each preference you applied, `consumer: "CodingAgent"`, `outcome: "Applied"` and `ref` the pull request, branch or file. None applied → record nothing. The record stays on this machine.

**Precedence**, highest first:

1. The user's instruction in the session.
2. The repository's written standards (`CLAUDE.md`, `AGENTS.md`, lint and style config, contributing docs).
3. The project section's taste.
4. The user-wide section's taste.

No profile, nothing that matches, or a failed read: carry on without asking or reporting it.
