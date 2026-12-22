# Headless API-key authentication

**Goal:** A headless agent (CI, sandbox, background job) authenticates Muggle Works with an API key alone. No device-code browser login runs, and every auth check reports the agent as logged in.

## Approach

The backend already accepts `x-api-key` on every `/v1` route, and `getCallerCredentials` already prefers a stored key over the OAuth token. Three things are missing:

- a way to supply the key without the interactive login
- status checks that see the key
- a clear limit for local Electron runs, which need an OAuth session

This change adds all three in `muggle-ai-works` only. Cloud execution becomes fully headless. Local Electron runs with only an API key fail fast, with a message naming the alternatives.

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
| Local runs | `packages/mcps/src/mcp/local/services/execution-service.ts` | `buildStudioAuthContentAsync` and `getAuthenticatedUserIdAsync` throw the limit message when there is no OAuth session but an API key resolves, instead of "run muggle-remote-auth-login" |
| Skills | auth gates in `plugin/skills/**` that call `muggle-remote-auth-status` (`muggle-login`, `do/pre-flight.md`, `do/e2e-acceptance.md`, `muggle-test*`) | `authenticated: true` with an `api-key-*` source counts as logged in: never start `muggle-remote-auth-login` for it. Local execution under an API-key source routes to remote (cloud) execution |
| Docs | `README.md` | A "Headless and CI authentication" section: create a key, set `MUGGLE_API_KEY`, set `showElectronBrowser=never`, and the local-run limit |
| Tests | `src/test/**`, `packages/mcps/src/test/**` | Resolution order, blank-env handling, the `login --api-key` success, reject and stdin paths, status per source, and the local-run limit error |

## Decisions

- **Env beats file beats OAuth.** A CI secret has to be able to override a stale `api-key.json` on a reused runner. *Rejected:* file before env, which lets a leftover file silently win.
- **Status verifies the key against the backend.** A revoked key reports `authenticated: false`, so the skill gate shows the real reason. If the backend can't be reached, status reports `authenticated: true, isVerified: false`, so a network blip never starts a device-code login that a headless agent can't finish. *Rejected:* trusting the key's presence, which reports a revoked key as logged in.
- **Verification reuses `GET /v1/protected/api-keys`.** It is an existing protected route, so this needs no backend change. *Rejected:* a new whoami endpoint in prompt-service, which belongs to Phase 2.
- **`--api-key-stdin` alongside `--api-key <key>`.** A key passed in argv shows up in the process list and shell history; stdin avoids that. Both are kept because `--api-key` is what users try first.
- **Local Electron runs fail fast under an API key.** Electron's `auth_service.ts` sends only `Bearer` and refreshes the OAuth token itself, so passing it a key would fail mid-run. *Rejected:* minting a token from the key in Works, which has no backend support.
- **The credential source is an enum in its own types file.** This follows the repo's types, constants and logic split.

## Out of scope (Phase 2)

- API-key local Electron runs: Electron accepts `apiKey` in the auth file and sends `x-api-key` (`muggle-ai-teaching-service`). A prompt-service whoami endpoint returns `userId` and email for `runByUserId`.
- A `MUGGLE_DATA_DIR` override for several isolated agents on one host.
