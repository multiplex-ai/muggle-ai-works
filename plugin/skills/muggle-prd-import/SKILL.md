---
name: muggle-prd-import
model: sonnet
description: "Import a PRD or requirements doc into Muggle: it extracts use cases and test cases, reported with links. Use on \"import my PRD\", \"upload this spec\", \"turn this PRD into tests\". Not for Playwright, Cypress or Gherkin tests."
---

# Muggle PRD Import

> Telemetry first step: see [`../_shared/telemetry-emit.md`](../_shared/telemetry-emit.md). Use `skillName: "muggle-prd-import"`.

> Running outside Claude Code (in Codex, for one)? Read [`../_shared/host-tool-equivalents.md`](../_shared/host-tool-equivalents.md) first — it maps the tools and paths this skill names to your host's.

One request imports one or more PRD files into a project. Muggle reads each file, creates a use case per feature it describes, then writes test cases for each use case on its own. Rerunning is safe: a file already imported into the project is reported, never imported twice.

## Questions

`chatQuestions` in the session's preferences line decides whether this skill may ask anything.

- `never` — ask nothing. Take each step's default and record it as one line, `Defaulted: <question> → <choice> (<reason>)`.
- `ask` or unset — ask only the questions below, with their text verbatim, together before the first upload. Every other value comes from its default.

## Preferences

| Preference | Step | Decision it gates |
| :--------- | :--- | :---------------- |
| `autoLogin` | 1 | Reuse saved credentials when auth is required |
| `autoSelectProject` | 3 | Reuse the last-used project for this repo |

## Steps

### 1. Sign in

Call `muggle-remote-auth-status`. Signed out or expired → run the `muggle-login` skill, then continue.

### 2. Files

The files are the paths the user gave: files, globs, or a directory (its document files). With none given, look for requirement documents in the repo (names containing `prd`, `spec` or `requirements`). Found some: under `ask`, ask `Which of these documents should I import into Muggle?` as a multi-select; under `never`, stop and report `Open: which PRD file to import` with the candidates — an import spends tokens, so it is never a guess. Found none: report `Open: the PRD file to import`.

Each file is uploaded by its absolute path; **never** read a file to upload it or base64-encode it yourself. By extension:

- **Text** — `.md`, `.markdown`, `.mdx`, `.txt`, `.text`, `.rst`, `.adoc`, `.asciidoc`, `.html`, `.htm`: uploaded as it is.
- **PDF, Word or another document format** — Muggle reads PRDs as text, so convert first. Read the file with the host's file reader and write its text, verbatim and in order (headings as Markdown headings, no summarizing), to `<original name>.md` in a scratch directory outside the repo. Upload that file under the name `<original name>.md`. A file the host cannot read is skipped: `convert it to Markdown or plain text and rerun`.

### 3. Project

A project the user named — by name, id or address — is used, found with `muggle-remote-project-list`. Otherwise gate `autoSelectProject` (per `preference-gates/README.md`):

- `always` → `muggle-local-last-project-get` with the working directory. A cached project is used; say `Using saved project <name>`. No cache → as `never`.
- `never` or `ask` → call `muggle-remote-project-list` (every page) and match the site address — the one the user gave, else the one the repo declares (`homepage` in `package.json`, the README, a deploy config), else the one the PRD names. Two addresses match when they differ only in letter case of scheme or host, a default port, a trailing slash or a `#fragment`.
  - One match → use it.
  - Under `ask` with no single match → ask `Which Muggle project should the PRD go into?` with the projects (name and address) and `Create a new project`.
  - Under `never` with no match → create one: `muggle-remote-project-create` with `projectName` the product's name from the PRD, else the address's host; `description` `E2E acceptance tests for <host>, seeded from <file names>`; `url` the address. A conflict reading `Project [<name>] already exists for <url>` means the lookup missed it: use the listed project named `<name>`. No address anywhere → stop and report `Open: the site's address`.

A project picked or created here (not one from the cache) is saved with `muggle-local-last-project-set` (working directory, id, URL, name), so later skills use it without asking.

Call `muggle-remote-project-get` for the project's `url`; every PRD run takes it.

### 4. Import each file

One file at a time, in the order given; the next starts only after the previous one's run ends. For each file:

1. **Upload** — `muggle-remote-prd-file-upload` with `projectId` and `filePath` (absolute); add `fileName` only for a converted file. It returns `prdFilePath`, `contentChecksum` (the file's SHA-256) and `fileSize`.
2. **Start** — `muggle-remote-workflow-start-prd-file-process` with `projectId`, `name` `Import <file name>`, `description` `Extract use cases from <file name>`, `prdFilePath`, `originalFileName` (the uploaded name), `url` (the project's), `contentChecksum` and `fileSize`.
3. **Read the start's answer.**
   - A `workflowRuntime` and a `prdFile`, with no `workflowAlreadyActive` → this file's run started; follow `workflowRuntime.id`.
   - `This file has already been uploaded to this project as "<name>"` → the project holds a file with the same checksum. Call `muggle-remote-prd-file-list-by-project` and take the entry with that `contentChecksum`:
     - `lastWorkflowRunStatus` `PENDING` or `RUNNING` → an import of it is under way; follow its `workflowRuntimeId`.
     - `useCaseCount` above 0, or `lastWorkflowRunStatus` `COMPLETED` → **Already imported**. Report its `useCaseCount` and `testCaseCount`; create nothing.
     - Otherwise its earlier import created nothing. Remove that entry with `muggle-remote-prd-file-delete` (it holds no use cases) and redo items 1–3 once.
   - `workflowAlreadyActive: true` with a `workflowRuntime.taskDef.prdFileId` other than `prdFile.id` → Muggle registered this file but reran the project's earlier import (`workflowRuntime.taskDef.originalFileName`) instead of processing it. Report this file **Not processed** with that reason, follow the rerun to its end, and report what it created under the earlier file's name. Do not retry it: a retry meets the duplicate check above.
   - A refusal for an empty wallet or plan stops the whole import: name the top-up (`muggle-remote-wallet-topup`, or the wallet on the dashboard).
   - Any other error → this file **Failed** with the error; go on to the next file.
4. **Follow the run** — `muggle-remote-wf-get-prd-process-latest-run` with the runtime id about every 15 seconds until `status` is `COMPLETED`, `FAILED` or `CANCELLED`, reporting progress every few calls. Past 15 minutes, report it still running and that rerunning this skill picks it up.
   - `COMPLETED` → `result` reads `[<N>] use cases created, [<M>] skipped`.
   - `FAILED` → its `error`. `No valid use case in the PRD's proposals (<M> skipped)` means every feature Muggle proposed lacked a field a use case needs — a title, a description, a user story, or a requirement paired with its acceptance criteria — and was dropped. Prose PRDs can land here. Tell the user the layout that imports: one section per feature listing `title`, `userStory`, `description`, `category`, and `useCaseBreakdown` items that each pair a `requirement` with its `acceptanceCriteria`; a file rewritten that way has a new checksum, so rerunning imports it.

### 5. Use cases and test cases

1. **Use cases** — `muggle-remote-use-case-list` (pageSize 100, newest first, every page) and keep those whose `sourceMetadata.prdFileId` is the file's `prdFile.id`. Each has `title` and `shortId`; the list's `dashboardUrl` is the project's test cases page, where they show.
2. **Test cases** — Muggle writes them per use case after the import, in a test case detection run of its own. Call `muggle-remote-wf-list-tc-detect-runtimes` for the project and keep the runtimes of the new use cases; follow each with `muggle-remote-wf-get-tc-detect-latest-run` every 15 seconds until it ends, up to 10 minutes in all. Its `detectionOutcome` counts the test cases created, held for input (`needsInputCount`) and skipped, with each skipped proposal's reason in `skippedProposals`. Then `muggle-remote-test-case-list-by-use-case` per use case for each test case's `title` and `shortId`. A new use case with no detection runtime was skipped by Muggle because it targets a platform the project does not test; say so. A detection still running at the limit → report the use case's test cases as still being written.
3. **Test state graph** — `muggle-remote-test-chaining-catalog-get`. `isStateGraphAgentEnabled` `true` → the test state graph agent places the new test cases on the project's states: it ran for a test case that carries `chainingDecidedBy` and a `prerequisiteStateId`, and is still queued for one that does not. Absent or `false` → it did not run; it is turned on with `muggle-remote-test-chaining-settings-update` (`isStateGraphAgentEnabled: true`) or the project's settings on the dashboard. Never turn it on unasked.

Links come from the `dashboardUrl` the tools return, already resolved against the dashboard of the lane the server runs on; never write a dashboard host yourself.

### 6. Report

- The project — name and address — with its dashboard link, and whether it was cached, matched or created.
- Per file: **Imported**, **Already imported**, **Not processed**, **Failed** or **Skipped**, with the reason for every outcome but Imported.
- Per imported file: each use case as `<shortId> <title>`, and under it each test case as `<shortId> <title>`, with the project's test cases link; then the use case proposals and test case proposals Muggle skipped or held for input, and why.
- Whether the test state graph ran, and how to turn it on when it did not.
- Next: `/mregen` to generate the scripts the new test cases still lack, or `/mtest` to test changes against them.
- Every `Defaulted:` and `Open:` line this run took.
