# Artifact taste

How this user likes each kind of work made, read from the profile on this machine, and how Muggle's artifact check holds the work to it. No upload or sign-in is needed.

**Discipline.** An artifact takes the discipline of what it is: source code, its comments and configuration are `Code`; an email template, or a draft saved or queued, is `Email`; documents, decks, slide notes and text published to a code host are `Writing`; a render is `VideoEditing`; a generated image is `ImageGeneration`; a run's screens are `WebUi` or `MobileApp`. Work a custom discipline's covers line names takes its `td_` id, unless it is code or an email. `General` joins every discipline.

**Read** before creating or modifying an artifact. The session carries the Email, Writing and General rows, or names where to read them; any other discipline's rows arrive with the session's first artifact of it. To read one yourself: `muggle-local-taste-profile-get` with `disciplines: ["<discipline or td_ id>"]`, which returns it plus General. Use `userSection` and, when the session has a Muggle Test `projectId`, that project's section.

**Apply** a preference only where its `appliesWhen` matches the work at hand; skip it when unsure. When a terse row does not settle whether or how it applies, read its context entry: the same tool with `contextPreferenceIds` naming its `id`, for its context, examples and evidence.

**The check.** When the turn ends, Muggle's artifact check judges each artifact the turn made against its discipline's rows plus General's, way-of-working rows apart, and records every judged row itself. Each violation that stands comes back with a `tf_` finding id: fix it, editing published text in place, or keep it with this line in your report:

`Kept <finding id> (session-instruction | repository-standard | not-a-violation): <why>`

The next end of turn judges what changed. The hold releases after three blocks on one batch, and your report then names each violation still standing with the rule it breaks. A run's screens show more than the change, so their findings never hold the turn. On a host without Muggle's hooks, run `muggle-local-taste-artifact-check` yourself before you report.

**Record** nothing for an artifact the check judges: its outcomes are the record. For an email or text drafted only in your reply, record the ids you applied with `muggle-local-taste-application-record`, `consumer: "EmailDrafting"` for an email and `"CodingAgent"` otherwise, `outcome: "Applied"`. When the user corrects the work, record it with `muggle-local-taste-signal-append` under the artifact's discipline, per [`taste-signal-discipline.md`](taste-signal-discipline.md).

**Precedence**, highest first:

1. The user's instruction in the session.
2. The repository's written standards (`CLAUDE.md`, `AGENTS.md`, lint and style config, contributing docs) and the playbook for that work.
3. The project section's taste.
4. The user-wide section's taste.

**Runs.** Code, Email, Writing and custom disciplines are never served to a Muggle Test run; a lesson reaches runs only through General or a product discipline.

No profile, nothing that matches, or a failed read: carry on without asking or reporting it.

## Deliverable checks

A deliverable check's taste step is this check, run on the deliverable once its review is done: `muggle-local-taste-artifact-check` with `artifactPaths` naming its files, `publishedTexts` carrying text that exists only rendered, or `runIds` naming the local runs whose screens show it, and `deliverableDiscipline` when the files' kind would read otherwise, such as `Email` for a message rendered to HTML.

- Each finding becomes one `review` entry in `checks`, named `taste: <rule>`: the rule as `expected`, what the check says the deliverable shows as `observed`, and whether it held as `passed`. Findings are agent judgment.
- A row the deliverable cannot show, such as motion in still frames or when an email is sent, comes back `not observable`, with `passed` unset; it never fails the check.
- A violation that stands, neither fixed nor kept with a reason, makes the verdict `FAIL`, and the entry names it.
- Nothing judged, because no row matches or no profile exists: one `review` entry named `taste: none applied`, with `passed` true.
- The check records each judged row itself (`consumer: "ArtifactCheck"`), and a deliverable already judged with the same content is not judged again.
- On a public repository the PR's validation section carries only the counts of rows judged, held and violated; nothing here uploads the deliverable or the profile.
