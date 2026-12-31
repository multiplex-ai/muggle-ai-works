# `autoBuildAfterDesign`

Whether a merged PR that carries a design spec starts its build. Fires in `muggle-do`'s post-merge cleanup, once per merged PR. Default `always`: the merge is the approval, so the build starts with no question.

**Picker 1** — header `Build after design?`, question `"When a design spec merges, start its build?"`
- `Start the build (Recommended)` — `The merge approves the design; build it right away.` → `always`
- `Ask me on the PR` — `Post a decision on the merged PR and watch it until you answer.` → `ask`
- `Never` — `Only suggest the build as a next step.` → `never`

## Design spec

A merged PR carries a design spec when either holds:

1. **Title.** The PR title starts with `[DESIGN]` (the title `muggle-do` gives a design PR). Its specs are the Markdown files it adds or changes.
2. **Status line.** It adds or changes a Markdown file (`*.md`) whose status line — the first line that, after any leading `>`, `-` or `*`, starts with `Status:` or `**Status:**`, case-insensitive — contains the word `Designed` and none of `Implemented`, `Built` or `Shipped`, **and** that has a build list: an unchecked checklist item (`- [ ]`) in the file itself, or in a tracker file under a `pending/` directory that the file links to or that the same PR changes.

Each spec is one build. Its **build list** is its unchecked checklist items (the doc's own, else its `pending/` tracker's), and they are the build's requirements scope. Its **build slug** is the `Design PR for:` slug of a design slot, else the spec file's stem (`docs/designs/local-mode-charging.md` → `local-mode-charging`). Nothing else counts — a doc whose status reads `Implemented`, or a design doc with no build list, starts nothing.

## Under `ask`

The pickers never run at the hand-off: a cleanup never asks in the session ([`../../_shared/never-block.md`](../../_shared/never-block.md)). It posts the choice on the merged PR instead:

```bash
muggle decision post --slot <abs slot> --repo <owner/repo> --pr <n> --channel pr --id build-after-design      --question "Start the build of <spec path>?" --option "Start the build" --option "Do not build" --default 1 --blocks build-after-design
```

The merged PR's watch keeps polling, for that decision's answer alone, until it is answered or the [`watcherLifetime`](watcherLifetime.md) runs out, and `muggle-do`'s post-merge teardown waits for it. `Start the build` starts it exactly as `always` does, then teardown finishes. `Do not build`, any other answer, or the watch expiring records the build not started and finishes teardown. The decision carries no automatic default, so an expired watch never starts a build. The build command `muggle-do`'s closing comment lists still starts one by hand: `muggle-do resume slug=<build slug>` for a design slot, else `muggle-do build design <PR url> spec=<spec path> slug=<build slug>`.

**Silent action**
- `always` → `Starting the build of {spec} from merged PR {pr}`
- `ask` → `Posted the build decision on {pr}`
- `never` → `Not building {spec} — the next steps name the command`

## Enforcement

A Stop gate holds the turn end when the session finished a merged design-spec PR under `always` and started no build for one of its specs ([`../../../hooks/README.md`](../../../hooks/README.md)). Only the user's own `HOLD BUILD #<pr-number>`, or this preference set to `ask` or `never`, releases it.
