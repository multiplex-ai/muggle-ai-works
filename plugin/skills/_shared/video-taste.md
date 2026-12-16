# Video taste

How this user likes videos made and judged, read from the profile on this machine. No upload or sign-in is needed.

**Read** before making or judging a video: `muggle-local-taste-profile-get` with `disciplines: ["VideoEditing"]`, which returns video editing plus General preferences. Use `userSection` and, when the session has a Muggle Test `projectId`, that project's section.

**Apply** a preference only where its `appliesWhen` matches the video at hand; skip it when unsure. Each row is a terse rule; when it alone does not settle whether or how it applies, read its context entry — the same tool with `contextPreferenceIds` naming that row's `id` — for its context, examples and evidence.

**Record** once the video is made: `muggle-local-taste-application-record` with the `id` of each preference you applied, `consumer: "CodingAgent"`, `outcome: "Applied"` and `ref` the render or its source file. A check that judges a video records its own findings instead. None applied → record nothing. The record stays on this machine.

**Precedence**, highest first:

1. The user's instruction in the session.
2. The repository's written standards (`CLAUDE.md`, `AGENTS.md`, the video-editing playbook, lint and style config, contributing docs).
3. The project section's taste.
4. The user-wide section's taste.

No profile, nothing that matches, or a failed read: carry on without asking or reporting it.
