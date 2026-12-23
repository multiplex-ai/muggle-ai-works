---
name: muggle-prd-import
model: sonnet
description: "Import a PRD or requirements doc into Muggle: it proposes use cases, adds the ones the user picks and writes their test cases, reported with links. Use on \"import my PRD\", \"upload this spec\", \"turn this PRD into tests\". Not for Playwright, Cypress or Gherkin tests."
---

# Muggle PRD Import

> Telemetry first step: see [`../_shared/telemetry-emit.md`](../_shared/telemetry-emit.md). Use `skillName: "muggle-prd-import"`.

> Tool and command names here are host-neutral: [`../_shared/host-tool-equivalents.md`](../_shared/host-tool-equivalents.md) maps each to Claude Code, Codex and any other host.

One request imports one or more PRD files into a project. Muggle reads each file and proposes a use case per feature it describes; the import adds nothing to the project and writes no test case. The user picks which proposals to add, and adding them writes their test cases as one batch. Rerunning is safe: a file already imported into the project is never imported twice, and its proposals still waiting are offered again.

## Questions

`chatQuestions` in the session's preferences line decides whether this skill may ask anything.

- `never` — ask nothing. Take each step's default and record it as one line, `Defaulted: <question> → <choice> (<reason>)`.
- `ask` or unset — ask only the questions below, with their text verbatim. The file and project questions are asked together before the first upload; the use case question once every file's import has ended; the graph run question when step 6 meets it. Every other value comes from its default.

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
- `never` or `ask` → resolve the project with the rule in [`../_shared/decisions/project-resolution.md`](../_shared/decisions/project-resolution.md), taking as the area's address the one the user gave, else the one the repo declares (`homepage` in `package.json`, the README, a deploy config), else the one the PRD names.
  - An unattended run with no PR to carry the question, and several candidates or none, stops with `Open: a Muggle project for the PRD at <url> — candidates <name (id)>, …` (no candidates after the dash when none fit). Inside a muggle-do cycle that owns a PR, the rule's default applies.
  - Under `never` with one project → use it.
  - Under `ask` → ask `Which Muggle project should the PRD go into?` with the resolved project first, the other candidates (name and address) and `Create a new project`.
  - Attended, under `never` with no match → create one with `muggle-remote-project-create`: `projectName` the product's name from the PRD, else the address's host; `description` `E2E acceptance tests for <host>, seeded from <file names>`; `url` the address. A conflict reading `Project [<name>] already exists for <url>` means the lookup missed it: use the listed project named `<name>`. No address anywhere → stop and report `Open: the site's address`.

A project picked or created here (not one from the cache) is saved with `muggle-local-last-project-set` (working directory, id, URL, name), so later skills use it without asking.

Call `muggle-remote-project-get` for the project's `url`; every PRD run takes it.

### 4. Import each file

One file at a time, in the order given; the next starts only after the previous one's run ends. Each file ends with the PRD file id whose proposals step 5 offers. For each file:

1. **Upload** — `muggle-remote-prd-file-upload` with `projectId` and `filePath` (absolute); add `fileName` only for a converted file. It returns `prdFilePath`, `contentChecksum` (the file's SHA-256) and `fileSize`.
2. **Start** — `muggle-remote-workflow-start-prd-file-process` with `projectId`, `name` `Import <file name>`, `description` `Extract use cases from <file name>`, `prdFilePath`, `originalFileName` (the uploaded name), `url` (the project's), `contentChecksum` and `fileSize`.
3. **Read the start's answer.**
   - A `workflowRuntime` and a `prdFile`, with no `workflowAlreadyActive` → this file's run started; follow `workflowRuntime.id`. Its PRD file id is `prdFile.id`.
   - `This file has already been uploaded to this project as "<name>"` → the project holds a file with the same checksum. Call `muggle-remote-prd-file-list-by-project` and take the entry with that `contentChecksum`; its `id` is the PRD file id:
     - `lastWorkflowRunStatus` `PENDING` or `RUNNING` → an import of it is under way; follow its `workflowRuntimeId`.
     - `useCaseCount` above 0, or `lastWorkflowRunStatus` `COMPLETED` → **Already imported**; import nothing. Step 5 offers its proposals still waiting.
     - Otherwise its earlier import proposed nothing. Remove that entry with `muggle-remote-prd-file-delete` (it holds no use cases) and redo items 1–3 once.
   - `workflowAlreadyActive: true` with a `workflowRuntime.taskDef.prdFileId` other than `prdFile.id` → Muggle registered this file but reran the project's earlier import (`workflowRuntime.taskDef.originalFileName`) instead of processing it. Report this file **Not processed** with that reason, follow the rerun to its end, and offer its proposals under the earlier file's name (PRD file id `workflowRuntime.taskDef.prdFileId`). Do not retry it: a retry meets the duplicate check above.
   - A refusal for an empty wallet or plan stops the whole import: name the top-up (`muggle-remote-wallet-topup`, or the wallet on the dashboard).
   - Any other error → this file **Failed** with the error; go on to the next file.
4. **Follow the run** — `muggle-remote-wf-get-prd-process-latest-run` with the runtime id about every 15 seconds until `status` is `COMPLETED`, `FAILED` or `CANCELLED`, reporting progress every few calls. Past 15 minutes, report it still running and that rerunning this skill picks it up.
   - `COMPLETED` → `result` reads `[<N>] use cases proposed, [<M>] skipped`.
   - `FAILED` → its `error`. `No valid use case in the PRD's proposals (<M> skipped)` means every feature Muggle proposed lacked a field a use case needs — a title, a description, a user story, or a requirement paired with its acceptance criteria — and was dropped. Prose PRDs can land here. Tell the user the layout that imports: one section per feature listing `title`, `userStory`, `description`, `category`, and `useCaseBreakdown` items that each pair a `requirement` with its `acceptanceCriteria`; a file rewritten that way has a new checksum, so rerunning imports it.

### 5. Choose the use cases

Call `muggle-remote-use-case-discovery-memory-get` once. The proposals are the memory's `useCaseCandidates` whose `status` is `candidate` and whose `useCase.sourceMetadata.prdFileId` is one of step 4's PRD file ids; each one's title and description are on its `useCase`. None → report that the import proposed nothing to add and skip to step 7.

Show every proposal as one numbered list, numbered across files and grouped under each file's name: `<n>. <useCase.title> — <useCase.description, one line>`.

- The user already asked for every use case (`import all of it`, `add everything`) → all of them, no question.
- `ask` → ask `Which of these use cases should I add to the project? Adding them writes their test cases, which uses your tokens.` with the options `All <count>` and `None for now`; the user can also answer with the numbers they want.
- `never` → all of them: `Defaulted: Which use cases to add → all <count> (the import proposes every one selected)`.

None chosen → add nothing, and skip to step 7. Proposals not chosen stay in the project's candidate list on the dashboard, and rerunning this skill offers them again.

### 6. Add them and write their test cases

1. **Approve** — call `muggle-remote-use-case-candidates-approve` **once**, with every chosen candidate's `id` in `approvedCandidateIds`. Its `approved` lists the new use cases; `testCaseDetectionBatchWorkflowRuntimeId` is the one batch that writes test cases for all of them. A refusal for an empty wallet stops here: name the top-up (`muggle-remote-wallet-topup`, or the wallet on the dashboard). **Never** call `muggle-remote-workflow-start-test-case-detection` for them — a second start doubles the work and the tokens.
2. **Follow the batch** — `muggle-remote-wf-get-tc-detect-batch-latest-run` with that runtime id about every 15 seconds until `status` is `COMPLETED`, `FAILED` or `CANCELLED`, reporting progress every few calls. Its `result` is the batch's outcome: the use cases whose test cases failed, and, when the project's test state graph agent is off, that the new test cases are not connected to the graph and how to connect them. Report that line as it reads. The agent is turned on with `muggle-remote-test-chaining-settings-update` (`isStateGraphAgentEnabled: true`) or the project's settings on the dashboard. Never turn it on unasked. Past 15 minutes, report the test cases as still being written, followed on the dashboard.
3. **Start a graph run** — only after the user had the agent turned on in this run. The catalog the settings update returns carries `hasStateGraph`; `false` means the project has no graph yet, and the agent builds one only when a run starts.
   - `ask` → ask `This project has no test state graph yet. Should I start a run to build it? The run places every test case on the project's states and uses your tokens.` with `Start a run` and `Not now`. `Start a run` → `muggle-remote-test-state-graph-run-start` with the project id; report its `workflowRuntimeId`.
   - `never` → start nothing: `Open: start a test state graph run (muggle-remote-test-state-graph-run-start, or Start agent run on the dashboard)`.
   - Never start a run unasked: it spends from the wallet.
4. **Use cases and test cases** — each approved use case has `title` and `shortId`. Call `muggle-remote-test-case-list-by-use-case` per use case for each test case's `title` and `shortId`. `muggle-remote-use-case-list` (pageSize 1) returns `dashboardUrl`, the project's test cases page.

Links come from the `dashboardUrl` the tools return, already resolved against the dashboard of the lane the server runs on; never write a dashboard host yourself.

### 7. Report

- The project — name and address — with its dashboard link, and whether it was cached, matched or created.
- Per file: **Imported**, **Already imported**, **Not processed**, **Failed** or **Skipped**, with the reason for every outcome but Imported, and how many use cases it proposed and skipped.
- The use cases added, each as `<shortId> <title>`, and under it each test case as `<shortId> <title>`, with the project's test cases link; the proposals left in the candidate list.
- The batch's `result` line as it reads, including the not-connected line when present, and the graph run started or offered.
- Next: `mregen` to generate the scripts the new test cases still lack, or `mtest` to test changes against them.
- Every `Defaulted:` and `Open:` line this run took.
