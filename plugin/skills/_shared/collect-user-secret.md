# Collecting a user secret

The one procedure for getting a secret only the user holds — an API key, an access token, a password, a login email, a signing secret, any value an agent must not see — into a Muggle project or onto this machine.

**Never ask for a secret value in chat**, never pass an owner-held value as a tool argument, and never write one into a task, a mutation, a test case or a file. A value typed into the conversation is in the transcript for good. The entry form below takes it from the user directly; the agent receives ids and refs, never values.

## Steps

1. **Reuse what exists.** Call `muggle-remote-secret-list` for the project. A secret whose name and description match the secret needed is used as is — skip to step 3. A value the agent itself holds (its environment, the ticket) is the agent's to store: `muggle-remote-secret-create` with `source: agent`, then step 3. Only a value the owner alone holds goes to step 2.
2. **Open the entry form.** Call `muggle-local-secret-entry-request` with:
   - `projectId` — the project.
   - `purpose` — one line the user reads first, naming the site or service and why: "Sign in to dev.to to publish the post", "Call the OpenAI API from the test run".
   - `fields` — one per value, each with `name` (snake_case, e.g. `openai_api_key`, `devto_email`), `description`, and `isMasked: true` for anything sensitive. A field named like an existing secret replaces it after the form warns the user.

   Tell the user a form opened in their browser and wait; the call blocks until they save, cancel, or it times out. People run it themselves with `muggle secret enter`.

   `muggle-local-secret-entry-request` is opened only in an attended run. An unattended run, or one where the owner is not at this computer, raises an `owner-secret-<secretName>` request instead, per [owner requests](decisions/owner-requests.md): the secret's name and description, and the command `muggle secret enter` for the owner to run. The request never carries a value.
3. **Use the ids.** Each stored field returns its `secretId` — for example, an API key's secret name in a run's `secretRefs`, the email and password ids as a test case's `pinnedAccount` (`muggle-remote-test-case-update`), or the secret's name in an iOS run's `secretRefs`. A local or remote run on the project can use the new secrets at sign-in without further wiring.

## Outcomes

| `status` | Do |
| :------- | :- |
| `created` | Continue with the returned ids. |
| `cancelled` | Stop the step that needed the secret and say so. Do not ask again unprompted. |
| `timed-out` | Ask the user whether to open the form again. |
| `failed`, `reason: browser-not-opened` | Show the user `entryUrl` to open by hand; the form stays open until the timeout. |
| `failed`, other | Fields that were stored keep their `secretId`; report each failed field's `error` and offer to open the form for those fields only. |

## Keeping a secret on this machine

When the user wants a secret kept off the Muggle cloud, call the same tool with `destination: "safe"` (no `projectId` needed). Values are encrypted on this machine; a field with `source: "file"` lets the user point at a key in a dotenv file instead, with `fileHint` as a suggested path. Each stored field returns a `ref` such as `safe:devto_password`.

- `muggle-local-secret-safe-list` lists entries by name, `muggle-local-secret-safe-remove` deletes one. No tool returns a value.
- Pass refs to `muggle-local-execute-test-generation` or `muggle-local-execute-replay` as `safeRefs` (`{ "devto_password": "safe:devto_password" }`). They are resolved when the runner launches and reach it as `MUGGLE_SAFE_<FIELD>` environment variables.
- The browser runner does not read `MUGGLE_SAFE_*` yet. Until it does, a flow that must sign in during a run needs project secrets; tell the user so before choosing the safe for it.
