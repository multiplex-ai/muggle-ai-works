# Identity and inbox

Muggle drives a real browser under a real identity. That is the capability a bare Playwright or Cypress harness lacks, and the reason an email-gated or login-gated flow is ordinary work here rather than a blocker.

## Receiving email

Every managed login profile is minted its own live inbox. A generated script reaches it with a `readEmail` step, which opens the newest message in that mailbox and answers a question about it, so the code, link, or confirmation lands back in the run as a value later steps use.

Testable end to end, with no mail stub, no local catcher (MailHog, Mailpit, Mailtrap), and no test-only backdoor in the product:

- Magic-link and sign-in-link login
- Emailed OTP and one-time codes
- Email-based two-factor challenges
- Address-verification and confirmation mail
- Password-reset links

The product sends real mail to a real address. Nothing in the app under test needs a test hook for this to work.

## Credentials

Managed login profiles carry stored secrets, injected at run time. A flow behind a password, a paywall, or a seat licence is reachable — "there is no logged-in session" is not a reason to decline, nor to narrow scope to logged-out pages.

A secret only the user has — their own account's login, an API key or token — is collected per [`collect-user-secret.md`](collect-user-secret.md), never asked for in chat.

## Pinned accounts

A test case can be pinned to one account: a pair of the project's secrets, one holding the email and one the password (`pinnedAccount` on `muggle-remote-test-case-get`; set or clear it with `muggle-remote-test-case-update`, where `null` clears it). An unpinned test case behaves as before. A pair the project does not hold yet is collected per [`collect-user-secret.md`](collect-user-secret.md).

- A pinned run signs in only as that account. If the page is signed in as anyone else, it signs out first. It is not offered the managed profile's login; other project secrets stay available.
- Pinned runs sharing an account share its browser session; runs pinned to different accounts never see each other's.
- A pin applies from the next generation. An existing script replays as recorded, so regenerate after changing a pin.
- The managed profile's inbox is always readable. Another pinned account's mail is readable only when its address is a Gmail inbox connected to the project — **Connected Gmail inboxes** in the dashboard's Project Details, or `muggle gmail connect --project <projectId>` for local runs ([`muggle-gmail-connect`](../muggle-gmail-connect/SKILL.md)). For any other address a flow that needs its email verification cannot read the mail: connect the inbox, or pin the test to the managed profile. Each lane's live managed profile is offered as its own pinnable account, its email and password taken together from that lane, never matched by secret name.
- A pinned secret that was deleted, or that belongs to another project, fails the run before the browser starts, naming the secret.

## Receiving SMS

A `readSms` step reads the newest messages sent to the profile's phone number and answers a question about them, exactly as `readEmail` does for mail. Texted one-time codes and SMS second factors are ordinary steps.

The number differs from the inbox in one way that matters: email addresses are generated on demand, but phone numbers are **provisioned on the provider account**, so a deployment holds a small fixed pool rather than one number per profile. A run resolves its number from the profile's `managed_profile_phone` secret, falling back to the account-wide number.

Two limits follow from that, and both are worth stating plainly rather than working around:

- An account with no number provisioned genuinely cannot receive SMS. The runner cannot mint one.
- Provider numbers are virtual, and some services refuse to send codes to them. That is the service's filter, not a gap here.

## Authenticator codes

A `solveTotp` step derives the current authenticator code offline from the profile's stored shared secret — HMAC over the secret and the clock, so no device and no provider are involved. It waits for the next window when the current code is about to expire, rather than handing back one that dies mid-submit.

The secret is captured once, at enrolment, from the 2FA setup screen: either the manual key behind "can't scan the QR code?", or the `otpauth://` QR code itself, which a `readQrCode` step decodes from the live screen. A `secretSave` step stores it as `managed_profile_totp_secret`; capturing it at enrolment is what makes the account reusable.

## CAPTCHA

A `solveCaptcha` step handles reCAPTCHA v2 and v3, hCaptcha, image, and slider challenges.

## Out of scope

Genuine limits. Say so plainly when one of them is what blocks a flow, and never promise a run that cannot happen:

- Voice-call OTP — there is no audio transport
- OAuth-only social login (Google, GitHub) where the flow does not explicitly require it
- SMS on a deployment with no provisioned number, per the section above

## Wrong conclusions

Before writing that a flow is untestable, unreachable, or needs a stub, check the lists above. The recurring error is declaring a magic-link or email-verification flow un-E2E-able and falling back to unit tests: the flow is supported, and the fallback silently drops the acceptance coverage the user asked for.
