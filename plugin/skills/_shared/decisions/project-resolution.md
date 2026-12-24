# Project Resolution

**Goal:** Decide which Muggle Test project holds the tests for each area a change touches.

## Rule

Resolve each area the change touches separately. One change can resolve to several projects.

Before merge, runs execute locally; the ring decides which project holds the tests, not where the run goes. A run drives the area's local address in every ring. A **ring** is a deployment stage of an area, such as `local`, `staging` or `production`.

The ring comes from the agent's environment (`MUGGLE_RING`) or the ticket. Failing both, an area with a single ring uses it, and an area with no ring entries (no routing note, or an area without `rings`) resolves at `local`. Only an area with several rings and none stated is a question, asked as under [Ask when](#ask-when) with each ring's project as a candidate.

## Evidence

Strongest first. Stop at the first source that names exactly one project.

1. **The routing note.** Read `.muggle-ai/routing.json`. Take the areas whose `paths` globs cover a changed file, and in each the entry for the cycle's ring (ring names compare case-insensitively). An unreadable note is reported and treated as absent.
2. **The area's URL in the cycle's ring**, from the note, the dev server or the repo's deploy config, compared by the URL rule below against every project from `muggle-remote-project-list`. Page until `hasMore` is false.
3. **Existing test cases** whose URLs or flows cover the area.

### URL rule

Two URLs match when they differ only in the letter case of scheme or host, an explicit default port (`:443`, `:80`), a trailing slash, or a `#fragment`. A different subdomain, path or query is a different address.

### Routing note

```json
{ "version": 1,
  "areas": [
    { "name": "web", "paths": ["apps/web/**"],
      "rings": { "local": { "url": "http://localhost:3000" },
                 "staging": { "url": "https://staging.example.com", "projectId": "<uuid>" } } } ] }
```

An entry with a `projectId` names the project outright. An entry with only a `url` is matched by the URL rule.

## Ask when

Several projects fit an area, or none does.

- Carry the candidates and a default, by situation:
  - Attended: the top candidate, or with none no project and "create a new project" offered.
  - Unattended, in a muggle-do cycle that owns a PR: the top candidate (or no project) as the decision comment's default; the cycle continues.
  - Unattended, with no PR to carry the question: no default is taken. The run stops with an `Open:` line naming the candidates.
- Continue the independent work; only this area waits on the answer.
- Under `autoSelectProject=ask`, show the picker with the resolved project first.
- Where a default exists (attended, or a muggle-do cycle that owns a PR), ask through the existing question path: a decision comment once a muggle-do cycle owns a PR ([`never-block`](../never-block.md)); otherwise per the [`chatQuestions`](../../muggle-preferences/preference-gates/chatQuestions.md) gate: a chat question under `ask`, the default recorded as `Defaulted:` under `never`.
- Any question this rule asks may offer "create a new project", and offers it when nothing matches, in chat and in a decision comment alike.
- Unattended runs (`MUGGLE_UNATTENDED=1` or `CI` set) never create a project unasked; the owner's own "create a new project" answer may create one in any run. A skill whose project holds only its own task, not tests (`muggle-browser-task`), creates one when none fits, in any run.

## After an answer

Add the answered area and ring to `.muggle-ai/routing.json`. An answered area the note does not name yet (muggle-do's `uncovered`) is written as a named area, named for its files' shared top directory, whose `paths` are its files' directories as `<dir>/**` globs, or the file itself for a file at the repo root. In muggle-do, commit the entry on the change's branch. Elsewhere, show the entry to the owner as a proposal and write nothing.
