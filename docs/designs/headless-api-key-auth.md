# Headless API-key authentication

**Goal:** A headless agent (CI, sandbox, background job) authenticates Muggle Works with an API key alone. No device-code browser login runs, and every auth check reports the agent as logged in.

## Approach

The backend already accepts `x-api-key` on every `/v1` route, and `getCallerCredentials` already prefers a stored key over the OAuth token. Three things are missing:

- a way to supply the key without the interactive login
- status checks that see the key
- an identity for local Electron runs, which today comes only from an OAuth session

This change adds all three in `muggle-ai-works` only. Cloud and local execution both become fully headless. Phase 1 shipped the first two with a fail-fast limit for local runs; Phase 2 replaced that limit with the run identity below.

## Changes

| Area | File | Change |
| :--- | :--- | :--- |
| Credential source | `packages/mcps/src/shared/credential-source-types.ts` (new) | `CredentialSource` enum: `ApiKeyEnv = "api-key-env"`, `ApiKeyFile = "api-key-file"`, `OAuthSession = "oauth-session"`, `None = "none"`; `IResolvedApiKey { apiKey, source }`; `IEffectiveAuthStatus` |
| Credential source | `packages/mcps/src/shared/credential-source-constants.ts` (new) | `MUGGLE_API_KEY_ENV_VAR = "MUGGLE_API_KEY"`, the local-run limit message |
| Credential source | `packages/mcps/src/shared/credential-source.ts` (new) | `resolveApiKey()` returns the env key (trimmed, blank ignored), else the file key, else null |
| Resolution | `packages/mcps/src/shared/auth.ts` | `getCallerCredentials` and `getCallerCredentialsAsync` call `resolveApiKey()` before falling back to the OAuth token. New `verifyApiKeyAsync(apiKey)` calls `GET /v1/protected/api-keys` with `x-api-key`. New `resolveEffectiveAuthStatusAsync()` merges the API-key and OAuth views |
| Status | `packages/mcps/src/mcp/tools/e2e/tool-registry.ts` | `muggle-remote-auth-status` returns `resolveEffectiveAuthStatusAsync()`: `authenticated`, `credentialSource`, `isVerified`, plus the OAuth email, userId and expiry when an OAuth session also exists |
| Status | `packages/mcps/src/mcp/tools/local/tool-registry.ts`, `src/cli/doctor.ts`, `src/cli/local-setup/local-setup-dependencies.ts` | Use the effective status, so an API key alone counts as authenticated |
| CLI | `src/cli/login.ts`, `src/cli/help.ts` and the command wiring | `muggle login --api-key <key>` and `muggle login --api-key-stdin` verify the key, save it with `saveApiKey` (mode 0600) and exit; no Auth0 call. A rejected key exits 1 and writes nothing. `muggle status` prints `Credential source:`. `muggle logout` warns when `MUGGLE_API_KEY` is still set |
| Local runs | `packages/mcps/src/shared/local-run-identity.ts` (new), `packages/mcps/src/mcp/local/services/execution-service.ts` | `resolveLocalRunIdentityAsync()` follows the same credential order. Under an API key it reads the key owner's `auth0UserId` and email from `GET /v1/protected/users/profile` with `x-api-key`, once per key per process, and hands Studio an empty `accessToken`. A rejected key or unreachable backend throws before Studio launches. `buildStudioAuthContentAsync` and `getAuthenticatedUserIdAsync` use it |
| Skills | auth gates in `plugin/skills/**` that call `muggle-remote-auth-status` (`muggle-login`, `do/pre-flight.md`, `do/e2e-acceptance.md`, `muggle-test*`) | `authenticated: true` with an `api-key-*` source counts as logged in: never start `muggle-remote-auth-login` for it. Local execution runs on the key |
| Docs | `README.md` | A "Headless and CI authentication" section: create a key, set `MUGGLE_API_KEY`, set `showElectronBrowser=never`, and that local runs work on the key |
| Tests | `src/test/**`, `packages/mcps/src/test/**` | Resolution order, blank-env handling, the `login --api-key` success, reject and stdin paths, status per source, and the local-run identity under each credential |

## Decisions

- **Env beats file beats OAuth.** A CI secret has to be able to override a stale `api-key.json` on a reused runner. *Rejected:* file before env, which lets a leftover file silently win.
- **Status verifies the key against the backend.** A revoked key reports `authenticated: false`, so the skill gate shows the real reason. If the backend can't be reached, status reports `authenticated: true, isVerified: false`, so a network blip never starts a device-code login that a headless agent can't finish. *Rejected:* trusting the key's presence, which reports a revoked key as logged in.
- **Verification reuses `GET /v1/protected/api-keys`.** It is an existing protected route, so this needs no backend change. *Rejected:* a new whoami endpoint in prompt-service, which belongs to Phase 2.
- **`--api-key-stdin` alongside `--api-key <key>`.** A key passed in argv shows up in the process list and shell history; stdin avoids that. Both are kept because `--api-key` is what users try first.
- **Works supplies a local run's identity; Studio is unchanged.** Studio authenticates its backend calls with its own machine token (`client_credentials`) and reads only `userId` and `email` from the auth file, so an API key needs no Studio change. The empty `accessToken` makes Studio's live-update socket connect unauthenticated, which the backend allows. *Rejected:* teaching Studio to send `x-api-key`, a Studio release for no gain; a prompt-service whoami route, a backend release to save one request per run.
- **A local run follows the same credential order.** Its identity comes from the credential every other call uses, so a run's uploads and its owner never name two accounts. *Rejected:* OAuth first for local runs.
- **The credential source is an enum in its own types file.** This follows the repo's types, constants and logic split.

## Out of scope

- A `MUGGLE_DATA_DIR` override for several isolated agents on one host.
- Skipping Studio's live-update socket when it has no user token.
