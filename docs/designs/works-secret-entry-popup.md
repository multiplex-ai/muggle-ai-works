# Agent-blind secret entry

A local HTML form, served by `@muggleai/works` on 127.0.0.1, collects credential values from the user and uploads them straight to a Muggle project's secrets. The agent that asked receives secret ids and an outcome, never a value.

## Approach

1. An agent calls the MCP tool `muggle-local-secret-entry-request` (or the user runs `muggle secret enter`) with a `projectId`, a purpose line, and the fields to collect.
2. The service lists the project's existing secrets, starts a one-shot HTTP server on `127.0.0.1:<random port>`, and opens `http://127.0.0.1:<port>/#<token>` in the default browser.
3. The page shows the project name, the purpose, and one input per field. Masked fields use `type="password"`. A field whose name matches an existing secret is labelled "replaces the existing secret".
4. On submit, the page posts the values with the token in a header. The server uploads each field through the existing secrets API using the stored Muggle credentials, creating or updating per field.
5. The server answers the page with per-field results and, once every field is stored, resolves the agent's call with metadata only and shuts down. Cancel or timeout resolve the call the same way, with no upload.

## Components and files

All new logic lives in `packages/mcps/src/mcp/local/services/secret-entry/`, split per the repo's layering:

| File | Holds |
| :--- | :---- |
| `secret-entry-types.ts` | `ISecretEntryField`, `ISecretEntryRequest`, `ISecretEntryResult`, `SecretEntryStatus` enum (`Created`, `Cancelled`, `TimedOut`, `Failed`), `SecretEntryFieldOutcome` enum |
| `secret-entry-constants.ts` | default timeout (300 s), max timeout (900 s), token byte length (32), token header name, bind host `127.0.0.1` |
| `secret-entry-server.ts` | one-shot `http` server: token check, origin/host check, route handling, lifecycle |
| `render-secret-entry-html.ts` | self-contained page (inline CSS/JS under a per-response CSP nonce), following `run-view/render-run-view-html.ts` |
| `secret-entry-upload.ts` | per-field create/update against the prompt-service client |
| `request-secret-entry.ts` | orchestration: list existing secrets → start server → open browser → await outcome → stop server |
| `index.ts` | exports |

Other changes:

- **`packages/mcps/src/mcp/tools/e2e/`**: extract the secret create and update upstream-call builders into one shared module, used by both `muggle-remote-secret-create`/`-update` and `secret-entry-upload.ts`, so the `/secrets` contract is defined once.
- **`packages/mcps/src/mcp/tools/local/tool-registry.ts`**: register `muggle-local-secret-entry-request`. Inputs: `projectId`, `purpose`, `fields[]` (`name`, `description`, `isMasked`), and optional `timeoutSeconds`. It blocks until an outcome and returns `ISecretEntryResult`.
- **`packages/commands/src/cli/run-cli.ts`**: add the `muggle secret enter --project <id> --purpose <text> --field <name>=<description>[:masked] …` command. It calls the same `requestSecretEntry` and prints the result JSON.
- **`packages/mcps/src/shared/open-browser.ts`**: add an optional `displayUrl` to `IBrowserOpenOptions`, used in its log lines in place of `url`, so the token in the fragment never reaches a log.
- **`plugin/skills/_shared/collect-user-secret.md`**: one procedure for getting a user-provided credential into a project. Check `muggle-remote-secret-list` first and reuse matching secrets. Otherwise call the entry tool, then use the returned ids (for example as a test case's `pinnedAccount`). It states that a skill never asks for a secret value in chat.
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

## Decisions

- **The token goes in the URL fragment and an `X-Muggle-Entry-Token` header**, not in the path or query. A fragment never travels in a request line, so no server-side log or `Referer` can carry it. Rejected: a token in the query string, which shows up in request logs.
- **The server checks the token with `crypto.timingSafeEqual`.** It also requires `Origin` and `Host` to equal its own `127.0.0.1:<port>`, which blocks cross-site posts and DNS rebinding from other pages in the user's browser. Rejected: relying on the loopback bind alone.
- **One-shot, closing on success.** The server stays up after a partial upload failure so the user can resubmit the failed fields until the timeout, then closes. After the final outcome every route answers 410. Rejected: closing on the first submit, which would lose a typo'd field.
- **A same-name secret is replaced, after warning the user.** Each field is matched against existing names before the page is served, and the page warns before replacing. Rejected: always creating, which leaves duplicate names that skills cannot tell apart.
- **Values exist only in memory.** They live in the request handler's scope for the length of the upload calls. The upstream client already logs only `hasBody`. Telemetry records the field count and the status, never names a value. The tool result is built only from upstream metadata. A unit test asserts that a sentinel value is absent from the tool result, captured log output and telemetry payloads.
- **If the browser can't open, the call returns `failed` with the entry URL** (`reason: "browser-not-opened"`) for the agent to show the user. The server keeps waiting until the timeout. Rejected: failing outright with no way forward on headless or locked-down hosts.
- **Both entry points share one function.** The MCP tool serves agents and the CLI serves people and scripts (open decision `preflight-entrypoint`; default: both).

## Out of scope

- Typed secret groups, such as payment cards (`muggle-remote-secret-group-*`) and managed profiles. They have their own field types and can adopt this page later.
- Backend or dashboard changes. The existing `/secrets` contract is used as-is.
- Remote or cloud execution hosts with no local browser. They get the `browser-not-opened` path, nothing more.
- Reading secret values back. No route ever returns a stored value.
