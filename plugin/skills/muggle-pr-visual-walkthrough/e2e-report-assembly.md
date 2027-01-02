# E2eReport Assembly Guide

Include **all** runs — passed, failed, **and inconclusive**. Never drop a run. Always best-effort to upload so the dashboard has a record reviewers can open from the PR — even when the local run produced zero action steps.

## Picking a status

| Status | Use when | Required extras |
|---|---|---|
| `passed` | Run completed and the assertion held. | — |
| `failed` | Run completed and the assertion failed, or the product itself broke before the assertion could be made (server error, 500, broken page). | `failureStepIndex`, `error` |
| `inconclusive` | Run could not yield a pass/fail signal for reasons **outside the product**: no replayable script existed, environment precondition unmet, infra/Electron error, agent stalled on a cookie banner or login wall, missing secrets, agent went off-course. | `reason` (one short sentence). Include every step the run produced; `steps[]` is empty only when it produced none. |

A run whose studio verdict is `bug_detected` (`**Studio Verdict:** Bug Detected (bug_detected)` on `muggle-local-run-result-get`) is `failed`, never `inconclusive`: it is a product bug the run proved. Put what the app did against what was expected in `error`; do not retry, regenerate, or debug the test.

If a test should be inconclusive but you don't have a real `runId` / `viewUrl` (e.g., generation never ran), synthesize a UUID-shaped runId and use the project runs page as `viewUrl` — the `dashboardUrl` field of `muggle-remote-project-test-runs-summary-get` for the project, resolved against the lane the MCP runs on (a hand-written `www.muggle-ai.com` URL is a dead link on staging). The schema requires both fields — but a working dashboard link is better than nothing.

A record skipped because its test case's primary failed never ran either: an `inconclusive` entry with `reason: "primary failed"`, the `runSettingsId` and `resolutionLabel` the caller carried for it, `steps: []`, and that same synthesized `runId` and project-level `viewUrl`.

## Published run (passed or failed; the common path)

The studio publishes every completed local run — pass or fail, with or without action steps — to the cloud during execution. `muggle-local-run-result-get` carries `viewUrl` and `cloudActionScriptId`; `cloudTestScriptId` is **only present for passing runs and replays** (failed generations skip the test script wrapper to avoid clobbering the canonical replay target).

Fetch step screenshots in parallel — pick the right tool per run result:

- **`cloudTestScriptId` present** → `muggle-remote-test-script-get` with that id.
- **`cloudTestScriptId` missing** (failed generation) → `muggle-remote-action-script-get` with `cloudActionScriptId`. Same `steps[]` + `summaryStep` shape; just one less hop.

For each result:

1. Build `steps[]`: `[{ stepIndex: <index>, action: steps[i].operation.action, description: steps[i].briefExplanation, screenshotUrl: steps[i].operation.screenshotUrl }, ...]`. `action` is only the operation verb (`navigate`, `click`); `description` is the agent's readable account of the step and is what the walkthrough shows — omit it only when the step has no `briefExplanation`. A non-passing run carries its steps too: fetch them with the fallback above rather than sending `[]`, which collapses its walkthrough entry to a single ending frame. Send `[]` only when the run genuinely produced no steps; those still render the failure summary header.
   Add each step's `afterScreenshotUrl` — the page after the step acted, which the action script does not store. It is the `operation.screenshotUrl` of the next step that has one, skipping steps without a screenshot (`noOp`, `proceed`, `proposeStep`, `curl`, `secretSave`, `generateManagedProfile`), and for the last such step the `summaryStep.operation.screenshotUrl`. Omit it when neither exists; the walkthrough then shows the before screenshot alone. This is the same pairing the Muggle AI dashboard shows.
2. `viewUrl` — from the run result (deep-links to the specific run).
3. `status` — from `muggle-local-run-result-get`.
4. If failed: also capture `failureStepIndex`, `error`, `artifactsDir` from the run result.
5. `runSummary` — the run's closing halt step, which the script stores as `summaryStep` apart from `steps[]` (replays drop the recorded halt from `steps[]` too). Set it on every entry whose action script you fetched, passed, failed and inconclusive alike; the walkthrough renders it as the row closing the step list.
   - `summaryStep` present → `{ isRecorded: true, headline, status, verdict, blockingIssues, screenshotUrl }`: `headline` is `structuredSummary.summaryHeadline`, else `briefExplanation`; `status` is `structuredSummary.status` (`success` · `bug_detected` · `goal_unachievable`); `verdict` and `blockingIssues` are the text after `Verdict:` and `Blocking Issues:` in `comment`; `screenshotUrl` is `operation.screenshotUrl`. Omit any of the last four the step does not carry.
   - `summaryStep` absent → `{ isRecorded: false }`: the run died before summarizing, and the walkthrough says so on that test.
   - Omit `runSummary` only when no action script exists to read — a run that never started or an unpublished run (below).
6. If the caller hands over a `baselineRunId` for a failed entry — a run of the same test case against the base that failed too — set it on the entry. `build-pr-section` credits it only after checking the run itself: same test case, failed, same runSettings record, and a stack or Studio build that served a base commit, from the PR's fork point through the base tip. A credited failure reads "also fails on base" and stops holding the walkthrough check red; a refused one is named on stderr and stays a plain failure. Pass `--base <branch>` when the PR does not target the remote's default branch.
7. If the caller hands over a `repairHold` for a failed or inconclusive entry — a case its repair loop left unrepaired — set it unchanged: `{ kind, bucket, rootCause, reason, unblockedBy }`, `kind` one of `temporary-blocker`, `owner-decision`, `budget-spent`. The walkthrough lists it under **Not auto-repaired** with why and what unblocks it.

## iOS runs

An iOS run gets the same entry as a web run. Once `muggle-remote-ios-run-publish` returns, its record is the web run's record: read its steps with `muggle-remote-action-script-get` (the returned `actionScriptId`) and build `steps[]`, `runSummary` and `afterScreenshotUrl` exactly as above. A device step's first screen is captured only once it ends, so the first step has no `screenshotUrl`; the walkthrough shows its after alone. Then:

- `viewUrl`: the publish result's `viewUrl`.
- `platform: "ios"` and `target: { artifactDigest, deviceType }` from the run.
- `testCaseId` and `runId`: the test case the run was filed under and the iOS run id.
- `status`: the verdict `passed` is `passed`; `failed` and `goal_unachievable` are `failed`, with `failureStepIndex` at the step where it went wrong and `error` from the run's summary; a machinery status (`infra_error`, `timed_out`, `cancelled`) is `inconclusive` with that status as `reason`.

## Unpublished run

A run whose publish never landed — the studio publish of an older Electron build, a network or auth failure, a failed `muggle-remote-ios-run-publish` — keeps its steps and has no run page, on either platform. Don't drop the run, and never link a generic page in place of its own.

1. `steps[]`: each step's `stepIndex`, `action` and `description` from the run's own record (`muggle-local-run-steps-get` for a local web run, `muggle-remote-ios-run-steps-get` for an iOS run), without screenshots; `[]` when the run recorded none. The walkthrough lists them as text.
2. No `viewUrl`; `runPageUnavailableReason` names why, e.g. `publishing failed: 401 from the upload`.
3. `status: "failed"`, `failureStepIndex: 0`, `error` from run result.
4. `testCaseId` — from execution step selection. `runId` — from `muggle-local-execute-test-generation` (always present even on failure).

On every entry: `description` (test case title/description — drives the collapsible header) and `useCaseName` (parent use case title — when present, the overview groups by use case) are optional but recommended. Prefer values already in context; only call `muggle-remote-test-case-get` / `muggle-remote-use-case-get` if missing.

Set `testCaseShortId` to the test case's `shortId` and `replayShortId` to the run's `shortId` (e.g. `TC-42`, `R-2051`) whenever the record you already fetched carries one; the walkthrough then labels the test `TC-42 · <name>` and leads its run row with `R-2051`. Omit either when absent — entities created before short IDs existed have none.

Set `runSettingsId` to the run result's `cloudRunSettingsId` (`muggle-local-run-result-get` prints it as `**Cloud Run Settings ID:**`) and `resolutionLabel` to that record's window size as `<width>×<height>` (e.g. `390×844`): the `resolutionLabel` the caller carried for the run when it has one, else the `resolutionLabel` `muggle-remote-run-settings-list` returns for that `runSettingsId` (with `runEnvironmentType: "local"`), or the `displayResolution` the run executed at, written the same way (`R_0390x0844` → `390×844`). The walkthrough keeps each record of a test case as its own entry, labelled `<name> (390×844)`, and collapses only reruns of one record to the latest. Omit both when the run result carries no `cloudRunSettingsId`; the entry then collapses with the test case's other runs.

If called from `muggle-do`: `e2e-acceptance.md` already produces this shape, each entry's `runSettingsId` and `resolutionLabel` included — pass it through unchanged. Its scope's `skipped areas` become `skippedAreas`, one `{ area, ring, reason }` per area; the walkthrough lists them under **Areas not tested**, and they never change the verdict. Omit `skippedAreas` when every area ran.

## Shape

```json
{
  "projectId": "<projectId>",
  "tests": [
    {
      "name": "<test case title>",
      "description": "<one-line description (recommended)>",
      "useCaseName": "<parent use case title (recommended)>",
      "testCaseId": "<testCaseId from execution step>",
      "testCaseShortId": "<test case shortId, when it has one>",
      "runSettingsId": "<cloudRunSettingsId from run result, when it has one>",
      "resolutionLabel": "<that record's size, e.g. 390×844>",
      "testScriptId": "<cloudTestScriptId from run result>",
      "runId": "<runId from muggle-local-execute-test-generation>",
      "replayShortId": "<run shortId, when it has one>",
      "viewUrl": "<viewUrl from run result>",
      "status": "passed",
      "steps": [{ "stepIndex": 0, "action": "click", "description": "Click 'Accept all' to dismiss the cookie consent dialog.", "screenshotUrl": "..." }],
      "runSummary": { "isRecorded": true, "headline": "<summaryHeadline>", "status": "success", "verdict": "<Verdict: text>", "blockingIssues": "<Blocking Issues: text>", "screenshotUrl": "<summaryStep.operation.screenshotUrl>" }
    },
    {
      "name": "<failed test case title>",
      "description": "<one-line description (recommended)>",
      "useCaseName": "<parent use case title (recommended)>",
      "testCaseId": "<testCaseId from execution step>",
      "runId": "<runId from muggle-local-execute-test-generation>",
      "viewUrl": "<viewUrl from run result>",
      "status": "failed",
      "steps": [{ "stepIndex": 0, "action": "click", "description": "Click 'Sign in' to open the login form.", "screenshotUrl": "..." }],
      "failureStepIndex": 0,
      "error": "<error message from run result>",
      "runSummary": { "isRecorded": true, "headline": "<summaryHeadline>", "status": "bug_detected", "verdict": "<Verdict: text>", "blockingIssues": "<Blocking Issues: text>", "screenshotUrl": "..." }
    },
    {
      "name": "<inconclusive test case title>",
      "description": "<one-line description (recommended)>",
      "useCaseName": "<parent use case title (recommended)>",
      "testCaseId": "<testCaseId from execution step>",
      "runId": "<runId from execute, or synthesized UUID if no run started>",
      "viewUrl": "<viewUrl from run result, or project-level fallback URL>",
      "status": "inconclusive",
      "steps": [{ "stepIndex": 0, "action": "navigate", "description": "Workflow started at the app's URL.", "screenshotUrl": "..." }],
      "reason": "<one short sentence: why neither pass nor fail applies>",
      "runSummary": { "isRecorded": false }
    }
  ],
  "skippedAreas": [{ "area": "<area>", "ring": "<ring>", "reason": "<open reason>" }]
}
```
