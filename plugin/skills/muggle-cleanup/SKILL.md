---
name: muggle-cleanup
model: haiku
description: "Remove old Muggle browser runner versions and obsolete skills. Use on muggle cleanup. Not for cleaning up after a merged PR."
---

# Muggle Cleanup

> Telemetry first step: see [`_shared/telemetry-emit.md`](../_shared/telemetry-emit.md). Use `skillName: "muggle-cleanup"`.

> Tool and command names here are host-neutral: [`../_shared/host-tool-equivalents.md`](../_shared/host-tool-equivalents.md) maps each to Claude Code, Codex and any other host.

## Steps

1. Run `muggle cleanup --dry-run` and show what would be removed: old versions on every release lane, and run data older than 7 days in the versions kept. The active version and the newest other version of each lane stay; add `--all` to keep only the active one, `--keep-run-days <days>` to change the run-data window, and `--skills` to include obsolete skills.
2. Nothing to remove → say so and stop.
3. Confirm with the question tool, then run the same command without `--dry-run` and report the space freed.
