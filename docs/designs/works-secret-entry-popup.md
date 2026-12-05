# Agent-blind secret entry

A local HTML form, served by `@muggleai/works` on 127.0.0.1, collects credential values from the user and uploads them straight to a Muggle project's secrets. The agent that asked receives secret ids and an outcome, never a value. A local safe on the same machine can hold the credentials instead, for users who want them to stay local.

## Approach

1. An agent calls the MCP tool `muggle-local-secret-entry-request` (or the user runs `muggle secret enter`) with a `projectId`, a purpose line, and the fields to collect.
2. The service lists the project's existing secrets, starts a one-shot HTTP server on `127.0.0.1:<random port>`, and opens `http://127.0.0.1:<port>/#<token>` in the default browser.
3. The page shows the project name, the purpose, and one input per field. Masked fields use `type="password"`. A field whose name matches an existing secret is labelled "replaces the existing secret".
4. On submit, the page posts the values with the token in a header. The server uploads each field through the existing secrets API using the stored Muggle credentials, creating or updating per field.
5. The server answers the page with per-field results and, once every field is stored, resolves the agent's call with metadata only and shuts down. Cancel or timeout resolve the call the same way, with no upload.

## Local safe

A store on the user's machine for credentials that should not go to the Muggle cloud. An agent names an entry by ref and never holds its value.

1. `destination: "safe"` on the entry request (CLI: `--destination safe`) sends the form's values to the safe instead of a project. The default stays `project`, so existing callers are unchanged. `projectId` is optional when the destination is `safe`.
2. A field with `source: "file"` shows a path box, prefilled from the request's optional `fileHint`, and a key box. On submit the service checks that the file is readable and that the dotenv key exists, then records the path and key. The value is not copied.
3. Every entry is addressed as `safe:<name>`. `muggle-local-secret-safe-list` returns names, descriptions and kinds. `muggle-local-secret-safe-remove` deletes one entry. No tool returns a value.
4. A run that takes `safeRefs` (a map of field name to `safe:<name>`) has each ref resolved inside the works process when the runner launches. The values are set in the runner's environment as `MUGGLE_SAFE_<NAME>`. `execution-service.ts` logs the names applied and never the values, as `applyLlmEnvOverrides` already does.

New logic lives in `packages/mcps/src/mcp/local/services/secret-safe/`:

| File | Holds |
| :--- | :---- |
| `secret-safe-types.ts` | `ISecretSafeEntry`, `SecretSafeEntryKind` enum (`Value`, `File`), `ISecretSafeIndex` |
| `secret-safe-constants.ts` | safe directory (`~/.muggle-ai/safe`), index file name, data-key byte length (32), ref prefix `safe:`, env prefix `MUGGLE_SAFE_` |
| `secret-safe-crypto.ts` | AES-256-GCM seal and open with a fresh nonce per entry |
| `secret-safe-key-store.ts` | the data key in the OS credential store: macOS Keychain, libsecret on Linux, a DPAPI blob for the current user on Windows, each reached through the OS's own command |
| `secret-safe-store.ts` | index read and atomic write, add, replace, list, remove |
| `resolve-secret-ref.ts` | `safe:<name>` to a value in memory, for the launch step only |
| `index.ts` | exports |

## Components and files

The form's logic lives in `packages/mcps/src/mcp/local/services/secret-entry/`, split per the repo's layering:

| File | Holds |
| :--- | :---- |
| `secret-entry-types.ts` | `ISecretEntryField`, `ISecretEntryRequest`, `ISecretEntryResult`, `SecretEntryStatus` enum (`Created`, `Cancelled`, `TimedOut`, `Failed`), `SecretEntryFieldOutcome` enum, `SecretEntryDestination` enum (`Project`, `Safe`), `SecretEntryFieldSource` enum (`Typed`, `File`) |
| `secret-entry-constants.ts` | default timeout (300 s), max timeout (900 s), token byte length (32), token header name, bind host `127.0.0.1` |
| `secret-entry-server.ts` | one-shot `http` server: token check, origin/host check, route handling, lifecycle |
| `render-secret-entry-html.ts` | self-contained page (inline CSS/JS under a per-response CSP nonce), following `run-view/render-run-view-html.ts` |
| `secret-entry-upload.ts` | per-field create/update against the prompt-service client, for the `Project` destination |
| `secret-entry-safe-write.ts` | per-field write to the safe, for the `Safe` destination: seal a typed value, or verify and record a file path and key |
| `request-secret-entry.ts` | orchestration: list existing secrets or safe entries → start server → open browser → await outcome → stop server |
| `index.ts` | exports |

Other changes:

- **`packages/mcps/src/mcp/tools/e2e/`**: extract the secret create and update upstream-call builders into one shared module, used by both `muggle-remote-secret-create`/`-update` and `secret-entry-upload.ts`, so the `/secrets` contract is defined once.
- **`packages/mcps/src/mcp/tools/local/tool-registry.ts`**: register `muggle-local-secret-entry-request`. Inputs: `projectId` (required for the `project` destination), `destination`, `purpose`, `fields[]` (`name`, `description`, `isMasked`, `source`, `fileHint`), and optional `timeoutSeconds`. It blocks until an outcome and returns `ISecretEntryResult`. Register `muggle-local-secret-safe-list` and `muggle-local-secret-safe-remove` beside it.
- **`packages/commands/src/cli/run-cli.ts`**: add the `muggle secret enter --project <id> --destination <project|safe> --purpose <text> --field <name>=<description>[:masked][:file] …` command, and `muggle secret safe list` and `muggle secret safe remove <name>`. They call the same functions the tools do and print result JSON.
- **`packages/mcps/src/mcp/local/services/execution-service.ts`**: accept `safeRefs` on the generation and replay params and set the resolved values in the runner's spawn environment.
- **`packages/mcps/src/shared/open-browser.ts`**: add an optional `displayUrl` to `IBrowserOpenOptions`, used in its log lines in place of `url`, so the token in the fragment never reaches a log.
- **`plugin/skills/_shared/collect-user-secret.md`**: one procedure for getting a user-provided credential into a project. Check `muggle-remote-secret-list` first and reuse matching secrets. Otherwise call the entry tool, then use the returned ids (for example as a test case's `pinnedAccount`). When the user wants the credential to stay on this machine, call it with `destination: "safe"` and pass the returned `safe:<name>` refs as `safeRefs`. It states that a skill never asks for a secret value in chat.
- **Skill wiring**, each referencing that doc in place of ad-hoc wording: `muggle-browser-task` (sign-in needed on the target site), `muggle-test/ios.md` (its `secretRefs` line), `muggle-test-feature-local` and the `_shared` login and pinned-account guidance it follows.

## Result shape

```json
{
  "status": "created",
  "projectId": "<uuid>",
  "fields": [
    { "name": "devto_email", "secretId": "<uuid>", "outcome": "created" },
    { "name": "devto_password", "secretId": "<uuid>", "outcome": "updated" }
  ]
}
```

`status` is `created`, `cancelled`, `timed-out` or `failed`. On `failed`, each field carries `outcome: "failed"` and an `error` message taken from the upstream status, never from the request. Fields already stored keep their `secretId`, so the agent knows what exists.

For the `safe` destination each field carries `ref` in place of `secretId`, and the result has `destination: "safe"` and no `projectId`:

```json
{
  "status": "created",
  "destination": "safe",
  "fields": [
    { "name": "devto_password", "ref": "safe:devto_password", "outcome": "created" }
  ]
}
```

## Decisions

- **The token goes in the URL fragment and an `X-Muggle-Entry-Token` header**, not in the path or query. A fragment never travels in a request line, so no server-side log or `Referer` can carry it. Rejected: a token in the query string, which shows up in request logs.
- **The server checks the token with `crypto.timingSafeEqual`.** It also requires `Origin` and `Host` to equal its own `127.0.0.1:<port>`, which blocks cross-site posts and DNS rebinding from other pages in the user's browser. Rejected: relying on the loopback bind alone.
- **One-shot, closing on success.** The server stays up after a partial upload failure so the user can resubmit the failed fields until the timeout, then closes. After the final outcome every route answers 410. Rejected: closing on the first submit, which would lose a typo'd field.
- **A same-name secret is replaced, after warning the user.** Each field is matched against existing names before the page is served, and the page warns before replacing. Rejected: always creating, which leaves duplicate names that skills cannot tell apart.
- **A value is never on disk in plaintext, in a log, in telemetry or in a tool result.** For the `project` destination it lives in the request handler's scope for the length of the upload calls. For the `safe` destination the only at-rest copy is the safe's ciphertext. The upstream client already logs only `hasBody`. Telemetry records the field count and the status, never names a value. The tool result is built only from upstream metadata or safe entry metadata. A unit test asserts that a sentinel value is absent from the tool result, captured log output, telemetry payloads and the safe's index file.
- **The safe seals each entry with AES-256-GCM under a 32-byte data key held in the OS credential store.** Rejected: a passphrase, which an unattended agent run could never unlock; and a plaintext file protected by permissions, which any process running as the user can read. With no credential store available the call returns `failed` with `reason: "safe-unavailable"`. There is no plaintext fallback.
- **Agents refer to safe entries by name, and a value is resolved only at runner launch.** The ref is resolved inside the works process and handed to the runner through its environment, and no tool returns it. Rejected: a `get` tool that returns the value, which would defeat the safe.
- **Only the user registers a file entry, in the form.** An agent can suggest a path with `fileHint`, but the user sees it, can change it, and confirms it by submitting, so an agent cannot point the safe at an arbitrary file. The dotenv `KEY=value` format is the only file format.
- **A same-name safe entry is replaced after a warning**, as for project secrets.
- **If the browser can't open, the call returns `failed` with the entry URL** (`reason: "browser-not-opened"`) for the agent to show the user. The server keeps waiting until the timeout. Rejected: failing outright with no way forward on headless or locked-down hosts.
- **Both entry points share one function.** The MCP tool serves agents and the CLI serves people and scripts (open decision `preflight-entrypoint`; default: both).

## Out of scope

- Typed secret groups, such as payment cards (`muggle-remote-secret-group-*`) and managed profiles. They have their own field types and can adopt this page later.
- Backend or dashboard changes. The existing `/secrets` contract is used as-is.
- Remote or cloud execution hosts with no local browser. They get the `browser-not-opened` path, nothing more.
- Reading secret values back. No route or tool ever returns a stored value.
- The Studio runner reading `MUGGLE_SAFE_<NAME>` and using the values in a run. That change lives in the Studio repo. Until it ships, a safe entry can be stored, listed and resolved at launch, but a browser run cannot use it (open decision `safe-runner-dependency`).
- Syncing the safe to other machines or to the cloud, and file formats other than dotenv.
