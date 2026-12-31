# `autoWatchPR`

After a PR is sent at the end of a test run, controls whether Muggle starts a `muggle-pr-followup` watcher on it — a loop that polls the PR for newly submitted reviews and hands them to `muggle-do` to address — or leaves you to start one yourself with `mprfollowup`. Fires once a PR exists (muggle-test, muggle-test-feature-local), reusing the E2E validation context from that run so the watcher never re-prompts. Substitute `{pr}`.

Saved by the user, `always` also asks for a watch on every PR the session opens outside Muggle's work, and holds the turn until it starts or is skipped. The shipped default never reaches those PRs.

**Picker 1** — header `Watch PR?`, question `"Watch '{pr}' for review follow-ups and address them as they land?"`
- `Watch it` — `Check '{pr}' for new reviews in the background and hand each one to muggle-do, which pushes the fixes and replies to the reviewer.` → `always`
- `Ask me next time` — `Leave '{pr}' unwatched this time and ask again after the next test run.` → `ask`
- `Skip — I'll watch it myself` — `Leave '{pr}' unwatched; reviews wait for you, and mprfollowup starts a watcher later.` → `never`

**Silent action**
- `always` → `Watching {pr} for review follow-ups`
- `ask` → `Asking about PR watching`
- `never` → `Not watching {pr}`
