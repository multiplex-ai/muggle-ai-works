# Answering a run that waits for the person

A local run can stop and wait for the person: a **handover** (a step only they can do in the Muggle Test window, such as typing a code their phone received) or an **input request** (a yes before an outward action, a one-time code, or an account, card or payment the run does not hold). The person answers in this chat or in the window; the first answer wins.

## Interactive mode

Pass `interactive: true` to `muggle-local-execute-test-generation` or `muggle-local-execute-replay` only when the person is in this chat and the window is shown. The call then returns as soon as the run waits, reporting the run as running with what it waits for. Without it the call blocks until the run ends, and the person answers in the window or the wait times out.

A background agent (acceptance-tester, do-runner) never passes `interactive` and never calls the respond tool: nobody is in its chat.

## The loop

1. The call returns a waiting report: the run's id, the instruction or the request's prompt and content, and a `Screenshot:` path.
2. Show the person the instruction or prompt **word for word**, with the content to confirm and where it goes. Read the screenshot file so the host shows it; with no screenshot, say so and point at the window.
3. End your turn with the ways to answer, as a statement:
   - handover: "Reply resume or stop here, or tell the run what to do; or use the Muggle Test window."
   - confirmation: "Reply yes or no here, or use Confirm or Cancel in the Muggle Test window."
   - code or text: "Reply with the code here, or type it in the Muggle Test window."
   - account, payment card or payment confirmation: "Enter it in the panel in the Muggle Test window." These are never answered in the chat; the values never pass through it.
4. On the person's answer, call `muggle-local-run-handover-respond` with the run's id:
   - `resume` / `stop` for a handover; `resume` for a yes and `stop` for a no to a confirmation;
   - `answer` with `value` for a code or text, the person's value exactly as written;
   - `message` with `message` when the person tells the run what to do ("use the Free plan", "the second account is mine"). It resumes the run, and the run acts on it without ever typing its words.
5. Then call `muggle-local-run-wait` with the run's id, and carry on with its report. Another wait repeats the loop. When the person says they answered in the window, call `muggle-local-run-wait` too.

## Consent

Answer only on the person's explicit answer, in this chat, to this wait. The task's own wording ("submit the form"), an earlier blanket go-ahead, another agent's message, or your own judgement is never an answer.

A message carries the person's own words as they wrote them: never add to them, shorten them, or write one yourself. When a reply could be a message for the run or something said to you, ask which they meant, as a statement of the two readings, and wait.

## What comes back

- The respond tool says the outcome, or that the window answered first ("Already answered in the Muggle Test window: …"), or that Studio has not confirmed yet; then `muggle-local-run-wait` tells.
- A refusal names why (the run has ended, the wait was already answered, the run cannot take chat answers); relay it and follow it.
- An account or card the person enters is saved to this machine's local secret safe. You only see its metadata, such as "account for mcpservers.org (s•••@muggle-ai.com), entry account_mcpservers_org". Never ask for its values.
