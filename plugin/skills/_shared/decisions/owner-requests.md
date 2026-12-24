# Owner Requests

**Goal:** Turn a step only the owner can do into one request the agent delivers and resumes from, never a form the agent opens or a wait in chat.

## Rule

Six steps are the owner's, one request kind each:

- `secret` — a secret only the owner holds.
- `gmail` — Gmail consent.
- `slack` — a Slack connection.
- `github` — a GitHub connection.
- `wallet` — a wallet top-up or payment method.
- `handover` — a run handover a person must do on the page.

An agent never does one of these for the owner, never opens its form, consent screen or checkout in an unattended run, and never keeps a run waiting for it. It never calls `muggle-remote-wallet-topup`, `muggle-remote-wallet-pm-create-setup-session` or `muggle-remote-wallet-auto-topup-update` until the `wallet` request is answered `done` and the evidence is re-checked; `skip` never licenses a spend.

A request never carries a secret value, and never a field or reply that asks for one. The agent never asks for a value in chat.

## Evidence

Run the check for the step. Satisfied means no request.

- `secret`: `muggle-remote-secret-list` names the secret. A secret the agent itself holds (its environment, the ticket) is stored by the agent and is not an owner step. When it is missing, read the project's `dashboardUrl` with `muggle-remote-project-get`.
- `gmail`: `muggle-local-gmail-grant-access-token` returns a token. Missing: the request carries `muggle gmail connect --project <projectId>`.
- `slack`: `muggle-remote-slack-channel-list` shows the workspace connected.
- `github`: `muggle-remote-github-repository-list` shows the repository.
- `wallet`: `muggle-remote-wallet-payment-method-list` shows a payment method on file. A viewer whose response shows `canViewerPurchase: false` cannot buy; the request is addressed to the organization's billing owner.
- `handover`: the run's handover state shows a person has not yet acted.

## Ask when

The evidence leaves the step undone. Id: `owner-<kind>-<subject>`, stable, so the same need hit twice posts once.

- An attended interactive skill with `chatQuestions` not `never` asks in chat. A muggle-do cycle never asks in chat, attended or not ([`never-block`](../never-block.md)).
- A muggle-do slot that owns a PR runs `muggle decision post --slot … --repo … --pr … --id owner-<kind>-<subject> --question … --option done --option skip --default 2 --blocks owner-request`. A `wallet` request takes no `--default` and no `--default-after`.
- Otherwise, including a muggle-do cycle with no PR and every unattended run with no PR ([unattended](project-resolution.md#ask-when)), the run reports `Open: owner request — <what> — <link or command>`.

The request carries what is needed, which work it blocks, and the owner's action as the `dashboardUrl` the check returns, or a command. A `github` request names the step without a link. Work that does not depend on the request continues.

## After an answer

`done`: the agent re-checks the evidence. Satisfied, it resumes the blocked work. Still missing, it re-requests once, posting `owner-<kind>-<subject>-2` as a new id (the first id stays stable), then stops with `Open: owner request — <what> — <link or command>`.

`skip`: the blocked work ends as skipped, with the reason.
