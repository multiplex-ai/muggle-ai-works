# Session State Schemas

Canonical shapes for the JSON files in a PR-follow-up session slot. The slot path is `~/.muggle-ai/muggle-do/sessions/<slug>/` (under the user's home, shared across repos; `muggle-do` is the current and only caller).

All files are **whole-file atomic writes** — rewrite the entire file each time, never a partial Edit. The mechanism (tool-based, OS-agnostic) and the reason Edit fails on these files live in [`../_shared/session-state-writes.md`](../_shared/session-state-writes.md).

## Legacy location

Before the move to the user's home, slots lived at the repo-relative `.muggle-do/sessions/<slug>/` (one per working tree, still gitignored). Bootstrap's Step 5 migrates a legacy slot to the home-dir location on the next run for that PR; nothing else reads the old path. The state is ephemeral and reconstructible from GitHub, so an un-migrated slot costs only a re-bootstrap, not data.

## `prs.json`

A list of one entry. (Historical: the file is an array for forward-compat with the original session-wide model. Today, each PR has its own session slot, so the array always has exactly one entry.)

```json
[
  {
    "repo": "<owner>/<repo>",
    "provider": "github" | "gitlab",
    "number": <int>,
    "url": "https://github.com/<owner>/<repo>/pull/<number>",
    "head_sha": "<40-char-hex-sha>",
    "state": "open" | "merged" | "closed"
  }
]
```

- `provider` selects the recipe set (`gh` vs `glab`). Absent ⇒ `github` — existing slots predate the field and stay GitHub.
- Under GitLab, `number` holds the MR `iid` (per-project, not the global MR id); `head_sha` is unchanged. GitLab's `opened` normalizes to `open`; `merged` and `closed` already align.
- `state` is the **observed** state from the last `gh pr view`. The watcher refreshes it each tick.
- Terminal states (`merged`, `closed`) are sticky — once set, the watcher writes `result.md` and exits without rescheduling.

## `owner.json`

The session that owns this slot's watch. Written when a session arms the slot ([`arm-watcher.md`](arm-watcher.md)) or deliberately takes it over ([`adopt.md`](adopt.md)); read by [`reconcile.md`](reconcile.md) to decide whether the running session may re-arm a dead watcher.

```json
{
  "session_id": "<session-id>",
  "claimed_at": "<ISO-8601>"
}
```

- `session_id`: this session's id as the arming session observes it. It survives compaction and resume, so a session that continues its own work keeps its watchers; a genuinely new session gets a new id and therefore owns nothing it did not arm.
- `claimed_at`: when the current owner took the slot. Rewritten on every claim, so an adopted slot records the adopting session rather than the original one.

**Absent ⇒ unowned.** Slots written before this file existed carry no owner, and every recovery path reads that as *not mine*: an unowned slot is still finalized when its PR goes terminal, but never re-armed. There is no backfill — inferring an owner would guess at exactly the thing this file exists to record.

Distinct from [`watch.pid`](#watchpid), and the two are not interchangeable. `watch.pid` leases the slot to one OS **process** so two loops never poll it at once; `owner.json` leases it to one **session** so a foreign session never revives a watch it has no context for. A dead PID marks a watcher to recover; a foreign `session_id` marks one to leave alone. Reconcile consults both, in that order.

## `watch-registration.json`

The slot's opt-in to recovery by the muggle watch service (`muggle watch`, a per-user scheduled job). `pr-watch-arm.sh` writes it beside `owner.json` on every arm that writes an owner. `muggle watch register --slot <slot>` writes it for a slot armed another way, and `muggle watch unregister --slot <slot>` removes it.

```json
{
  "registered_at": "<ISO-8601>",
  "registered_by": "pr-watch-arm | muggle-watch-cli"
}
```

Recovery requires all of: the slot is registered, the PR is open on GitHub, no loop is heard (no loop process carries the slot's `--slot` path, or the one that does prints into a session that has ended), the heartbeat is older than the re-arm hand-off, `polling.disabled` is absent, `owner.json` names an owner, and that owner is not mid-turn. A report the owner has not been woken for never holds the PR unwatched: the service sets it aside in [`watch-service.queued.out`](#watch-servicequeuedout) and starts the fresh loop, mid-turn owner or not. The service then runs `pr-watch-arm.sh` itself, detached, with `MUGGLE_PR_WATCH_LISTENER=muggle-watch` and `--owner <session_id>` from `owner.json`, so the arm claims the slot for its recorded owner rather than leaving it unowned. The loop records [`watch-listener`](#watch-listener) and writes its output to [`watch-service.out`](#watch-serviceout), and no session spends a turn on it.

When that loop exits on an `EVENT` or `TERMINAL` line, or a queued report waits, the service wakes the owner with `muggle-pr-followup <slug> <n> --wake=<event|terminal>`, naming that slot and PR. Every other slot of the same owner with a report waiting rides along as `--also=<slug>:<n>:<kind>,…`, so one wake tells the session about all of them. It resumes the owner in the background from the project dir its transcript records. A running owner is woken only as a background session idle between turns: it is stopped first, and only after a throwaway background launch confirms Claude will resume it in that workspace. The resume runs only once neither `claude agents` nor Claude's own session registry shows a process for the owner. If Claude still answers with a copy under a new id, the service stops and removes that copy and counts the wake as failed, so the agent view never gains a duplicate. An owner that is mid-turn, waiting on its user, or open in a terminal keeps the report, the service alerts once the report is overdue, and the follow-through Stop gate names the report's tick at the owner's next turn end. The service never wakes the ended owner of a merged or closed PR; it closes that slot out instead. An `EXPIRED` loop is restarted without waking anyone. The service caps loop starts and wakes per pass, caps failed wakes per owner, and holds every wake while the account sits at a usage limit.

**Absent ⇒ observed only.** The service still reports on the slot's watcher, CI and branch standing, but never starts its loop or wakes its owner. Slots armed before this file existed stay that way until their next arm. The file lives in the slot, so a `.stopped` rename or a `result.md` retires it with the slot.

## `watch-listener`

Who hears the leased loop's exit. A loop started with `MUGGLE_PR_WATCH_LISTENER` set writes that value here (the muggle watch service sets `muggle-watch`). A loop started without it deletes the file, because the session that armed it hears it. The service counts a loop it started as heard even after the owner session ends.

## `watch-service.out`

The output of the last loop the muggle watch service started for the slot. Its `EVENT`, `TERMINAL`, `EXPIRED`, `WATCH-FAIL` or `ARM-FAIL` line says why the loop ended. Once the owner is woken for an `EVENT` or `TERMINAL` report, the file is renamed `watch-service.delivered.out`, so no later pass wakes the owner for it again. A loop a session arms deletes the file, because that arm's drain covers whatever it held.

## `watch-service.queued.out`

Service loop reports the owner has not been woken for, set aside when the service starts a fresh loop over them, so the PR stays watched while the report waits. Each report is appended; the file's time is when the first one was reported. The owner's wake renames it, with any `watch-service.out` report, into `watch-service.delivered.out`, and a loop a session arms deletes it, as it does `watch-service.out`. While it is non-empty in a slot this session owns, the follow-through Stop gate blocks the turn end naming `muggle-pr-followup <slug> <n> --wake=follow-through`.

## `cron.json`

A durable, on-disk handle to this slot's watcher cron. Its whole reason to exist: in hosts whose scheduler loses sight of a job after the session is continued or compacted, the scheduler's job list goes **blind to crons that outlive a session continue / compaction** (the watcher's scheduled job survives, but the list can no longer enumerate it), so a teardown that can only find crons through the job list can never delete the orphan — it re-fires until the 7-day scheduled-job expiry. A cron id recorded to disk **while the cron was still visible** stays a valid delete target afterward. See [`record-cron-id.md`](record-cron-id.md) (who writes it) and [`cancel-cron.md`](cancel-cron.md) (who deletes by it).

```json
{
  "cron_id": "<scheduler-id-or-null>",
  "command": "muggle-pr-followup <slug> <n>",
  "interval": "1m",
  "recorded_at": "<ISO-8601>"
}
```

- `cron_id`: the scheduler id of the watcher's live scheduled job for this slot. Bootstrap seeds `null` (it creates the scheduled job as its last action and cannot yet see the id); the first tick self-records the real id per [`record-cron-id.md`](record-cron-id.md). `null` again for the one tick after `muggle-do` respawns the watcher (a dispatch cancels the old cron and the respawn arms a new one whose id is unknown until the next tick observes it).
- `command`: the exact two-arg dispatch, the same string [`cancel-cron.md`](cancel-cron.md) matches on as its job-list fallback.
- `interval`: the poll cadence — always `1m`. The watcher polls at `1m` whether or not the PR is blocked; a blocked PR reminds at `1m`, it does not back off (see [`blocked-tick.md`](blocked-tick.md) and [`contract.md`](contract.md) Steps 2.5 / 7). Recorded for teardown/forensics.

## `last_seen.json`

Keyed by `"<owner>/<repo>#<n>"`. One key per PR in the slot.

```json
{
  "<owner>/<repo>#<n>": {
    "lastBodyReviewId": <int>,
    "lastConversationCommentId": <int>,
    "last_pushed_sha": "<sha-or-null>",
    "idle_tick_count": <int>,
    "cycles_completed": <int>,
    "escalated_review_ids": [<int>, ...],
    "escalated_conversation_comment_ids": [<int>, ...],
    "pushed_shas": ["<sha>", ...],
    "ci_fix_attempts": { "<sha>": <int> },
    "ci_escalated_shas": ["<sha>", ...],
    "ci_rerun_shas": ["<sha>", ...],
    "conflict_resolve_attempts": { "<head-sha>..<base-tip-sha>": <int> },
    "conflict_escalated_keys": ["<head-sha>..<base-tip-sha>", ...],
    "catch_up_rebases": <int>,
    "rebase_budget_exhausted": <bool>,
    "forward_stages_in_flight": <bool>,
    "e2e_decision": {
      "head_sha": "<sha>",
      "cases": [{ "name": "<test case>", "testCaseId": "<id>", "bucket": "<bucket>", "failedStep": <int>, "waived": <bool> }]
    },
    "ci_wait": { "head_sha": "<sha>", "reason": "<blocker>", "retry_at": "<ISO-8601>" },
    "decisions": {
      "<decisionId>": {
        "state": "open" | "answered" | "defaulted",
        "question": "<text>",
        "options": ["<text>", ...],
        "defaultOption": <int-or-null>,
        "defaultAfterEpochSeconds": <int-or-null>,
        "commentId": <int>,
        "choice": <int-or-null>,
        "choiceText": "<text-or-null>",
        "answeredBy": "<login-or-null>",
        "answeredAtEpochSeconds": <int-or-null>,
        "blocks": "<directive>",
        "channel": "pr" | "spec" | "ticket",
        "documentPath": "<repo-relative path-or-null>",
        "ticketIssueId": "<Linear issue uuid-or-null>",
        "ticketIdentifier": "<Linear identifier-or-null>",
        "ticketCommentId": "<Linear comment uuid-or-null>",
        "ticketUrl": "<comment url-or-null>",
        "fallbackFrom": "chat" | "pr" | "spec" | "ticket" | null,
        "fallbackReason": "<text-or-null>",
        "threadCommentIds": [<int>, ...]
      }
    },
    "build_decision_watch": { "decisions": ["<decisionId>", ...], "expires_at": "<ISO-8601-or-null>" },
    "owner_offline_notice_comment_id": <int-or-null>,
    "blocked": {
      "reason": "conflict_escalated" | "ci_escalated" | "reviews_escalated",
      "since": "<ISO-8601>",
      "fingerprint": {
        "head_sha": "<sha>",
        "latest_review_id": <int>,
        "ci_digest": "<string>",
        "latest_conversation_comment_id": <int>
      }
    }
  }
}
```

- `lastBodyReviewId`: narrow watermark for **body-only** reviews (a submitted review carrying no line comments). The watcher dispatches a body-only review only when `id > lastBodyReviewId`. Line-comment threads do **not** use it — they are dispatched from live thread state (unresolved + not outdated + newest comment unmarked by the loop), so there is no cursor that can pin past them. Bootstrap sets it to the highest existing submitted review id with `--forward-only`, else `0`. The cursor keeps its name under GitLab, where it holds the highest note / discussion id.
- `lastConversationCommentId` (GitHub only): narrow watermark for **conversation comments** — top-level PR comments on the Conversation tab, which belong to no review and no thread. The watcher dispatches one only when `id > lastConversationCommentId` ([`../_shared/vcs/github/conversation-comments.md`](../_shared/vcs/github/conversation-comments.md)). Issue-comment ids are their own sequence, so this never shares `lastBodyReviewId`. Bootstrap, auto-track and forward mode write it beside `lastBodyReviewId` — `0`, or the highest existing conversation comment id under `--forward-only`. An entry **without** the key predates conversation comments being watched: the tick seeds it to the highest actionable id it reads and dispatches none of them, so an upgrade never re-answers a PR's comment history.
- `forward_stages_in_flight`: `true` while the pipeline that opened the PR still owns it. That pipeline opens the PR, seeds the slot with the flag set and arms the watch in one step, so the PR is watched and registered with the muggle watch service from the moment it exists. While it is set the tick dispatches nothing but the answer to an `e2e-project` decision Stage 6 is waiting on ([`contract.md`](contract.md) Step 3.5), the verdict script answers `hold-forward-stages`, and the follow-through Stop gate owes nothing for the PR. The pipeline removes the key at its handoff and runs the tick with `--wake=stage-handoff`, which dispatches whatever the hold kept back. Absent means `false`.
- `last_pushed_sha`: most recent SHA `muggle-do` pushed in this PR's life; `null` until the first push.
- `idle_tick_count`: incremented each tick whose actionable set is empty. Reset to 0 on any tick that dispatches `muggle-do`. Diagnostic only — does not gate behavior.
- `cycles_completed`: incremented each time `muggle-do` completes an address-reviews invocation (regardless of actionable/ambiguous/mixed).
- `escalated_review_ids`: review ids classified as ambiguous by `muggle-do`. The watcher excludes these from the actionable set (both body-only reviews and the threads they own) so the same ambiguous review is never re-dispatched. On GitHub each carries an open `review-<id>` decision; an id leaves the list when that decision's answer is handled, or when a later round answers a thread the review owns.
- `escalated_conversation_comment_ids`: conversation comment ids `muggle-do` classified ambiguous, each carrying an open `conversation-<id>` decision. Excluded from the actionable set like `escalated_review_ids`, and either list non-empty blocks the watch with reason `reviews_escalated`. An id leaves the list when its decision's answer is handled.
- `pushed_shas`: every SHA `muggle-do` has pushed for this PR. Append-only. Used by the resolve-reminder stage to recognize threads addressed by the loop.
- `ci_fix_attempts`: per-SHA count of fix-ci cycles `muggle-do` has run, incremented when a cycle starts — so a cycle that only re-runs a noisy check, or escalates without a push, still counts. The watcher stops dispatching fix-ci for a SHA once its count reaches 3. Keyed by head SHA. A count of 1 or more is the only evidence that floors a red head at arm time or releases the turn-end gate.
- `ci_escalated_shas`: head SHAs whose CI the fix-ci stage gave up on (attempts exhausted, only out-of-scope checks, or a noisy check red again after its re-run). Suppresses CI dispatch **only while `ci_fix_attempts[sha] >= 1`**; an entry with no attempt behind it is ignored and fix-ci dispatches anyway.
- `ci_rerun_shas`: heads on which fix-ci already re-ran its non-deterministic checks once. A noisy check red again on a listed head escalates instead of re-running a second time.
- `conflict_resolve_attempts`: count of rebase cycles `muggle-do` has run (behind-only or conflicting — both rebase onto the base), incremented when a cycle starts. The watcher stops dispatching once a key's count reaches 2. Keyed by `rebase_key` — `"<head_sha>..<base_tip_sha>"`, the head paired with the base branch tip it was measured against. A count of 1 or more is the only evidence that floors a stale branch at arm time or releases the turn-end gate.
- `conflict_escalated_keys`: `rebase_key`s whose rebase `muggle-do` gave up on (attempts exhausted, or a conflict under `autoResolveConflicts=never`). Suppresses rebase dispatch **only while `conflict_resolve_attempts[key] >= 1`**; an entry with no attempt behind it is ignored and the rebase dispatches anyway.
- `catch_up_rebases`: how many rebases this PR has been dispatched for across its whole life. A plain counter, deliberately unkeyed: the two fields above key on `rebase_key`, which changes on every base advance and so hands an active base an unlimited supply of fresh budgets. Nothing resets this one, which makes it the only cap that binds. Capped by [`../muggle-preferences/preference-gates/maxCatchUpRebases.md`](../muggle-preferences/preference-gates/maxCatchUpRebases.md) — 20 by default, `never` for unbounded. Incremented by the rebase cycle on every push, whatever the outcome.
- `rebase_budget_exhausted`: set by the tick once `catch_up_rebases` reaches the cap, recording why the watch blocks with reason `rebase_budget_exhausted`. The verdict judges exhaustion from the counter and the cap, never from this flag, so raising the preference resumes rebases at once.
- `e2e_decision`: the walkthrough cases a fix-ci cycle could not repair on `head_sha`, each with its failure bucket and failing step — written alongside the `ci_escalated_shas` entry when `muggle-walkthrough` is among the escalated checks. `waived: true` marks a case the user already waived. The blocked reminder reads it for a `ci_escalated` block whose `head_sha` matches ([`output-templates/blocked-reminder.md`](output-templates/blocked-reminder.md)); one naming another head is stale and ignored. The verdict script never reads it.
- `decisions`: the decision comments posted on this PR ([`../_shared/never-block.md`](../_shared/never-block.md)), keyed by id. Written only by `muggle decision post` (state `open`) and `muggle decision read` (`answered`, or `defaulted` once `defaultAfterEpochSeconds` passes); never by hand. `blocks` names the work the answer resumes — `e2e-decision`, `e2e-project`, `owner-request`, `fix-ci`, `rebase`, `replies`, `reviews`, `bootstrap-context` or `preflight` — and [`contract.md`](contract.md) Step 3.6 dispatches it once, logging `decision-dispatched id=<id>` in `followup.log`. Absent means none.
  - `channel`: where the decision was asked — `pr` (a decision comment), `spec` (a block in the spec document) or `ticket` (a comment on a Linear issue). A decision asked in chat writes no record. A record without it was asked on the PR.
  - `documentPath`: the spec document's repo-relative path for a `spec` decision, `null` otherwise. Its `commentId` is `0`: no comment carries it.
  - `ticketIssueId` / `ticketIdentifier` / `ticketCommentId` / `ticketUrl`: a `ticket` decision's Linear issue (uuid and identifier such as `ENG-123`), its comment (uuid) and the comment's url; `null` for any other channel. Its `commentId` is `0`: no PR comment carries it. The watcher reads `TICKET_DECISIONS` below to find its answers.
  - `fallbackFrom` / `fallbackReason`: the channel the owner's preferences picked and why the decision was asked elsewhere, `null` when it was asked where they picked.
  - `threadCommentIds`: the review comments whose threads carry a loop-signed copy of a `pr` decision (`muggle decision post --thread`), where a `/muggle <n>` reply answers it too; `[]` when none. A record without it has none.
- `build_decision_watch`: the one state in which a **merged** PR stays watched. Written by `muggle-do`'s post-merge cleanup under `autoBuildAfterDesign=ask` after it posts the build decisions, and only on a merged PR whose slot carries a design spec. `decisions` lists the build decisions cleanup has not settled yet; `expires_at` is cleanup's time plus the [`watcherLifetime`](../muggle-preferences/preference-gates/watcherLifetime.md) preference, `null` under `never`. While it is present the slot keeps its PR's `prs.json` state `merged` and its finalized `result.md`, but:
  - `pr-watch-verdict.mjs post-merge-watch` answers `polling` (a listed decision open, `expires_at` ahead), `settle` (a listed decision `answered` or `defaulted`, with its id and choice), `expired` (`expires_at` passed, none settled) or `none` (nothing listed). It is the one place the state is decided; an absent or unreadable `expires_at` reads as passed.
  - On `polling` the arm seeds only `DECISIONS`, records nothing due, claims the slot without registering it with the muggle watch service, and starts the loop; the loop polls the merged PR and wakes only on a decision answer. Any other state ends the arm and the loop with `TERMINAL pr=<n> state=MERGED build-decision-watch=<state>`, and `none` with the plain `TERMINAL` line, as for every merged PR.
  - The tick runs [`contract.md`](contract.md) Step 0.5 instead of a stale-tick exit, and dispatches nothing but the build decision.
  - The session-start hook and [`reconcile.md`](reconcile.md) treat the slot as open, so an owned one is re-armed after a restart.

  Cleanup removes each id once it acts on it and deletes the key with the last one, before it finishes the teardown. Absent means the merged PR ends its watch as any terminal PR does.
- `owner_offline_notice_comment_id`: the one PR comment the muggle watch service posted saying the owning session is offline and how to adopt the slot; `null` or absent when none was posted. It keeps the notice to one per PR.
- `ci_wait`: a red head whose E2E repair a **temporary blocker** outside the repo stopped — a provider outage, an API usage limit or quota — with the blocker named in `reason` and the instant it is expected to clear in `retry_at`. Written by the fix-ci cycle that hit the blocker, alongside its `ci_escalated_shas` entry, and deleted by the cycle that resumes the repair. A temporary blocker is a wait, not a stop: once `retry_at` passes, the verdict script dispatches fix-ci on that red head past its escalation and spent budget, the loop wakes the session at that time (`CI_RETRY_AT` below), and a held block resumes ([`blocked-tick.md`](blocked-tick.md)). No prompt from anyone is needed. One naming another head is stale and ignored.

The escalation sets and attempt counters are written by the `muggle-do` cycles that ran, and only by them. The dispatch decision that reads them lives in [`../../scripts/pr-watch-verdict.mjs`](../../scripts/pr-watch-verdict.mjs) ([`contract.md`](contract.md) Step 6), not in prose.

Both are keyed on the pair, not the head alone, because whether a branch conflicts depends on both sides. Under a head-only key, a base that moves produces a genuinely new conflict against an unchanged head — and the stale entry suppresses it permanently, because nothing can change the head while the branch sits blocked. Pairing re-arms the budget whenever either side moves. Legacy entries written before this change are bare SHAs with no `..`; readers ignore them, which un-wedges any slot they had blocked.

Unlike these, `ci_fix_attempts` / `ci_escalated_shas` stay keyed on the head SHA alone — a CI result is a function of the head only, so base movement must not re-arm them.
- `blocked`: present only while the watcher is **awaiting the owner** on a PR that cannot progress without a human ([`contract.md`](contract.md) Step 7). Absent ⇒ the watcher is in its normal dispatch flow. When present, the watcher **keeps the normal `1m` cadence** and each tick is a reminder-or-resume check ([`contract.md`](contract.md) Step 2.5): it re-emits a one-line reminder to the owner, recomputes the `fingerprint`, and clears the block the moment any component moves. Its value is the reason-specific reminder plus fingerprint auto-resume.
  - `reason`: which durable block is being awaited — `conflict_escalated` (`rebase_key` ∈ `conflict_escalated_keys`), `ci_escalated` (`head_sha` ∈ `ci_escalated_shas`), `reviews_escalated` (a review sits in `escalated_review_ids` awaiting the user, actionable set empty), or `rebase_budget_exhausted` (`catch_up_rebases` reached its cap). Selects the reminder wording; the resume decision is fingerprint-driven for every reason but the last.
  - `rebase_budget_exhausted` is the one reason a fingerprint move does not clear. Base movement is what spent the budget, so resuming on it would restore the unbounded rebase loop the cap exists to end; it clears when the owner raises `maxCatchUpRebases` or the PR goes terminal.
  - `since`: when the block was first flagged — lets the reminder state how long the owner has been the blocker.
  - `fingerprint`: the external state the block is waiting on. `head_sha` moves on a new push (which also clears the per-SHA escalation sets, keyed by SHA); `latest_review_id` is `max(id)` over submitted reviews and moves when a reviewer submits anything new; `ci_digest` is a stable digest of the head SHA's CI rollup (bucket + each check's name/conclusion, sorted) and moves when a check flips, a rerun lands, or an external check such as a staging deploy posts; `latest_conversation_comment_id` is `max(id)` over conversation comments muggle did not post and no bot wrote (`0` under GitLab) and moves when the owner answers on the Conversation tab. Any change clears the block and resumes evaluation.
  - A fingerprint with no `latest_conversation_comment_id` predates that component: the resume gate reads it as `last_seen.lastConversationCommentId`, or as unchanged when that key is absent too ([`blocked-tick.md`](blocked-tick.md#the-fingerprint)).

## `state.md`

Free-form markdown. No required schema beyond a few well-known fields the caller-agnostic code reads:

```markdown
# Session — <slug>

**PR:** <url>
**Slug:** <slug>
**Branch:** <PR head branch>           ← how the skip guardrail matches a checkout to this watch
**Loop user:** <github-login>          ← cached from `gh api user`
**Created:** <ISO-8601>
**Bootstrapped from URL:** <yes | no>

## Pre-flight answers

- Validation: <local-e2e | staging-replay | unit-only | skip>
- Local URL: <url | N/A>
- Backend status: <up | down | N/A>
- Ring: <ring> (<source>) | open — <rings found>
- Muggle Test projects:
  - <area|uncovered> @ <ring> → <name> (<uuid>) [<url>] — <evidence>
  - <area|uncovered> @ <ring> → open: <reason>
- Test credentials: <existing | new | skip>
- Auth status: <ok | re-authed | N/A>
- Spec document: <repo-relative path> | none
- Ticket: <Linear identifier or URL | none>
- Working tree: <absolute path>

...free-form notes added by muggle-do and bootstrap...
```

`Spec document:`, `Ticket:` and `Working tree:` are the lines `muggle decision post` reads ([decision channels](../_shared/decision-channels.md)). `Spec document:` is recorded only for a path in the PR's repo, and is `none` otherwise. `Working tree:` is the slot's checkout; `post` picks the one whose origin and branch match the PR.

The `## Pre-flight answers` block is the **E2E validation context** consumed by `do/e2e-acceptance.md` Step 0 — seeded by bootstrap (Step 6.5) or by pre-flight's output block. Fields: [`../_shared/resolve-e2e-validation-context.md`](../_shared/resolve-e2e-validation-context.md#persisted-fields).

The watcher does **not** read or write `state.md`. Only bootstrap, `muggle-do`, and the caller's stages touch it.

## `followup.log`

Append-only line-per-tick log. One line per watcher tick, plus one line per `muggle-do` invocation. Format is loose, but each line starts with an ISO-8601 timestamp:

```
2026-05-20T12:34:56Z tick pr=154 threads=0 idle
2026-05-20T12:35:56Z tick pr=154 threads=1 dispatched=4295962800
2026-05-20T12:36:14Z muggle-do cycle review_ids=[4295962800] outcome=pushed head_sha=abc1234
```

Used for forensics only — never read back by skills.

## `result.md`

Seeded when the PR opens, then written in full when the PR's watcher exits terminally (PR merged or closed). Only its `**Final state:**` line finalizes the slot: a seeded file with no such line, or a non-terminal value, leaves the slot open to every reader. The muggle watch service writes it too, registered slot or not, when the PR went terminal while neither its loop nor its owner session was running: the cycle fields come from `last_seen.json`, the timeline holds one `closed out by muggle-watch` line, and `followup.log` gains `tick pr=<n> terminal=<state> closed-out-by=muggle-watch`. Free-form markdown summarizing the PR's life under this loop:

```markdown
# Result — <slug>

**PR:** <url>
**Final state:** merged | closed
**Cycles completed:** <int>
**Pushed SHAs:** <comma-separated list>
**Escalated review ids:** <comma-separated list or "none">

## Timeline

- <ISO-8601> bootstrap (lastBodyReviewId <id>; line-comment threads state-derived)
- <ISO-8601> review <id> from <login> — actionable, pushed <sha>
- <ISO-8601> review <id> from <login> — ambiguous, decision review-<id> posted
- ...
- <ISO-8601> PR <merged|closed> — watcher terminal
```

## Not in the slot

`cycle.json` and `requirements.md` are not seeded or read. `muggle-do` reads reviews off GitHub each invocation.

## `watch-heartbeat`

Touched (mtime refreshed) by the watch loop every iteration — content irrelevant. The slot's liveness beacon: a quiet loop writes no log lines, so mtime is the only proof it is still polling. Read by [`reconcile.md`](reconcile.md) Step 3.6; a beacon older than 15 minutes means the poller is dead.

## `watch-watermark.env`

The watch loop's comparison floor — plain `KEY=VALUE` lines, one file per slot:

- `REV` — highest submitted-review id already handled
- `COM` — highest thread-comment id already handled
- `CONV` — highest human conversation-comment id (top-level PR comment, Conversation tab) already handled. The loop's projection drops muggle's own posts and bot authors before taking the max, so the loop's signed reply never lifts it. A watermark without the key predates the floor: arming seeds it from the drain's read, and a loop running over such a watermark floors at its own first read until then.
- `THREADS` — semicolon-joined ids of threads already known unresolved
- `CIRED` — the red key `<head_sha>@<red-check-runs>` (each failed check's `name#run-id`, sorted — the red-check-runs field of [`../../scripts/pr-watch-state.jq`](../../scripts/pr-watch-state.jq)) of a red verdict fix-ci is finished with: `head_sha` ∈ `ci_escalated_shas` with an attempt behind it, or `ci_fix_attempts[sha] >= 3`. Empty when the checks are green, still pending, unseen, or red with fix-ci not finished — the last so the loop reports it. A lone attempt never floors: the count is written before the fix runs, so it proves a cycle started, not that anything on the PR changed. The floor is a red key rather than a monotonic id because the rollup flips green↔red and resets on each push, and it carries run ids because a settled walkthrough comment or a rerun publishes a new run on the **same** head — a red verdict from that run is what fix-ci waits on, so it wakes the loop again ([`arm-watcher.md`](arm-watcher.md)).
- `REBASED` — the `rebase_key` (`<head_sha>..<base_tip_sha>`) whose behind/conflicting state a rebase cycle already attempted (`conflict_resolve_attempts[key] >= 1`); empty when the branch is current with its base, unseen, or stale with no attempt. Keyed on the pair, not a monotonic id, because staleness depends on both sides — the loop fires once per newly-due pair and re-arms when the head or the base moves. Same key [`contract.md`](contract.md) Steps 5–6 dedup rebase dispatch on; the loop only signals a due rebase, the tick's verdict applies the budgets.
- `BLOCKED_CIDIGEST` — the head's `ci_digest` at the moment a block was flagged (the same signature `blocked.fingerprint.ci_digest` carries); empty whenever the watch is not blocked. Non-empty arms the loop's blocked-resume probe: while set, the loop wakes on any move of the live digest away from this value, so a block resumes on a green pass, a rerun, or an external deploy check — not only on red. Written by [`blocked-tick.md`](blocked-tick.md) when a block is flagged and cleared to empty when it resumes.
- `CI_RETRY_AT` — `last_seen.ci_wait.retry_at` in epoch seconds when the wait names the head, empty otherwise. Every arm seeds it. Non-empty arms the loop's retry wake: once the clock passes it, the loop reports the repair as due again, because nothing on the PR moves when a provider recovers.
- `FORWARD_HOLD` — no longer written. The hold lives only in `last_seen[<pr>].forward_stages_in_flight`, which the loop reads on every poll: while it is set the loop raises no CI-red, rebase, blocked-resume or retry wake, since the pipeline that owns the PR tests and reports its current head itself; reviews, comments, threads, terminal state and decision answers still wake. A watermark still carrying `FORWARD_HOLD="1"` was armed by an earlier release whose loop reads that copy instead, so it never sees the hold lift; [`contract.md`](contract.md) Step 7.5 re-arms it.
- `DECISIONS` — the open decisions asked on the PR, `<decisionId>:<commentId>` comma-joined; seeded by every arm from `last_seen.decisions`. The loop wakes with `decision answered` when one's comment gains a ticked option or a qualifying `muggle` reply: a bare one, giving only the option, answers the newest decision posted before it, and one naming a decision id answers that decision.
- `DOC_DECISIONS` — the open decisions asked in a spec document, `<decisionId>:<repo-relative path>` comma-joined; seeded by every arm from the `spec` records in `last_seen.decisions`. The loop wakes with the same `decision answered` line on a qualifying `muggle` reply naming the decision id, or when the decision's block at the PR head has exactly one box ticked. A bare reply never answers one. Ticking a box is a commit, so the loop reads each file once when the head moves off the one recorded in [`watch-doc-read.env`](#watch-doc-readenv), and never on a quiet poll.
- `TICKET_DECISIONS` — the open decisions asked on a Linear issue, `<decisionId>:<Linear issue id>` comma-joined; seeded by every arm from the `ticket` records in `last_seen.decisions`. While it is non-empty the loop runs `pr-watch-verdict.mjs ticket-answers` every fifth poll, the first included, and wakes with the same `decision answered` line for each answer it prints. That read records nothing; the tick's `muggle decision read` does. The command reads `last_seen.json` on stdin. A failed read, a missing `LINEAR_API_KEY` or an unreadable `last_seen.json` included, is appended to `watch-fetch.log` as an `ERROR` line and never ends or wakes the loop.
- `REBASE_HELD` — `1` when the PR has spent its catch-up rebase budget (`catch_up_rebases` has reached [`maxCatchUpRebases`](../muggle-preferences/preference-gates/maxCatchUpRebases.md)), empty otherwise. While set, the loop raises no rebase wake and records no rebase as due however far the base moves: the tick's verdict refuses every rebase until the owner raises the cap, so a wake would only ask for work it turns down. Every arm recomputes it, so a raised cap lifts the hold at the next re-arm.

Arming never seeds `REV`, `COM` or `CONV` past feedback `last_seen.json` does not record as handled or escalated: each is capped one below the lowest unhandled body-only review, unanswered thread comment, or conversation comment the arm read, so the loop's first poll reports it ([`arm-watcher.md`](arm-watcher.md)). It caps [`watch-reported.env`](#watch-reportedenv) the same way.

Written whole-file by the orchestrating session — the review/comment/CI/rebase floors seeded at arm time (`REV`/`COM`/`CONV`/`THREADS` to the **drain's own observed max** on a first arm, and carried forward from this file on a re-arm, dropping threads since resolved, so a review that landed after the session's last read stays above them; `CIRED`/`REBASED` to the red head and stale key a cycle already attempted, `REBASE_HELD` from the rebase budget) and advanced after every cycle to the **handled wave's snapshot** (the max review-id, comment-id and conversation-comment id the cycle read at the start of handling, captured before replies were posted); `BLOCKED_CIDIGEST` is set and cleared by the blocked-tick flag/resume path, and every arm re-seeds it from `last_seen.blocked.fingerprint.ci_digest` so a re-arm keeps the resume probe live. **Never** derived from a fresh fetch taken after the drain or after replies land: a later fetch includes ids that arrived in the handling window and were never read, and marking them seen swallows them ([`arm-watcher.md`](arm-watcher.md)). The advance also never moves any floor past an unresolved thread the cycle left unaddressed. Read by the watch loop each iteration; the loop never writes it. A stale watermark makes the next reported event the loop's own reply.

**Never `source` this file, and quote or extract values.** `THREADS` holds bare semicolons: sourced unquoted, the shell splits the line at the first `;` and silently drops every id after it — the loop then re-reports known threads as new. The watch loop must extract values verbatim (e.g. `grep '^THREADS=' | cut -d= -f2- | tr -d '"\r'`), tolerating quotes and CRLF; writers should quote the value anyway.

## `watch-due.env`

The work the watch last saw due on its PR, for the owning session's turn-end gate — plain `KEY="value"` lines, one file per slot:

- `HEAD` — the head SHA the observation was made on.
- `REBASE_DUE` — the `rebase_key` found behind or conflicting with the base; empty when the branch is current.
- `CI_RED_HEAD` — the head whose checks settled red; empty when CI is green or still pending.
- `HELD_HEAD_MOVED` — the head SHA the PR moved to while `forward_stages_in_flight` was set. Recorded without a wake.
- `BLIND_SINCE` / `BLIND_UNTIL` — epoch seconds of a GitHub rate-limit window the loop waited out instead of polling. Cleared on the first good poll, which logs the window to `watch-fetch.log`.
- `FEEDBACK_REVIEWS` / `FEEDBACK_CONVERSATION` / `FEEDBACK_THREADS` — the arm read's body-only review ids, conversation comment ids and unanswered `<comment>:<review>` threads, comma-joined as [`../../scripts/pr-watch-state.jq`](../../scripts/pr-watch-state.jq) lists them; written only when the arm found any of them unhandled, empty otherwise. The loop carries them through its rewrites, and the next arm replaces them.

The file is **empty** when nothing is due. Written by [`../../scripts/pr-watch-arm.sh`](../../scripts/pr-watch-arm.sh) from the drain's read and rewritten by the loop whenever what is due changes; the session never writes it. The follow-through Stop gate ([`../../hooks/README.md`](../../hooks/README.md)) blocks the turn end while a non-empty record in a slot this session owns names work with no matching attempt in `last_seen.json`: a `REBASE_DUE` key with no `conflict_resolve_attempts` entry (under `autoRebase=always`, budget left), a `CI_RED_HEAD` with no `ci_fix_attempts` entry, or feedback the arm's actionable rules still find unhandled — a body-only review above `lastBodyReviewId` or a conversation comment above `lastConversationCommentId`, not escalated, or a thread comment above the watermark's `COM` whose review is not escalated. Whether a loop already reported that feedback does not matter. A later tick's `prs.json` naming another head supersedes the rebase and CI fields, never the feedback: a reply is owed to the comment, not the commit.

## `watch-reported.env`

What the slot's loops already reported to the session — `KEY="value"` lines like the watermark's, written only by the loop, and only on the poll that ends it with a report:

- `REV` / `COM` / `CONV` — the newest review, thread-comment and human conversation-comment ids that poll saw; each one at or below them was reported or already floored.
- `THREADS` — the threads unresolved at that poll.
- `CIRED` / `REBASED` — the red key and the rebase key a loop reported.
- `BLOCKED_CIDIGEST` / `BLOCKED_FOR` — the CI digest a blocked-resume wake reported, and the watermark's `BLOCKED_CIDIGEST` it was reported under. It quiets only that block, so the same digest can resume a later one.
- `CI_RETRY_AT` — the repair-wait retry time a loop reported elapsed. A failed retry records a later one, which wakes again.

A loop fires only on what sits above both this file and [`watch-watermark.env`](#watch-watermarkenv). Every report ends a loop, so no floor can live in its memory: without this file, anything the session saw and chose not to act on — a red check under `HOLD WATCH` — would end every fresh loop on its first poll. Reported is not handled, though: every arm caps `REV`, `COM` and `CONV` here exactly as it caps the watermark's, one below the lowest feedback `last_seen.json` records neither handled nor escalated, so a re-armed loop reports it again. Feedback the cycle handled or escalated has no cap and stays quiet. The one exception is a muggle watch service arm while a report waits in `watch-service.queued.out`: that report already wakes the owner. Read it as the watermark is read, never by `source`.

## `watch-doc-read.env`

`HEAD="<sha>"`: the PR head the loop last read the `DOC_DECISIONS` spec documents at. Written only by the loop, after a read at a new head succeeded; a failed read leaves it, so the next poll reads again. Absent, the loop's first poll reads them. It outlives the loop, so a loop restarted after the owner's commit landed still reads that head. Read it as the watermark is read, never by `source`.

## `watch.pid`

A single line: the process id of the watch loop that currently owns this slot. Written once by the loop itself on start (`echo "$$" > watch.pid`); read by two parties, never rewritten in place:

- **arm-watcher's pre-arm dedup** ([`arm-watcher.md`](arm-watcher.md) Step 3) reads it and, if the PID is live (`kill -0`), skips arming — one live watcher per slot.
- **the loop's own supersede guard** (`watcher_superseded`, [`../../scripts/pr-watch-guards.sh`](../../scripts/pr-watch-guards.sh)) compares it to `$$` each iteration and exits when they differ — a newer arm that overwrote the file steps the old loop down.

This is the lease that keeps orphaned watchers from accumulating across sessions: the in-session task dying does not stop the detached OS loop it launched (notably on Windows), so slot ownership is tracked by a durable PID on disk, not by the live task list. It is not seeded, migrated, or cleaned up — a stale PID (loop already dead) simply fails the `kill -0` liveness check and the next arm proceeds.
