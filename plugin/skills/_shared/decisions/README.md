# Decision Files

**Goal:** Give every skill that makes the same agent decision one rule to link, so the rule is written once.

A decision file holds a choice the agent makes from evidence, not a procedure it executes. Skills link the file and follow it; they never restate it.

Every decision file carries these headings, in this order:

| Heading | Holds |
| :--- | :--- |
| `## Rule` | What is decided, and the unit it is decided for |
| `## Evidence` | What the agent reads to decide, strongest first |
| `## Ask when` | The conditions that turn the decision into a question, and what the question carries |
| `## After an answer` | What the agent records so the next run does not ask again |

Link a decision file with a relative link from the skill: `[`../_shared/decisions/project-resolution.md`](../_shared/decisions/project-resolution.md)` from a skill root, `../../_shared/decisions/...` from `do/`.

## Files

| File | Decision |
| :--- | :--- |
| [`project-resolution.md`](project-resolution.md) | Which Muggle Test project holds the tests for each area a change touches |
| [`owner-requests.md`](owner-requests.md) | Which steps are the owner's, what the agent checks first, and how a request is delivered and resumed |
