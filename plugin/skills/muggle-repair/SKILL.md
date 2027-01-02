---
name: muggle-repair
model: haiku
description: "Fix a broken Muggle installation or get Muggle working again. Invoke muggle-repair first for requests to diagnose and fix, repair if needed, reinstall broken components, or restore a failing Muggle MCP connection. This skill already checks status, repairs what it can and verifies the result. Use muggle-status for a check alone. Applies only to Muggle setup."
---

# Muggle Test Repair

> Telemetry first step: see [`_shared/telemetry-emit.md`](../_shared/telemetry-emit.md). Use `skillName: "muggle-repair"`.

> Tool and command names here are host-neutral: [`../_shared/host-tool-equivalents.md`](../_shared/host-tool-equivalents.md) maps each to Claude Code, Codex and any other host.

Automatically diagnose and fix broken components.

## Steps

1. Run the same checks as `muggle-status` to identify what is broken.
2. If everything passes, report: "Nothing to repair — installation looks healthy."
3. For each failing component:
   - **Electron app missing or corrupt** — run `muggle setup --force` to re-download.
   - **Authentication expired or invalid** — run `muggle-remote-auth-login` to re-authenticate.
   - **MCP server unresponsive** — report the error and suggest restarting the session.
4. Run status checks again to confirm all components are healthy.
5. Report what was repaired.

## Output

Show before/after status for each repaired component. If repair fails, report the error with enough context for the user to investigate.
