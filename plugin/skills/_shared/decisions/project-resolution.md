# Project Resolution

**Goal:** Decide which Muggle Test project holds the tests for each area a change touches.

## Rule

Resolve each area the change touches separately. One change can resolve to several projects.

Before merge, runs execute locally; the ring decides which project holds the tests. A **ring** is a deployment stage of an area, such as `local`, `staging` or `production`.

The ring comes from the agent's environment (`MUGGLE_RING`) or the ticket. An area with a single ring uses it.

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
- When nothing matches in an attended run, creating a new project stays an option the owner can pick.
- Unattended runs (`MUGGLE_UNATTENDED=1` or `CI` set) never create a project.

## After an answer

Add the answered area and ring to `.muggle-ai/routing.json`. In muggle-do, commit the entry on the change's branch. Elsewhere, show the entry to the owner as a proposal and write nothing.
