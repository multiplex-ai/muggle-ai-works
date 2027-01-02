# Session Hub (iOS)

The phone side of Session Hub: browse, search and reactivate every session Muggle Works archived from Claude Code and Codex. The archive holds only content sealed to a key this app makes and keeps in the Keychain; search runs on the phone over what it decrypted.

## Screens

- **Sessions**: every session newest first, with search and filters for harness, machine, project and state.
- **Session**: the chat read-only, tool records and omitted content collapsed, and Reactivate.
- **Reactivate**: each harness on each machine, online state, fidelity level and what carries over; Confirm seals the handoff to that machine's key.
- **Handoffs**: waiting, preparing, started with the command to run and a link to the new session, or failed with the reason.
- **Sources**: machines with last sync, session count, the sync switch and removal; the archive key fingerprint and sign-in.

## Sample archive

Before sign-in the app opens `SessionHub/Resources/SampleArchive.json`: synthetic sessions derived from `test/fixtures/session-hub`, sealed to the phone key as they are read. A sample destination opens each handoff with its own key and reports it started, so the whole flow runs on a simulator with no account.

## Build

Simulator builds only; there is no signing team or store listing. CI (`.github/workflows/session-hub-ios.yml`) runs on macOS:

```sh
brew install xcodegen
cd apps/session-hub-ios
xcodegen generate
xcodebuild test -project SessionHub.xcodeproj -scheme SessionHub -destination "platform=iOS Simulator,name=iPhone 16"
```

The unit tests read the same `envelope-vector.json` and `fidelity-cases.json` as Muggle Works, so both sides hold one envelope format and one fidelity rule. CI uploads the zipped simulator app as the `session-hub-ios-simulator` artifact.
