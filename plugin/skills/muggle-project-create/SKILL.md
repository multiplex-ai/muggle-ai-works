---
name: muggle-project-create
model: sonnet
description: "Set up a Muggle project for a site: create or reuse it, scan the site for user flows, approve the core ones. Use on \"set up muggle for my site\"."
---

# Muggle Project Create

> Telemetry first step: see [`../_shared/telemetry-emit.md`](../_shared/telemetry-emit.md). Use `skillName: "muggle-project-create"`.

> Tool and command names here are host-neutral: [`../_shared/host-tool-equivalents.md`](../_shared/host-tool-equivalents.md) maps each to Claude Code, Codex and any other host.

One request ends with a project for the site's address, its user flows found, the core ones approved, tests being written for them, and this repo pointed at the project. Every step is safe to rerun: a second run finds the same project and scan and continues from where the first stopped.

## Questions

`chatQuestions` in the session's preferences line decides whether this skill may ask anything.

- `never` — ask nothing. Take each step's default and record it as one line, `Defaulted: <question> → <choice> (<reason>)`.
- `ask` or unset — ask only the questions below, with their text verbatim. Every other value comes from its default.

## Steps

### 1. Sign in

Call `muggle-remote-auth-status`. Signed out or expired → run the `muggle-login` skill, then continue.

### 2. Address

The address is the one the user gave. Without one, use the deployed or preview address the repo declares (`homepage` in `package.json`, the README, a deploy config). With none found: under `ask`, ask `Which address should the new Muggle project test?`; under `never`, stop and report `Open: the site's address`.

An address whose host is `localhost`, `127.0.0.1` or `0.0.0.0` is **local-only**. It gets a project but no scan: the scan runs in the cloud and cannot reach the user's machine.

### 3. Existing project

Find the existing project for the address with the rule in [`../_shared/decisions/project-resolution.md`](../_shared/decisions/project-resolution.md). This skill uses it only to find a project; when none matches, step 5 creates one.

A match is **reused**: never create a second project for an address. Skip to step 6.

### 4. Owner

Call `muggle-remote-organization-list`. The project is personal unless the user named an organization. When the user belongs to one or more organizations and did not name one: under `ask`, ask `Who should own the new project for <address>?` with `Personal` and one option per organization; under `never`, personal.

### 5. Create

Call `muggle-remote-project-create` with:
- `projectName` — the site's name from the user or the repo, else the address's host.
- `description` — `E2E acceptance tests for <host>`.
- `url` — the address.
- `organizationId` — only when step 4 picked an organization.

A conflict reading `Project [<name>] already exists for <url>` means the lookup missed the user's project: reuse the listed project named `<name>`.

### 6. Scan

Skip this step for a local-only address, and say why: the cloud scan cannot reach the user's machine; testing one flow locally (`mtestlocal`) works there.

For a reused project, call `muggle-remote-use-case-list`. A project that already has use cases is **not rescanned**: report how many it holds and skip to step 9.

Then:

1. Call `muggle-remote-workflow-list-website-scan-runtimes` for the project. A runtime still `PENDING`, `QUEUED` or `RUNNING` is **followed**, never restarted: go to item 3 with its id.
2. Say `Scanning the site and writing tests for the flows it finds uses your tokens.`, then call `muggle-remote-workflow-start-website-scan` with the project id, the address, and `description` `Find the user flows worth testing on <host>`. A refusal for an empty wallet stops here: keep the project, and raise the `wallet` request per [owner requests](../_shared/decisions/owner-requests.md).
3. Call `muggle-remote-workflow-get-website-scan-latest-run` with `workflowRuntimeId` set to the id of the existing or newly started runtime about every 30 seconds until its status is `COMPLETED`, `FAILED` or `CANCELLED`. Report progress every few calls. The scan stops on its own within 20 minutes; past that, report that it is still running and that rerunning this skill picks it up.
4. `FAILED` with `scanOutcome: "blocked"` — the site refused the scan (a bot wall, a login in front of every page). Approve nothing. Report the reason, that the site's login can be added on the project page, and that rerunning this skill after that scans again. `FAILED` otherwise, or `CANCELLED` — report the status and its reason, approve nothing.

Only a `COMPLETED` scan can proceed to steps 7 and 8. For a blocked, failed or cancelled scan, skip directly to step 9 even when `chatQuestions=never`.

### 7. Pick the core flows

Call `muggle-remote-use-case-discovery-memory-get`. The scan's flows are its `useCaseCandidates` whose `status` is `candidate`; each one's title and priority are on its `useCase`.

The **core flows** are those whose `useCase.priority` is `CRITICAL` or `HIGH`. With none, the three highest-priority candidates.

- `never` — approve the core flows.
- `ask` — ask `Which of these flows should I approve? Approving a flow starts writing its tests, which uses your tokens.` as a multi-select of every candidate by its title, the core flows pre-selected.

Flows left unapproved stay on the dashboard as candidates.

### 8. Approve

Call `muggle-remote-use-case-candidates-approve` **once**, with every chosen candidate id in `approvedCandidateIds`.

Approving a flow starts writing its tests on its own: the backend runs one test case detection batch for every approved flow, then script generation for each test case it finds. **Never** call `muggle-remote-workflow-start-test-case-detection` for them — a second start doubles the work and the tokens.

### 9. Point the repo at the project

For both new and reused projects, call `muggle-local-last-project-set` before reporting. If you approved flows, wait for the approval call to return, then save the project even if it was already selected. Pass the working directory, project id, URL and name so `mtest`, `mtestlocal` and `mdo` use the project without asking.

### 10. Report

- The project — name, address, and whether it was created or reused — with its dashboard link.
- What the scan found, the flows approved, and that their tests are being written; or why nothing was scanned or approved.
- For an app behind a sign-in: add its login on the project page, so the tests can get past it.
- Next: `mtest` to test changes against the project once its tests are written, or `mregen` to generate any scripts still missing.
- Every `Defaulted:` line this run took.
