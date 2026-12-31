# Dev Loop — Run a Test

> The local dev loop: run one test case in the browser (replay an existing script, or regenerate from the case), then record the result. Source of truth for the run mechanics; the sibling files in this folder own each invariant.

Not owned here — the caller resolves and passes in: which test cases to run, replay-vs-regen classification and failure routing ([`../failure-mode-handling.md`](../failure-mode-handling.md)), dev-server readiness ([`../dev-server-readiness.md`](../dev-server-readiness.md)), validation context ([`../resolve-e2e-validation-context.md`](../resolve-e2e-validation-context.md)), and PR posting ([`../../muggle-pr-visual-walkthrough/SKILL.md`](../../muggle-pr-visual-walkthrough/SKILL.md)).

## Inputs

The caller resolves these before the loop and supplies them per test case:

- `mode` — `replay` or `regen`, already chosen (by the user, or by [`../failure-mode-handling.md`](../failure-mode-handling.md) for change-driven callers).
- `localUrl` — local execution target. Local-only; never changes the cloud project or test definitions.
- `cwd` — absolute path of the active working tree (PR-branch worktree if one exists, else repo root). Names the run's work session — the checkout its stack lease is keyed on — and the checkout the execute tools check for freshness.
- `baseBranch` — the change's base, only when it is not the remote default (a stacked change, a PR into a release branch). Omitted, the tools check `cwd` against the remote default.
- `testCase` / `cloudTestCaseId` / `projectId` — the cloud test case, its id and its project.
- `showUi` — from the caller's `showElectronBrowser` resolution: omit for visible, `false` for headless.
- `lightMode` — `true` only when the user asks for the Standard tier (Claude Sonnet 5.5, faster and lower cost), whether they call it Standard, light, faster or cheaper; omit otherwise, which runs the Premium tier (Claude Opus 5.5, the default).

The tool boundary is fixed: cloud reads (`muggle-remote-*`) resolve definitions and scripts; local tools (`muggle-local-*`) run the browser, fetch results, and publish.

## Records

A test case runs once per runSettings record its local lane fans out to. Before its first run, call `muggle-remote-fan-out-plan` with `projectId`, `testCaseId` and `runEnvironmentType: "local"`. Pass `fanOutChoice` only when the user named one (`primaryOnly`, `allNow`); the records it leaves out are listed in `notRunRunSettingsIds` and are not results.

- **`records` empty** — one run, as the Sequence below describes.
- **Otherwise** — one run per record, in `records` order:
  - In `replay` mode, a record with a `testScriptId` → the Replay branch with that id in step 1. The script names its record, so the replay is filed under it.
  - In `regen` mode, or a record without a `testScriptId` → the Regen branch, passing the record's `runSettingsId` and `displayResolution` to `muggle-local-execute-test-generation`.
- **Gate** — when `isSecondaryGatedOnPrimary` is true, read the first record's run with `muggle-local-run-result-get` before starting another. A `Status` other than `passed` → run none of the rest: each becomes a result with `status: "skipped"`, `reason: "primary failed"`, its record's `runSettingsId` and `resolutionLabel`, and no `runId`. A skipped record launched nothing, so it never goes through failure handling. When the gate is false, run every record.

Every run's result carries its record: `runSettingsId` is the run result's `cloudRunSettingsId` (see [`failures.md`](failures.md)) and `resolutionLabel` is the plan record's. Rerunning one record's run, including the debug path's "give feedback & rerun", is the Regen branch with that record's `runSettingsId` and `displayResolution`.

## PR progress

When `cwd`'s branch has a PR, its reviewers see the batch move. Before the batch's first execute call — prerequisite generations included — post the test cases about to run, in run order, as a background shell command (or with a trailing `&`), so nothing waits on it:

```bash
echo '[{"testCaseId":"<id>","title":"<title>"}]' | muggle e2e-plan --cwd "<cwd>"
```

It writes them as queued rows under the in-progress banner of the PR's walkthrough comment, and prints `{"posted":false}` when the branch has no PR — never wait on, retry, or report it. Each row then fills in as its execute call returns, from a hook that runs off the main thread; a case the plan did not name, such as a prerequisite, is appended as its own row. A caller running a wave provides its member list as input: a session `state.md` under `~/.muggle-ai/muggle-do/sessions/` recording `Wave: on` and one member line per repo, naming its branch and PR. When `cwd`'s branch is one of those members, the plan, the banner and every row land on each member's PR, not only on `cwd`'s. Never post per-case updates by hand. The run's walkthrough replaces the whole table once it posts.

## Sequence

The machine's local-run lock belongs to one work session at a time: the checkout holding the stack lease. Once the session holds it, **execution is concurrent**: issue the execute call of every case whose prerequisites are met, all together. A case whose prerequisite another case in the batch produces starts when that case passes, in test-graph order. Calls of another session wait inside the tool until this session's runs end; while one waits, this session's later calls queue behind it rather than pass it, and the session's idle window between runs keeps out only lower-class runs. Free memory decides how many of the session's browsers run at once (`MUGGLE_LOCAL_RUN_CONCURRENCY` caps it instead). An installed Studio that predates per-run sessions runs the session's cases one at a time, and the tool enforces that too. The pre/post fetches are independent across test cases and go out in parallel batches around the execute calls.

Per test case, or per record when it has [records](#records), branch on `mode`:

**Replay**
1. `muggle-remote-test-script-get` (the record's `testScriptId`; with no records, the latest replayable script — the lane-scoped one the caller resolved during classification per [`../failure-mode-handling.md`](../failure-mode-handling.md) §A) → note `actionScriptId`.
2. `muggle-remote-action-script-get` with that id → full `actionScript` (see [`action-script.md`](action-script.md)), plus the `pinnedAccount` and `freshSession` its `actionParams` recorded.
3. `muggle-remote-test-case-get` for the script's `testCaseId` → its current `description`, which holds the run's [limits](../test-case-design.md#limits).
4. `muggle-local-execute-replay` with `testScript`, `actionScript`, `testCaseDescription` (that `description`), `localUrl`, `cwd`, `showUi`, `pinnedAccount` and `freshSession` (each copied from the recording's `actionParams` when present; see [`fresh-session.md`](fresh-session.md)), `timeoutMs` (see [`timeouts.md`](timeouts.md)).

**Regen**
1. `muggle-remote-test-case-get` → full test case object.
2. `muggle-local-execute-test-generation` with `testCase`, `localUrl`, `cwd`, `showUi`, `freshSession` (omit it so the stored flag decides; pass it only to override for this run, per [`fresh-session.md`](fresh-session.md)), `timeoutMs`.

**A run never waits for the person.** Neither execute call passes `interactive`, which only `muggle-browser-task` passes ([`../run-handover.md`](../run-handover.md)). A step that needs the person, or an account or card the run was not given, fails at once, window shown or not; the report's `**Credentials:**` line names the step, the site, missing or rejected with its code (`needs_account`, `invalid_credentials`), and the fix. Such a run is blocked on credentials, never a product failure.

Store the returned `runId`, tagged with its `mode` and record. If a run fails, log it and continue the batch — never abort. Read the result per [`failures.md`](failures.md), then [`publish.md`](publish.md).

**A closed MCP connection is not a failure.** A call that returns `Connection closed`, or says the muggle MCP server is not connected, ran nothing. Do not retry the tool and do not ask: spawn a private `muggle serve` and send the same call over stdio JSON-RPC (`tools/call`), then carry on from the result it returns, per [`../never-block.md`](../never-block.md).

**A refused run is not a failure.** A result headed `Run refused — checkout is not on the latest …` launched nothing and has no `runId`: the `cwd` checkout lacks its base's latest commit (`BEHIND_BASE`) or carries another branch's commits (`FOREIGN_BASE`). Sync it per [`../sync-branch-with-base.md`](../sync-branch-with-base.md), re-invoke [`muggle-test-prepare`](../../muggle-test-prepare/SKILL.md) so the dev server serves the synced code, and run the case again. Never route it through failure handling or count it as a result.

**A stack refusal is not a failure either.** One local service stack serves every session on the machine, and [`muggle-test-prepare`](../../muggle-test-prepare/SKILL.md) claims the ports this checkout needs before it starts anything. A result headed `Run refused — the target port is leased to another checkout`, `Run refused — the service stack changed since this checkout claimed it` or `Run refused — this checkout's stack lease ended and its services were stopped` launched nothing: re-invoke prepare, which re-claims the stack and restarts what moved, or reports it busy with this checkout's place in line and arms the background wait whose grant wakes the session. A run result carrying the `service stack changed during this run` warning describes code that may not be this checkout's — re-run it before counting it. Never kill a peer's service to get a port, and never count any of these as a result.
