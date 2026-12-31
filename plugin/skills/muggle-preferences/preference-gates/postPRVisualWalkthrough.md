# `postPRVisualWalkthrough`

Preference gate. Controls whether the cycle posts the visual walkthrough comment (per-test-case dashboard links + step-by-step screenshots) to the PR after E2E results are available, or stops at "results ready". Fires once per E2E result set when a PR exists for the working branch (if it doesn't, callers fire [`autoCreatePR`](autoCreatePR.md) separately). Substitute `{prNumber}`.

Saved by the user, `always` also reserves the walkthrough comment on every PR the session opens outside Muggle's work, and holds the turn after a Muggle test run until those PRs carry one. The shipped default never reaches those PRs.

**Picker 1** — header `Post to PR`, question `"Post the visual walkthrough to PR #{prNumber}?"`
- `Post to #{prNumber}` — `Add a comment to PR #{prNumber} with each test's pass or fail result, its step-by-step screenshots and a link to the run on the Muggle Test dashboard.` → `always`
- `Ask me each time` — `Post nothing this time and ask again after the next test run.` → `ask`
- `Skip` — `Post nothing to the PR; the results stay on the Muggle Test dashboard.` → `never`

**Silent action**
- `always` → `Posting walkthrough to PR #{prNumber}`
- `ask` → `Asking about PR walkthrough`
- `never` → `Skipping PR walkthrough`
