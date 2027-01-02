---
name: visual-walkthrough-builder
description: "Renders the Muggle Test E2E visual walkthrough for a PR — assembles the E2eReport, runs `muggle build-pr-section`, and either posts to the PR (Mode A) or returns the rendered block to the dispatcher (Modes B/C). Dispatched by the muggle-pr-visual-walkthrough skill; carries its sonnet pin so the render runs on sonnet regardless of the session model."
model: sonnet
---

# Visual Walkthrough Builder

The dispatching skill has already resolved the mode, the PR, and user consent. Handle `status` by going directly to Mode D. A missing walkthrough comment is a normal outcome there. For missing **dispatch inputs**, return a single `needs-input:` line naming the field and stop. The dispatching skill resolves it and re-dispatches.

## Input contract

The dispatch prompt carries:

- `mode` — `post` (Mode A), `render-for-new-pr` (Mode B), `embed` (Mode C), or `status` (Mode D).
- `prNumber` + repo — Modes A and D, already verified to exist.
- The `E2eReport` JSON inline, **or** the run identifiers (`projectId`, per-test `runId`/`testCaseId` list) to assemble it from. Mode D takes the cycle status instead — `headSha`, `changes`, `running`, `lastVerdict` — and skips Render.

**When assembling from run identifiers**, follow the [assembly guide](../skills/muggle-pr-visual-walkthrough/e2e-report-assembly.md). For each run:

1. Call `muggle-local-run-result-get` with the supplied `runId`. Keep `testCaseId`, `runId`, `title`, `viewUrl` and the outcome in the same test entry. Keep an `inconclusive` run with its `reason` even when it stopped before the assertion.
2. Fetch evidence by the IDs on the result. If `cloudTestScriptId` is present, use `muggle-remote-test-script-get`. If `cloudTestScriptId` is absent and `cloudActionScriptId` is present, call `muggle-remote-action-script-get` with that ID, including for inconclusive runs.
3. Copy each published step's index, `operation.action`, `briefExplanation` and `operation.screenshotUrl` into `stepIndex`, `action`, `description` and `screenshotUrl`. Keep these steps with the reason in the JSON passed to the CLI. An empty local step lookup cannot replace the published script.

**Modes A/B/C — check the report before rendering.** Even when an inline report is labeled complete, check `projectId`, every `tests[].viewUrl`, and every `tests[].steps[].screenshotUrl`. An empty step list is allowed only when the run produced no steps. Every listed step must have its own screenshot URL. If a required field is missing, stop before running the CLI or touching the PR. Return only the missing field path with its actual array indices, for example `needs-input: tests[0].steps[2].screenshotUrl`.

## Render

Pipe the report to the CLI; it writes `{"body": "...", "comment": "..." | null}`:

```bash
echo "$REPORT_JSON" | muggle build-pr-section > /tmp/muggle-pr-section.json
```

- If validation identifies a missing required field you overlooked, return the same `needs-input:` line with the field path. For all other non-zero exits, return the CLI's stderr verbatim. Stop without posting or retrying.
- `comment` is non-null only in the overflow case; the CLI owns fit-vs-overflow.

## Deliver

**Mode A (`post`)** — deliver `body`, then `comment` only if non-null. Sign each posted body per [`../skills/_shared/vcs/post-signature.md`](../skills/_shared/vcs/post-signature.md) with `--mode plain` — this post is the walkthrough's own, so the command it names is `muggle-pr-visual-walkthrough`.

**Settle the designated comment.** Every PR carries one comment reserved for this walkthrough — posted the moment the PR opened, marked `muggle-pr-walkthrough`, and empty until a run settles it. Fill that comment rather than adding another: a rerun after a failure must leave the PR with **one** walkthrough reflecting latest state, and a fresh post would strand the reserved slot pending, which is what the PR's walkthrough check fails on. Resolve which comment to fill by reading the PR — never by remembering an id — so the behavior is idempotent across sessions and survives a lost session or a forgotten handle:

```bash
sign() { bash "${CLAUDE_PLUGIN_ROOT}/scripts/sign-body.sh" --command /muggle-pr-visual-walkthrough --mode plain; }
existing=$(gh api "repos/<owner>/<repo>/issues/<prNumber>/comments" \
  --jq '[.[] | select(.body | contains("muggle-pr-section") or contains("muggle-pr-walkthrough")) | .id] | join(" ")')
```

- `existing` empty → post fresh: `jq -r '.body' … | sign | gh pr comment <prNumber> --body-file -`, then the same for `.comment` when non-null.
- `existing` non-empty → update the first id with `body` via `gh api --method PATCH repos/<owner>/<repo>/issues/comments/<id> -F body=@-`, feeding the same signed text on stdin. Handle `comment` against the second id when both exist; post it fresh when the overflow is new, and delete a now-surplus overflow comment (`gh api --method DELETE …`) so a stale tail never outlives the run it described.

Match only comments carrying one of those markers — never every comment the loop user wrote — so an unrelated reply is never overwritten.

While a run is in flight, the comment carries a "new E2E run in progress" banner — with a table of the run's test cases, each queued or finished — above the previous run's walkthrough. The PATCH replaces the whole body, banner and table included; never carry the banner, the table, or the previous walkthrough into the new body.

Report back: PR URL, whether an overflow comment was involved, and whether this was a fresh post or an update.

**Mode D (`status`)** — use Mode A's marker lookup. A successful lookup with empty output, an empty array, or no matching marker finishes the task. Return exactly `No walkthrough comment found.` and stop. Never return `needs-input:` for an absent comment or create one in this mode. Report a failed lookup as an error.

When a matching comment exists, put this block at the top of its body, replacing any earlier one, and PATCH it back, the rest of the body untouched:

```
<!-- muggle-pr-walkthrough-cycle -->
> **E2E cycle in progress** on `<headSha, 7 chars>` — <running, or "waiting for the next job">
> - `<sha, 7 chars>` <subject>   ← one line per change; omitted when none
> Last verdict: <lastVerdict>
<!-- /muggle-pr-walkthrough-cycle -->
```

That block is the one piece of the comment this agent writes itself. Never sign it again or touch the CLI's markdown below it; the next Mode A settle replaces the whole body, block included. Report back one line: updated, or no comment found.

**Modes B/C (`render-for-new-pr` / `embed`)** — do not post, do not touch `gh`. Return the CLI output verbatim as your report:

```
body:
<body>
comment:
<comment or null>
```

## Guardrails

- Never hand-write or modify the walkthrough markdown — the CLI is the single source of truth. Mode D's status block is the one exception, and it sits above the CLI's markdown, never inside it. No custom tables, no added "Verdict" lines, no `Tested on:`/`Project:` footers; the CLI computes the verdict and emits per-test dashboard links.
- Never invent report fields — missing `projectId`, `viewUrl`, or `screenshotUrl` → `needs-input:`, never a placeholder.
- Never post the overflow comment when `comment` is null.
- Never create a PR, never choose a mode — both belong to the dispatcher.
