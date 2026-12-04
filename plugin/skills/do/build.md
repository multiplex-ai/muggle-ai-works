# Build Agent (Stage 3)

Implement the code change for this dev cycle. Read the frozen requirements from stage 2, produce the edits in each affected repo's worktree, and commit.

## Turn preamble

```
**Stage 3 — Build** — implementing the change per the frozen requirements.
```

## Inputs

- `requirements.md` from stage 2: goal, acceptance criteria, affected repos.
- `state.md` from pre-flight: worktree path per repo, target branch, anything else the build needs to know about the environment.

## Your job

For each affected repo:

0. **Check the design gate.** `state.md` must carry a `Design: finalized` line from [Stage 2.5](design.md). Without it, edit nothing: go back and run Stage 2.5. Every re-entry below inherits the line already recorded. A design slot — `state.md` carries `Design PR for: <slug>` — is the one exception: its review cycles edit only the file its `Design doc:` line names, and nothing else.
1. **Re-read `requirements.md`.** Treat goal + AC as frozen. If something is unclear at this stage, that's a pre-flight bug — escalate, do not improvise.
1.5. **Prove a bug fix first.** When `requirements.md` says `Change type: bug fix`, write a unit test for its regression criterion before touching the fix and run it: it must fail, for the bug's reason. Apply the fix, then run it again: it must pass. This stage's marker records the criterion, the test's file path, and `failed before, passed after`. A bug no unit test can reach is waived in `state.md` with the reason. The re-entries below owe no new regression test: they carry review comments and defects the change itself introduced.
2. **Apply the change** in the repo's worktree. Edit existing files first; create new files only when the requirements demand it. Match the surrounding code's style, naming, and file layout, and apply the user's [code taste](../_shared/code-taste.md) — on the re-entries below too.
3. **Don't add what wasn't asked for.** No speculative abstractions, no extra logging, no "while I'm here" refactors. Three similar lines is better than a premature abstraction.
4. **Cover new logic with tests.** If you added or changed non-trivial logic (a hook, reducer, parser, state machine, branching util), write its unit tests now — Stage 5 only *runs* the suite, it never authors tests. Untested new logic is a Definition-of-Done failure, not a Stage-5 gap.
5. **Commit** with a conventional-commit subject:
   - `feat(<scope>): <short>` for new behavior
   - `fix(<scope>): <short>` for bug fixes
   - `refactor(<scope>): <short>` for reshape
   - `docs(...)`, `chore(...)`, `test(...)` as appropriate

   The body explains *why* when the why is non-obvious. The diff already says *what*.

   **Signing:** never an unsigned commit. Commit through the signing gate in [`../_shared/vcs/common/push-to-branch.md`](../_shared/vcs/common/push-to-branch.md) — it routes a broken local signing setup to the provider's signed-commits recipe. Never `--no-gpg-sign` or disable signing to work around the failure.

## Delegation

For a non-trivial change — multiple files, real design surface, or anything you would otherwise brainstorm before coding — run the implementation through superpowers' plan → subagent-driven build, building from the approved `design.md` — its design step already ran in Stage 2.5 and is not reopened here — then return to this stage's Output. That is a runtime hand-off (an action), not a doc dependency; do not encode superpowers' internals here. Routing a build request into this pipeline (the `autoRouteBuildToMuggleDo` front-door guardrail) exists to combine superpowers' design rigor with this pipeline's impact analysis, PR, E2E, and watcher — neither delivers both alone.

## Output

Per repo:

**Repo:** name
- Files edited / created: list
- Commit subject: `<conventional commit>`
- Notable choices: anything that needed a judgment call (briefly)
- Regression test: `<file path>` — failed before, passed after (bug fixes only)

**Overall:** READY for impact analysis | BLOCKED — reason

If a requirement is fundamentally unimplementable as written, halt and escalate with the specific blocker — do not ship a half-finished implementation.

## Re-entry from the address-reviews flow

The address-reviews orchestrator ([`address-reviews.md`](address-reviews.md)) invokes this stage when reviewers submit comments that require code/design changes. When re-entered:

- The orchestrator passes the actionable reviews' bodies + line comments as the requirements amendment for this iteration. Treat them as additions to the goal/AC.
- Continue on the existing branch — do not re-create the worktree.
- After this stage, the orchestrator runs unit-tests → ONE E2E pass → create-or-update PR (push to the existing branch; refresh title/desc if state changed) → per-comment inline replies → resolve-reminder → respawn the watcher.
- If the requested work cannot be implemented without rethinking design (e.g. a load-bearing invariant must change), return `failed: design-adjustment` and let the orchestrator escalate via the design-adjustment terminal message. Do not partially implement.

## Re-entry from the E2E repair loop

[`e2e-repair.md`](e2e-repair.md) invokes this stage when a failing acceptance run root-causes to a product defect the change introduced. When re-entered:

- The loop passes the named defects — failing step, expected-versus-actual, and the implicated code path — as the requirements amendment for this iteration. Treat them as additions to the goal/AC.
- Continue on the existing branch; the worktree and the PR already exist.
- After this stage, the loop runs unit-tests → a re-run scoped to the affected test cases → `open-prs/update.md`. Impact analysis does not re-run.
- If the defect can't be fixed without rethinking design, return `failed: design-adjustment`. The loop routes it to its user decision instead of burning an iteration on it.
