---
name: muggle-gmail-connect
model: haiku
description: "Connect, list, or disconnect a Gmail inbox for a Muggle Test project's local Studio readEmail runs, using your own Google OAuth client. Use on `muggle gmail connect`."
---

# Muggle Gmail Connect

> Telemetry first step: see [`_shared/telemetry-emit.md`](../_shared/telemetry-emit.md). Use `skillName: "muggle-gmail-connect"`.

> Tool and command names here are host-neutral: [`../_shared/host-tool-equivalents.md`](../_shared/host-tool-equivalents.md) maps each to Claude Code, Codex and any other host.

The grant is fully local: the refresh token and your OAuth client secret stay on this machine, and local Studio runs read the inbox through the Works local MCP. The hosted backend connection is untouched and remains the path for cloud runs.

## Connect

1. Resolve the Muggle Test `projectId` the inbox is for. Ask the user if it was not given.
2. The user needs their own Google OAuth client (a Desktop-app client id + secret) in a Google Cloud project with the Gmail API enabled and the `gmail.readonly` scope. Ask them to have the id and secret ready; do not ask them to paste the secret into chat.
3. An [unattended](../_shared/decisions/project-resolution.md#ask-when) run does not run the command: it raises an `owner-gmail-<projectId>` request per [owner requests](../_shared/decisions/owner-requests.md), carrying `muggle gmail connect --project <projectId>` for the owner to run, and continues work that does not need the inbox. Otherwise run `muggle gmail connect --project <projectId>`. It prompts for the client id and secret (the secret hidden), opens the browser for Google consent on a loopback redirect, stores the grant encrypted under `~/.muggle-ai/gmail/`, and prints the connected inbox. Pass `--client-id` if convenient, but let the command prompt for the secret rather than passing `--client-secret` on the command line.

## Manage

- `muggle gmail connections` lists stored connections (project → masked inbox + when connected).
- `muggle gmail disconnect --project <projectId>` removes one project's connection.
