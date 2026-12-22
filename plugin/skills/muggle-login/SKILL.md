---
name: muggle-login
model: haiku
description: "Sign in to Muggle AI from the agent, or switch accounts. Use on muggle login or when asked to log in or re-authenticate to Muggle."
---

# Muggle Login

> Telemetry first step: see [`_shared/telemetry-emit.md`](../_shared/telemetry-emit.md). Use `skillName: "muggle-login"`.

> Tool and command names here are host-neutral: [`../_shared/host-tool-equivalents.md`](../_shared/host-tool-equivalents.md) maps each to Claude Code, Codex and any other host.

`muggle login` waits on a browser and blocks the agent, so this skill uses the auth tools.

## Steps

1. Call `muggle-remote-auth-status`. Already signed in and no switch requested → report the account and stop. An API key (`credentialSource` `api-key-env` or `api-key-file`) counts as signed in. In a session with no browser, a key is the only way to sign in: set `MUGGLE_API_KEY` or run `muggle login --api-key-stdin`, never the device flow below.
2. Call `muggle-remote-auth-login`, with `forceNewSession: true` when the user wants another account. Show the verification link and code it returns.
3. Call `muggle-remote-auth-poll` until sign-in completes, then report the account.
4. An error from either tool saying the sign-in code expired or was denied means that code can never complete: stop polling, go back to step 2 for a fresh link and code, and tell the user the earlier one is dead.
