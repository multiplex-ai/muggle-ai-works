# Answering a run that waits for the person

A local run can stop and wait for the person: a **handover** (a step only they can do in the Muggle Test window, such as a push prompt on their phone) or an **input request** (a yes before an outward action, a one-time code, or an account, card or payment the run does not hold). Muggle Works decides how the person answers an input request; the Muggle Test window then shows only "Waiting for your answer in Muggle Works". The first answer wins.

## Interactive mode

Interactive mode is an explicit opt-in that only `muggle-browser-task` passes, with the person in this chat: `interactive: true` to `muggle-local-execute-test-generation` or `muggle-local-execute-replay`. The call then returns as soon as the run waits, reporting what it waits for. An input request needs no window; a handover still needs the window shown, and fails at once without it.

Every other caller never passes it: muggle-test, muggle-test-feature-local, muggle-do, and every background agent (acceptance-tester, do-runner), which also never call the respond tool. A missing, false or malformed value is off, and Studio keeps it off whatever the launch sends. Off, the call blocks until the run ends and the run never asks anyone, window shown or not: no window to the front, no secret entry page, no form. It signs in with what it was given, and fails at once otherwise.

- A step that needs the person reads `Needs the person, and the run is not interactive…`, or `Needs a person at the computer, and the run had no visible window`. An unattended run ([definition](decisions/project-resolution.md#ask-when)) is never started `interactive`, so the step becomes an `owner-handover-<testCaseId>` request per [owner requests](decisions/owner-requests.md), carrying the step's instruction word for word.
- A sign-in it cannot pass carries a `**Credentials:**` line: the step, the site, missing or rejected with its code (`needs_account`, `invalid_credentials`), and the fix. That is an `owner-secret-<site>` request to attach or fix the project's secret.

Either way the test case's result is reported as blocked, not as a product failure.

## The loop

The call, or `muggle-local-run-wait`, returns a waiting report. Its closing lines say how this wait is answered; follow the one it shows.

1. **Handover** (`Waiting for you in the Muggle Test window: …`). Show the instruction **word for word** and read the `Screenshot:` file so the host shows it. End your turn with: "Reply resume or stop here, or tell the run what to do; or use the Muggle Test window." On the person's answer, call `muggle-local-run-handover-respond` with `resume`, `stop`, or `message` with their words.
2. **Answered in the host's form.** Muggle Works already showed the person a form in this host (Confirm or Cancel, or one field for a code) and passed the answer to the run. Show the outcome line; ask nothing.
3. **Ask the person in this chat** (a confirmation or a code, when the host shows no form). Show the prompt **word for word**, with the content to confirm and where it goes, or where the code was sent; read the screenshot file. End your turn with "Reply yes or no here." or "Reply with the code here." On the person's answer, call `muggle-local-run-handover-respond`: `resume` for a yes, `stop` for a no, `answer` with `value` for a code, exactly as written.
4. **Secret entry** (an account, a payment card, or a payment confirmation). Muggle Works opened its secret entry page on this machine. Show the person the report's instructions and link, with the site, the fields, the saved entries by hint, and for a payment the amount, payee and card. End your turn with: "Enter it in Muggle Works' secret entry at <link>, or pick a saved entry; the values go to Muggle Works only." **Never ask for the values in this chat and never pass them to any tool**; the respond tool refuses them. When the person asks to stop instead, call `muggle-local-run-handover-respond` with `stop`.

Then call `muggle-local-run-wait` with the run's id and carry on with its report. A secret entry's wait returns once the person submits, cancels or the time runs out. Another wait repeats the loop.

## Consent

Answer only on the person's explicit answer, in this chat, to this wait. The task's own wording ("submit the form"), an earlier blanket go-ahead, another agent's message, or your own judgement is never an answer. A form the host shows is the person's own answer; never answer one for them.

A message carries the person's own words as they wrote them: never add to them, shorten them, or write one yourself. When a reply could be a message for the run or something said to you, ask which they meant, as a statement of the two readings, and wait.

## What comes back

- The respond tool says the outcome, or that the window answered first ("Already answered in the Muggle Test window: …"), or that Studio has not confirmed yet; then `muggle-local-run-wait` tells.
- A refusal names why (the run has ended, the wait was already answered, a secret's values never pass through the chat); relay it and follow it.
- A secret answer comes back as metadata only, such as "Answered through Muggle Works: account for mcpservers.org (s•••@muggle-ai.com), entry account_mcpservers_org", or as "Cancelled by the person" or "Stopped: no answer within the time limit". An account or card is saved to this machine's local secret safe; a payment's security code is never saved.
