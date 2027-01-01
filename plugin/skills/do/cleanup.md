# Post-Merge Cleanup Stage

Invoked by `muggle-do` when the watcher forwards a PR's terminal state. On `merged` it deletes the Muggle test cases the change retired, then resolves the session's workspace and **delegates** teardown to the shared procedure (it does not restate the teardown steps); on `closed` (unmerged) it skips teardown. A merged PR that carries a design spec then starts its build ([Build hand-off](#build-hand-off)); every other PR ends by suggesting the next step. Never runs while the PR is open.

## Input

`$ARGUMENTS` carries `slug=<slug>` and `state=<merged|closed>` (default `merged`). No PR URL, no review ids.

## Terminal record

The facts [`next-step.md`](next-step.md) reports a finished PR from. Teardown deletes the slot, so step 4 captures them first; step 6 adds the teardown outcome:

- `pr` — `<owner>/<repo>#<n>` and URL, from `prs.json`.
- `state` — `merged` or `closed`, from `prs.json`.
- `title` — from the PR-metadata recipe of `prs.json`'s `provider` ([`github.md`](../_shared/vcs/github.md), [`gitlab.md`](../_shared/vcs/gitlab.md)); the slot does not store it.
- `e2eFailing` — the title carries `[E2E FAILING]`: the PR shipped on a waived or still-undecided E2E verdict.
- `escalatedReviewIds` — `result.md`'s `Escalated review ids`; empty on `none` or when `result.md` is absent.
- `waivers` — `state.md`'s waiver and Blocker lines and any open `## E2E decision` block, verbatim.
- `auditTrail` — the [audit trail](audit-trail.md) for this PR, rendered from the slot's `iterations/` and `requirements.md` while they still exist. A slot without them renders the gaps under `Missing`.
- `teardown` — the note next-step prints, from this turn's teardown report: `cleaned up` when no row is `❌`, the first `❌` row's reason otherwise, `branch kept` when teardown did not run, `deferred — build decision open` while a [build decision watch](#build-decision-watch) holds it.
- `finishedAt` — ISO-8601, when step 6 ran.
- `inBrain` — `true` when the PR's repo is the one the slot's `Brain:` line names; absent otherwise. [`next-step.md`](next-step.md#closing-comment) keeps such a PR out of public comments.
- `brainUpdate` — one line from [Brain update](#brain-update): what was written, the PR opened, or `not written — <reason>; kept as a proposal`. Absent when none was owed.
- `designSpec` — `true` when the PR is `merged` and carries a design spec by the rule in [`autoBuildAfterDesign`](../muggle-preferences/preference-gates/autoBuildAfterDesign.md#design-spec); absent otherwise.
- `designBuilds` — with `designSpec`, one entry per spec: `{ "spec": "<repo-relative path>", "buildSlug": "<slug>", "startedAt": null, "decision": null, "notStarted": null }`. [Build hand-off](#build-hand-off) sets `startedAt` (ISO-8601) when it starts that build and `decision` to the id it posted under `ask`; the [build decision watch](#build-decision-watch) sets `notStarted` to `declined` or `expired` when that decision ends without a build. A Stop gate reads these entries: a spec with no `startedAt` and no `notStarted` holds the turn end under `always` ([`../../hooks/README.md`](../../hooks/README.md)).

## Chat ledger

`~/.muggle-ai/muggle-do/chats/<session-id>.json` — a JSON array of the terminal record of every PR this chat finished. It sits outside the sessions directory, so teardown never deletes it, and [`next-step.md`](next-step.md) reads it to report PRs whose slots are gone. `<session-id>` is this session's id; if this session's id is unavailable, the chat cannot name its ledger and none is written. Rewrite the whole file per [`session-state-writes.md`](../_shared/session-state-writes.md); a record whose `pr` is already listed replaces that entry.

## Procedure

1. Read `~/.muggle-ai/muggle-do/sessions/<slug>/`: `prs.json` (PR `repo`, `number`, observed `state`) and `state.md` (`worktreePath` if a worktree was used, and the target branch `headRefName`).
2. If `prs.json` shows the PR still open, do nothing and exit — this stage is terminal-only.
3. **Retire the cases the change replaced or removed (`merged` only).** Read the newest `e2eScope` recorded in the slot's `iterations/` ([`impact-analysis.md`](impact-analysis.md#output-state--e2escope)) — later cycles rescope, so the newest one describes what merged. Soft-delete each `retiredTestCases` entry with `muggle-remote-test-case-delete`, then each `retiredUseCases` entry with `muggle-remote-use-case-delete`, all in one message per kind. Before deleting a use case, confirm with `muggle-remote-test-case-list-by-use-case` that every test case under it is in the retired list: the delete cascades, so a test case added since scoping keeps the use case and its id is reported instead. An id already gone counts as deleted. On `closed` nothing is deleted — the change never landed, so the default branch still exercises those cases.
4. **Capture the [terminal record](#terminal-record)** from the slot and the provider. This is the last read of `<slug>`'s slot: teardown may delete it next. On `merged`, read the PR's title and changed files (`gh pr view <n> --repo <owner/repo> --json title,files,mergedAt`) and apply the design-spec rule to set `designSpec` and `designBuilds`.
4.5. **Resolve the build gate (`designSpec` only).** Resolve [`autoBuildAfterDesign`](../muggle-preferences/preference-gates/autoBuildAfterDesign.md) from the session's preferences line. Under `ask`, post its decision now, while `<slug>`'s slot still exists, once per spec, `--id build-after-design` (suffixed `-<n>` from the second spec on), record each id in its entry's `decision`, and start the [build decision watch](#build-decision-watch).
4.7. **Update the brain (`merged` only)** per [Brain update](#brain-update), when it is owed. Whatever its outcome, go on to step 5.
5. **Teardown (`merged` only).** Skipped while step 4.5 started a build decision watch: the watch needs the slot, so teardown runs when the watch settles. Otherwise, when the PR is `merged`, run [`../_shared/post-merge-cleanup.md`](../_shared/post-merge-cleanup.md) with `{worktreePath}` and `{branch}`. That file owns the teardown sequence **and its safety rules** — including skipping worktree-remove and local branch deletion when no worktree was used. This stage adds no teardown logic of its own. On `closed`, skip teardown — the branch and any worktree stay intact.
6. **Record the PR in the [chat ledger](#chat-ledger).** Complete the terminal record with `teardown` and `finishedAt`, then write it to the ledger. The ledger is outside the slot, so this holds whether or not teardown cleared it.
7. **Log while the slot exists.** When teardown's report marks `Session slot cleared` ✅, write nothing: the slot and its `followup.log` are gone, an append there fails or recreates the directory as a stray slot, and the retirement and teardown reports printed this turn are the record. Otherwise append a cleanup line to the session's `followup.log`, recording the case ids retired and whether teardown ran.
8. Suggest the next step per [`next-step.md`](next-step.md), passing whether teardown ran and the terminal record. This is the stage's last action — except when [Build hand-off](#build-hand-off) starts a build, which replaces it.

**Teardown never returns a question, and neither does retirement.** Each finishes with its report — every item done, skipped, or blocked-with-a-reason — so steps 6, 7 and 8 always run. A teardown that appears to be waiting on the user has stalled mid-sequence; the stage is not complete until the report and the next-step suggestion are both printed.

## Design slot

A slot whose `state.md` carries `Design PR for: <build-slug>` holds a design PR ([`design.md`](design.md#design-pr)), and its terminal state is the design decision.

Before step 5, settle the pre-flight decisions posted on it: `muggle decision read --slot <abs slot> --repo <owner/repo> --pr <n>`. In the build slot's `state.md`, each `answered` decision replaces its item's value in `## Pre-flight answers` with the choice; each still `open` keeps the default it was recorded with. Replace `## Open decisions` with one line per decision, `<id>: <value> (answered | default)`.

After step 7, replace the `Design: pending` line in `~/.muggle-ai/muggle-do/sessions/<build-slug>/state.md`:

- `merged` → `Design: finalized — design PR <url> merged <ISO-8601 timestamp>`. The merge is the approval; the build resumes per [Build hand-off](#build-hand-off).
- `closed` → `Design: rejected — design PR <url> closed unmerged <ISO-8601 timestamp>`, then step 8.

## Brain update

Owed when the slot's `state.md` has a `Brain:` other than `none`, and not for a PR in the brain itself: a design slot (`Design PR for:`), a brain slot (`Brain update for:`), or any PR with `inBrain`. So an update never triggers another. With several PRs in `prs.json`, the last one to merge runs it. Rules for the brain: [`../_shared/brain.md`](../_shared/brain.md).

**Write only what the user approved.** That is the design's implemented mark, which this merge settles, and the decisions in the design they approved. Everything else is a proposal: decisions from review comments, and each place where what was built differs from the design, saved with `muggle brain propose --slot <slot> --title "<decision>" --file <draft>`.

- **Folder** → `muggle brain record --slot <slot>` writes the approved part. Proposals wait for the user.
- **Git** → one PR, whose merge is the approval, so it carries the approved part and this change's proposals:
  1. In a worktree of the brain from `origin/<default branch>`, on branch `<Branch from state.md>-brain`, run `muggle brain record --slot <slot> --worktree <path>`, then commit and push per [`push-to-branch.md`](../_shared/vcs/common/push-to-branch.md).
  2. Open it ready for review, titled `docs(brain): record <goal>`. **Never title it `[DESIGN]`**: that title starts a build. No file in it has a status line reading `Designed`.
  3. Settle its walkthrough from that worktree: `echo "MUGGLE_E2E_SKIP: NOT_APPLICABLE: brain update only — no app surface"`.
  4. Seed the slot `<slug>-brain` and arm its watch as [`design.md`](design.md#design-pr) step 5 does for a design slot, with `Brain update for: <slug>` in place of `Design PR for:` and `Design doc:`, and the line `Design: finalized — brain update, nothing to build`. Post no decisions on it.

**A failure never holds the cleanup.** The user's PR has merged. When any part fails, or the brain is `unreachable` or `unconfirmed`, run `muggle brain propose --slot <slot> --implemented`, which keeps the unwritten part outside the slot; set `brainUpdate` to the reason and go on to step 5. Never retry in a loop, never write it anywhere else. If that command fails too, `brainUpdate` carries the unwritten text itself, for the closing message.

## Build hand-off

Runs after step 7 when the terminal record has `designSpec`, and decides what replaces step 8. By the gate step 4.5 resolved:

- `always` → for each `designBuilds` entry, set its `startedAt` in the [chat ledger](#chat-ledger), then start its build — the dispatch is the record, so write it first:
  - **Design slot** (`state.md` carried `Design PR for: <build-slug>`) → invoke the `muggle-do` skill with arguments `resume slug=<build-slug>`.
  - **Any other spec** → invoke the `muggle-do` skill with arguments `build design <PR url> spec=<spec path> slug=<build-slug>`: a forward cycle whose pre-flight records `Design: finalized — <PR url> merged <mergedAt>`, so Stage 2.5 is closed, and whose requirements take the spec's build list as their scope ([`pre-flight.md`](pre-flight.md#merged-design-specs)).

  Either invocation runs per [`autoRunInBackground`](../muggle-preferences/preference-gates/autoRunInBackground.md), like any resume or forward cycle ([`background-run.md`](background-run.md)). Several specs start in order, each its own change. The last invocation is the stage's last action, in place of step 8.
- `ask` → the decision step 4.5 posted waits on the merged PR, polled by the [build decision watch](#build-decision-watch); run step 8, whose closing comment lists the build command for each spec.
- `never` → step 8 only; its closing comment lists the build command for each spec.

On `always`, a turn that ends with an entry's `startedAt` still null is held by the Stop gate until the build starts. Only the user's own `HOLD BUILD #<pr-number>` releases it.

## Build decision watch

Under `ask`, the merged PR stays watched until each build decision posted in step 4.5 is answered or the watch expires. Its state is `last_seen.json`'s `build_decision_watch` ([`../muggle-pr-followup/state-schemas.md`](../muggle-pr-followup/state-schemas.md#last_seenjson)); the watch polls only for those decisions' answers and dispatches no review, CI or rebase cycle on the merged PR.

**Start it** in step 4.5, after the posts. Rewrite the slot's `last_seen.json` whole ([`session-state-writes.md`](../_shared/session-state-writes.md)), adding to the PR's entry `"build_decision_watch": { "decisions": [<each id posted>], "expires_at": <now + watcherLifetime> }`: `1d` or `7d` past now as ISO-8601, `null` under `never` ([`watcherLifetime`](../muggle-preferences/preference-gates/watcherLifetime.md)). Then arm the PR's watch per [`../muggle-pr-followup/arm-watcher.md`](../muggle-pr-followup/arm-watcher.md); on a merged PR it starts the decision-only loop. Step 5 defers teardown and step 6 records `teardown` as `deferred — build decision open`.

**Settle it** when the watch dispatches `decision <id> choice=<n|other: text|expired> blocks=build-after-design on <pr-url> slug=<slug>` ([`input-routing.md`](input-routing.md), [`contract.md`](../muggle-pr-followup/contract.md#step-05--post-merge-build-decision-watch) Step 0.5):

1. Read the slot's `last_seen.json`, `state.md` and this PR's [chat ledger](#chat-ledger) record. Its `designBuilds` entry whose `decision` is `<id>` is the one this answer is for; `choice=expired` covers every entry whose decision the watch still lists.
2. Record the outcome in that ledger record, whole-file rewrite:
   - `choice=1` (`Start the build`) → set the entry's `startedAt` to now, as [Build hand-off](#build-hand-off) `always` does: the start is recorded before anything else runs.
   - Any other choice, `other:` included → set `notStarted` to `declined`.
   - `choice=expired` → set `notStarted` to `expired` on each covered entry.
3. Remove the settled ids from `build_decision_watch.decisions`, deleting the key with the last one (whole-file rewrite of `last_seen.json`), and append `build-decision <id> choice=<choice>` to `followup.log`.
4. **Ids remain** → re-arm the watch per [`arm-watcher.md`](../muggle-pr-followup/arm-watcher.md); teardown waits for the last one. **None remain** → finish the teardown: run step 5 on the slot's `worktreePath` and branch, rewrite the record's `teardown` and `finishedAt` from its report, and follow step 7's logging rule.
5. **Start the builds** this settle recorded `startedAt` for, exactly as [Build hand-off](#build-hand-off) `always` starts them — a design slot's `resume slug=<build-slug>`, else `build design <PR url> spec=<spec path> slug=<build-slug>` — each per [`autoRunInBackground`](../muggle-preferences/preference-gates/autoRunInBackground.md). The last invocation is the settle's last action. With no build to start, and no id left, suggest the next step per [`next-step.md`](next-step.md) instead.

An expired watch never starts a build: the decision carries no automatic default, and the ledger records the build `notStarted: expired`. The build command step 8 listed still starts it by hand.

