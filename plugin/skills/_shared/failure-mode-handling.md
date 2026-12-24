# Failure-Mode Handling — Shared Reference

> Source of truth for **(a)** the pre-execution replay-vs-regen choice and **(b)** the post-execution failure router used by `muggle-test`, `muggle-test-feature-local`, `muggle-browser-task`, and `muggle-test-regenerate-missing`. Skills MUST link here rather than restate the rules.

## The contract

Every decision in this doc follows the same shape:

1. **Classify** — pick a bucket from a fixed taxonomy based on the available signals.
2. **Suggest** — present the bucket-specific suggestion to the user via the question tool.
3. **User decides** — the user always makes the final call. Never auto-act.
4. **Emit telemetry** — record `(aiClassification, aiSuggestion, userAction, signals)` via `muggle-local-telemetry-event-emit` so the rules can be refined later from real data.

The classification rules below are **starting heuristics**. Trust the AI's bucket only enough to phrase a default suggestion — let the user override freely.

---

## F. Run-level verdict taxonomy

The buckets in sections A–C operate **per script** (one classification per test-case execution). This section defines the **single verdict** an acceptance-tester subagent returns to its orchestrator — one verdict per PR / per dispatched run, summarizing every test case it touched.

### Verdicts

| Verdict | Meaning |
|---|---|
| **PASS** | All relevant test cases ran and passed. The PR's user-visible change is exercised and works. |
| **FAIL** | At least one test case demonstrated wrong behavior caused by the PR code. The PR is regressive. |
| **PARTIAL** | Some relevant tests passed; some were INCONCLUSIVE (not failed). Useful coverage, with gaps. |
| **INCONCLUSIVE** | All relevant tests were blocked by environment factors — script staleness, empty local DB, missing fixtures, tests out of date relative to current master UI. **Not a regression signal.** |
| **BLOCKED** | An infra blocker prevented any meaningful execution: Auth0 tenant rejecting test emails, dev server unreachable, MCP service down, port wouldn't bind. **Not a regression signal.** |
| **SKIPPED** | No code under test — placeholder branch, empty diff vs. master, deliberate no-op change. |

A Studio verdict `insufficient_balance` is a billing stop, not a verdict on the app: the run judged nothing. It is not debugged and not rerun until the balance changes:

- **Local run** — the execute result and `muggle-local-run-result-get` carry an `**Out of balance:**` line. Raise an `owner-wallet-<walletId>` request for the top-up per [owner requests](decisions/owner-requests.md); the agent opens no checkout. A `**Model source:**` line on the same run is relayed once per session, however many runs stop for credit.
- **Remote tool refused** — the error carries `code: "INSUFFICIENT_BALANCE"` and the wallet facts in `details`. Raise the same request. When `details.canViewerPurchase` is `false` the wallet is an organization's the user cannot top up: address the request to the organization's billing owner (an owner of `details.organizationName`) per [owner requests](decisions/owner-requests.md).
- **Project cap** — `code: "PROJECT_TOKEN_CAP_REACHED"` names `monthlyTokenCap` and `tokensUsedThisMonth` in `details`; the project owner raises the cap.

A remote run whose data carries `failureGuidance` is reported from it — its `summary`, `whoFixes` and `nextAction` — never from the raw `error` string.

PASS and FAIL are the only verdicts that say something about the PR itself. PARTIAL means "some coverage, some gaps." INCONCLUSIVE, BLOCKED, and SKIPPED all mean **don't draw a regression conclusion from this run** — they signal an environment, script, or input problem, not a product defect.

### Mapping per-script buckets to run verdicts

When the subagent aggregates per-script results from sections B and C into one verdict:

| Per-script bucket | Section | Typical run verdict |
|---|---|---|
| `infra` (replay or regen) | B / C | **BLOCKED** |
| `stale-script` (replay) | B | **INCONCLUSIVE** |
| `product-defect` (replay) | B | **FAIL** |
| studio verdict `bug_detected` (replay or regen) | B / C | **FAIL** |
| `product-uxux` (regen) | C | **FAIL** |
| `agent-course` (regen) | C | **INCONCLUSIVE** (agent couldn't complete, not a PR defect) |
| `transient` (regen) | C | retry once; if still transient → **INCONCLUSIVE** |
| `test-precondition` (replay or regen) | B / C | **INCONCLUSIVE** (the test's starting state was never met, not a PR defect) |

A deliverable check ([`deliverable-categories.md`](deliverable-categories.md)) carries no bucket; its own `FAIL` or `INCONCLUSIVE` verdict counts as a test case's **FAIL** or **INCONCLUSIVE** here.

When a run mixes buckets across multiple test cases, take the most-significant verdict in this priority order: **FAIL > PARTIAL > BLOCKED > INCONCLUSIVE > SKIPPED > PASS**. If any one test case maps to FAIL, the run is FAIL. If some passed and some were INCONCLUSIVE, the run is PARTIAL.

### How orchestrators consume the verdict

Subagents return the verdict as part of a structured block, not free-form prose. The orchestrator parses this block to decide whether to post a "regression" PR comment, a "needs investigation" comment, or skip the PR. See `agents/acceptance-tester.md` for the exact block format the subagent must emit.

---

## A. Pre-execution: replay vs regen (used by `muggle-test`)

Run during change analysis, **per impacted test case**. Picks the initial execution mode before Step 7. Other skills with a single user-picked target (`muggle-test-feature-local`, `muggle-browser-task`) skip this section — the user already chose.

### Inputs

- The change summary from `git diff` (file paths + diff content).
- The test case (title, description, instructions, last passing run timestamp).
- Existing test scripts for that test case from `muggle-remote-test-script-list`, scoped to the run's lane: pass `runEnvironmentType: "local"` in Local mode (Step 7A), `"remote"` in Remote mode (Step 7B). The lane is fixed at runtime — it selects the versioned runSettings the cloud resolves — so a local run keys replay-vs-regen off the localhost-lane script and a remote run off the deployed-lane script, never the other lane's.

### Rules (fire in order; first match wins)

| # | Condition | Mode | Reason |
|---|---|---|---|
| 1 | No replayable/succeeded script exists for the test case | `regen` | Nothing to replay. |
| 2 | A changed file looks like UI/markup mapped to this test case (component, page, route, template, JSX/TSX/Vue/Svelte/HTML, CSS that changes layout or selectors) | `regen` | Selectors likely broken — replay would fail on staleness. |
| 3 | Last successful run was > **30 days** ago | `regen` | Drift accumulates; the saved script is stale even without a flagged change. |
| 4 | Otherwise — changes are logic-only / backend / styling-without-DOM-impact | `replay` | Selectors should still work; replay catches real regressions. |

### Mapping "changed file → test case"

Use the test case's `instructions` and `goal` text plus filenames in the diff. Match heuristically — a test case titled "Submit signup form" plus a diff in `app/auth/signup/page.tsx` is a clear match. When in doubt, prefer `regen` (rule 2 wins) — a needless regen wastes budget; a stale replay fails the test for the wrong reason.

### Telemetry

Emit **`pre-execution-classification`** for every test case in the batch, before execution starts:

```json
{
  "eventType": "pre-execution-classification",
  "skillName": "muggle-test",
  "aiClassification": "replay" | "regen",
  "aiSuggestion": "<same as classification>",
  "testCaseId": "<id>",
  "projectId": "<id>",
  "signals": ["rule-1-no-script" | "rule-2-ui-changed" | "rule-3-stale-30d" | "rule-4-default-replay"],
  "metadata": { "lastPassedAgeDays": <n>, "changedFilesMatched": ["..."] }
}
```

Skill MAY surface the per-test-case decision in the report (e.g., "regenerating 3, replaying 5") so the user can override before execution. If the user overrides, emit a follow-up event with `userAction` set to the overriding mode.

---

## B. Post-replay failure (used by all four skills with replays)

Triggered when `muggle-local-execute-replay` returns `status: "failed"` (or non-zero Electron exit) **and** the run is not an orchestration timeout already covered in `muggle-test-feature-local/SKILL.md` Step 6.

### Buckets

| Bucket | Meaning |
|---|---|
| **infra** | Something is wrong inside Muggle Test itself (e.g., click didn't register on a clearly-clickable element, Electron crash, browser engine quirk). Not the user's fault and not a stale script. |
| **stale-script** | The test script no longer matches the live UI (selectors moved, label paths changed, page renamed). The product still works; the script is out of date. |
| **product-defect** | The script and infra are fine; the user's app actually misbehaved (assertion failure on previously-passing step, unexpected error, wrong page after action). This is the failure mode acceptance testing exists to catch. |
| **test-precondition** | The product behaves correctly for the data it has; the test asserts on state the test account never held. The asserted record, row, or value is missing because nothing in the test created it — stale or missing test data, a prerequisite the test case assumes but never sets up. Example: a test asserting a billing debit row shows token counts, on an account whose every debit predates the code that records counts. The test is wrong, not the product. |

### Where to read signals

Call `muggle-local-run-result-get` (local) or the remote equivalent and read **structured fields**, not `execute`'s response stdout tail (it's a truncated display excerpt and routinely cuts off mid-sentence). Order:

1. `Status` + `Error` — the verdict and the one-line cause.
2. `muggle-local-run-steps-get` with the `runId` (local) — what the agent attempted, each step beside the frame it produced. This replaces reading `action-script.json` out of `artifactsDir` by hand.
3. `Artifacts` section, when present — opens `artifactsDir`. Read `results.md` for the per-step verdict on a passing run.
4. `stdout.log` / `stderr.log` only when the Artifacts section is absent or `results.md` doesn't exist (e.g. early Electron failure).

### Initial signal heuristics

- **infra** signals: `electron-crash`, `chromium-error`, `click-no-effect-on-clickable-element`, `timeout-on-trivial-wait`, `internal-error-in-mcp-output`.
- **stale-script** signals: `element-not-found`, `selector-timeout`, `label-path-mismatch`, `nav-target-404`, `aria-label-changed`.
- **product-defect** signals: `assertion-failed-on-passing-step`, `unexpected-error-toast`, `wrong-page-after-action`, `network-500-from-app`, `form-validation-rejected-valid-input`.
- **test-precondition** signals: `asserted-record-absent`, `empty-state-where-rows-expected`, `fixture-predates-change`, `prerequisite-state-never-created`. The frames show the page rendering correctly for the data present — the list loads, the row that exists is right — and the asserted state is simply not in the account. Before settling on it, confirm the product produces that state when exercised: a page that cannot show token counts on a fresh debit is a **product-defect**.
- Studio verdict `bug_detected` (`**Studio Verdict:** Bug Detected (bug_detected)` on `muggle-local-run-result-get`) settles the bucket as **product-defect**, status `failed`: it is a product bug the run proved. Surface it to the user as a bug in their app; do not retry, regenerate, or debug the test.

If signals span multiple buckets, pick the most specific one and list all signals in telemetry — the user can override.

### Suggestions per bucket

Present via the question tool. The first option is the AI's recommendation (label it `(Recommended)`); always include the others so the user can redirect. **Always include "Skip — just report" so the user can opt out without committing to anything.**

| Bucket | Recommended suggestion | Other options |
|---|---|---|
| **infra** | Report bug to Muggle AI → invoke `muggle-feedback` skill with `category: "muggle-infra"` (and run id / signals). | Retry; muggle-feedback (different category); Skip. |
| **stale-script** | Regenerate the script → call `muggle-local-execute-test-generation` (or remote equivalent) for this test case, then re-replay. | Retry as-is; muggle-feedback; Skip. |
| **product-defect** | Surface as a real defect — show the failing step + screenshot + one-line summary; offer to share via email/SMS/file ticket (see "Sharing real defects" below). | muggle-feedback (if the script's *expectation* was wrong); Retry; Skip. |
| **test-precondition** | Repair the test, not the product → update the test case (`muggle-remote-test-case-update`) so it creates the state it asserts on: a setup step that produces the record, a seeded precondition, or a prerequisite test case it chains after. Then regenerate the script and re-run. Never weaken the assertion to fit the data. | Retry; muggle-feedback; Skip. |

### Sharing real defects

When the user picks "share / file ticket" on a `product-defect`:

1. Build a one-paragraph summary: test case title, failing step, expected-vs-actual, screenshot path, run id.
2. Ask with the question tool: where to share?
   - Email — open `mailto:` with the summary pre-filled.
   - SMS — copy the summary to clipboard, instruct user to paste.
   - File ticket — if `gh` is available and there's a repo, offer `gh issue create` with the summary as the body; otherwise copy summary and instruct user.
   - Skip — just keep the report.
3. Record the choice in telemetry (`userAction: "share-email" | "share-sms" | "share-ticket" | "skip"`).

### Telemetry

Emit **two events per failure**: one when the AI classifies (before asking the user) and one when the user picks an action.

```json
{
  "eventType": "replay-failure-classified",
  "skillName": "<this skill>",
  "aiClassification": "infra" | "stale-script" | "product-defect" | "test-precondition",
  "aiSuggestion": "report-bug" | "regenerate" | "share-defect" | "repair-test",
  "runId": "<local run id>",
  "testCaseId": "<id>",
  "projectId": "<id>",
  "signals": ["element-not-found", "selector-timeout"],
  "metadata": { "failingStep": "<step name>", "errorExcerpt": "<first 200 chars>" }
}
```

```json
{
  "eventType": "replay-failure-resolved",
  "skillName": "<this skill>",
  "aiClassification": "<same as above>",
  "aiSuggestion": "<same as above>",
  "userAction": "regenerate" | "report-bug" | "share-email" | "repair-test" | "retry" | "muggle-feedback" | "skip",
  "runId": "<local run id>",
  "testCaseId": "<id>",
  "projectId": "<id>"
}
```

The `(aiSuggestion, userAction)` pair is the metric we tune from — when they diverge, the classifier needs work.

---

## C. Post-regen failure (used by all four skills with generation)

Triggered when `muggle-local-execute-test-generation` (or the remote equivalent) returns `failed`, exit 26, `goal_not_achievable`, or any other non-passing terminal state.

### Buckets

| Bucket | Meaning |
|---|---|
| **transient** | Network blip, single LLM call failed, intermittent flake. Likely succeeds on retry without changing anything. |
| **infra** | A Muggle Test bug stopped generation from progressing (handler crash, schema validation in our code, deterministic LLM-pipeline failure). |
| **agent-course** | The generation agent went down a wrong path (chose the wrong button, misread the goal, looped on a blocking modal). The product is fine and the test case is fine — the agent's *course* needs steering. |
| **product-uxux** | The product itself blocks the test (broken page, missing element, server error). Agent can't proceed because the feature doesn't actually work. |
| **test-precondition** | As in section B: the agent reached the assertion and the state it checks was never created in the test account. Same signals, same suggestion. |

### Where to read signals

Same rule as section B: read **structured fields** from `muggle-local-run-result-get`, not `execute`'s response stdout tail. The `Artifacts` section is present on failed regen too — `action-script.json` is included when generation reached the step-emission stage (typical for `goal_not_achievable`: the agent's attempted steps + halt summary). `results.md` is absent on failure; the per-step frames are not — electron-app writes those as it goes, so a halted run still has one per step taken.

Order:

1. `Status`, `**Studio Verdict:**` and `Error` — the verdict and one-line cause. `Error: Studio finished the run without passing it` is Studio's exit code 26: the verdict line says why, typically `goal_not_achievable`.
2. `muggle-local-run-steps-get` with the `runId` — the steps the agent attempted, its own explanation of each, the frame each produced, and the closing `summaryStep` verdict. Read this before trusting the verdict: a `goal_not_achievable` whose frames show the thing it calls missing is a false negative, not a defect.
3. `stdout.log` / `stderr.log` at `artifactsDir/` — last 100 lines is usually enough; look for the final structured summary the generation agent emitted (it appears near the end as a JSON-ish block, not in the truncated execute tail).
4. Remote regen — fetch the workflow run with `muggle-remote-wf-get-ts-gen-latest-run`; signals live in `summaryStep` and the per-step list there.

### Initial signal heuristics

- **transient**: `network-error`, `llm-rate-limit`, `single-tool-call-error`, run had partial progress then died.
- An `llm-rate-limit` while `muggle llm-source --show` reports a source other than Muggle AI credit is the user's own provider's usage limit or quota. Besides the bucket's suggestion, say once per session that `muggle-model-source` switches the source, Muggle AI credit included.
- **infra**: `electron-mcp-handler-crash`, `internal-validation-error`, `pipeline-stuck`, identical failure repeated more than twice.
- **agent-course**: `goal_not_achievable` with summary mentioning the agent picked a different element, looped on a modal, kept trying the same wrong action; many steps but no real progress.
- **product-uxux**: server 5xx in step screenshots, "page not found" reached repeatedly, expected element provably absent (visible in screenshot), product clearly broken in the artifact log.
- Studio verdict `bug_detected` (`**Studio Verdict:** Bug Detected (bug_detected)` on `muggle-local-run-result-get`) settles the bucket as **product-uxux**, status `failed`: it is a product bug the run proved. Surface it to the user as a bug in their app; do not retry, regenerate, or debug the test.

### Suggestions per bucket

Present via the question tool. **Always show the run summary first** so the user has context, then offer the bucket's recommended action plus alternatives.

| Bucket | Recommended suggestion | Other options |
|---|---|---|
| **transient** | Retry as-is. | muggle-feedback; Edit test case; Skip. |
| **infra** | Report bug to Muggle AI → `muggle-feedback` with `category: "muggle-infra"` (run id, signals, summary excerpt). | Retry; Skip. |
| **agent-course** | Steer the agent → invoke `muggle-feedback` skill so the user describes what should have happened; the workflow re-runs with the corrected course. | Retry; Edit test case; Skip. |
| **product-uxux** | Wait for fix — share the run summary + screenshot to the dev. Offer email / SMS / file ticket (see "Sharing real defects" in section B). | Retry once the fix lands; muggle-feedback; Skip. |
| **test-precondition** | Repair the test, per section B. | Retry; muggle-feedback; Skip. |

### Telemetry

Same two-event pattern as section B, with `eventType` values `regen-failure-classified` and `regen-failure-resolved`. `aiClassification` is one of the five bucket strings; `userAction` is the user's pick.

```json
{
  "eventType": "regen-failure-classified",
  "skillName": "<this skill>",
  "aiClassification": "transient" | "infra" | "agent-course" | "product-uxux" | "test-precondition",
  "aiSuggestion": "retry" | "report-bug" | "muggle-feedback" | "wait-and-share" | "repair-test",
  "runId": "<local run id>",
  "testCaseId": "<id>",
  "projectId": "<id>",
  "signals": ["goal_not_achievable", "loop-on-modal"],
  "metadata": { "summary": "<excerpt>", "stepsCompleted": <n> }
}
```

---

## D. Emitting telemetry — implementation notes

- Tool: `muggle-local-telemetry-event-emit` (local-only, fire-and-forget).
- Sink: `~/.muggle-ai/telemetry/failure-events.jsonl` (one JSON record per line, append-only).
- Never block the skill on a telemetry call. If the tool errors, log and continue.
- Always emit the **classified** event before asking the user, and the **resolved** event immediately after the user picks. Don't merge them into one event after the fact — the *latency* between AI suggestion and user choice is also data.
- For the pre-execution classifier (section A), the event has no separate "resolved" pair unless the user actively overrides; if they do, emit a single follow-up `pre-execution-classification` event with `userAction` set.

## E. What this doc deliberately does not bake in

- **Quantitative thresholds** beyond rule A.3 (30-day drift). Bucket signal lists above are an initial best guess; once telemetry has data, the user will refine which signals reliably indicate which bucket.
- **Auto-retry**. There is no "if X then automatically rerun" path anywhere. The user decides every time — that's the whole point of the contract.
- **Cross-bucket fallbacks**. If the AI mis-classifies, the user picks a different option from the question-tool options; the AI does not retry classification.
