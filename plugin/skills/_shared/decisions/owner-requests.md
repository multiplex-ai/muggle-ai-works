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

- `secret`: `muggle-remote-secret-list` names the secret, and no run's `**Credentials:**` line reports it missing or rejected. A secret the agent itself holds (its environment, the ticket) is stored by the agent and is not an owner step. Missing: the owner's action is the project's `dashboardUrl`, read with `muggle-remote-project-get`, and the command `muggle secret enter --project <projectId> --purpose "<why it is needed>" --field <secretName>=<description>:masked`, one `--field` per secret.
- `gmail`: `muggle-local-gmail-grant-access-token` returns a token. Missing: the request carries `muggle gmail connect --project <projectId>`.
- `slack`: `muggle-remote-slack-channel-list` shows the workspace connected.
- `github`: `muggle-remote-github-repository-list` shows the repository.
- `wallet` top-up, id `owner-wallet-topup`: satisfied while no run stops on an `**Out of balance:**` line and no call is refused with `INSUFFICIENT_BALANCE`. That stop is the check, so `done` is re-checked by re-running the held case. The billing link is the refusal's `dashboardUrl`; for a run that stopped on balance it is the `dashboardUrl` `muggle-remote-wallet-payment-method-list` returns. A refusal whose `details.canViewerPurchase` is `false` comes from a viewer who cannot buy; the request is addressed to the organization's billing owner.
- `wallet` payment method, id `owner-wallet-payment-method`, after a declined card: satisfied when `muggle-remote-wallet-payment-method-list` shows a payment method on file; its `dashboardUrl` is the billing link.
- `handover`: satisfied when the run's handover state shows a person acted on the step; a report reading `Needs a person at the computer` or `Needs the person, and the run is not interactive` leaves it undone.
- `LINEAR_API_KEY`, id `owner-linear-api-key`, one-time and outside the six kinds: raised when a decision meant for the ticket was asked on the pull request, the slot records a ticket, and `LINEAR_API_KEY` is unset where the agent runs. The agent tests that the variable is set and never prints or stores its value; satisfied once it is set. The owner's action is to set it in the environment where the agent and its watch loop run. It is posted with `muggle decision post --channel pr`, never to the ticket it is about. `skip` leaves decisions on the pull request.

## Ask when

The evidence leaves the step undone. Id: `owner-<kind>-<subject>`, stable, so the same need hit twice posts once.

- An attended interactive skill with `chatQuestions` not `never` asks in chat, with the question tool ([host equivalents](../host-tool-equivalents.md)) offering `done` and `skip`; a line in its report is not the ask. A muggle-do cycle posts the request as a decision, which lands in the owner's channel ([decision channels](../decision-channels.md)).
- A muggle-do slot that owns a PR runs `muggle decision post --slot … --repo … --pr … --id owner-<kind>-<subject> --question … --option "done — you did the step: Muggle checks it is complete and resumes the blocked work" --option "skip — the work waiting on this step ends as skipped, with the reason recorded; other work goes on" --default 2 --blocks owner-request`, then acts on the line `post` prints per [decision channels](../decision-channels.md). A `wallet` request takes no `--default` and no `--default-after`.
- Otherwise, including a muggle-do cycle with no PR and every unattended run with no PR ([unattended](project-resolution.md#ask-when)), the run reports `Open: owner request — <what> — <link or command>`.

The request carries what is needed, which work it blocks, and the owner's action: the link or command its evidence names, else the `dashboardUrl` the check returns. A `github` request names the step without a link. Work that does not depend on the request continues.

## After an answer

`done`: the agent re-checks the evidence. Satisfied, it resumes the blocked work. Still missing, it re-requests once, posting `owner-<kind>-<subject>-2` as a new id (the first id stays stable). A `done` on the `-2` request with the evidence still missing stops with `Open: owner request — <what> — <link or command>`; there is no third request.

`skip`: the blocked work ends as skipped, with the reason.
