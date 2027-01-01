# Local iOS E2E

Status: Proposed — 2026-12-31.

A developer on a Mac tests their own iOS app with Muggle Works the way they test a web app: on their machine, in a Studio window they can watch. Someone on Windows or Linux asks for the same test and it runs on Muggle AI's infrastructure. Nobody has to say which kind of app it is or where it should run.

## Problem

Muggle can drive an iOS app today, but only through the iOS pool: the build is uploaded and a remote Mac runs it. A developer who already has a Mac gains nothing from that trip. The agent that can run locally is a developer tool inside Muggle's own repository. It is not shipped, it needs hand-installed drivers and its own model key, and it shows nothing on screen. Works also never looks at what it is testing, so the user has to say "iOS".

## What the user sees

1. **Init.** On a Mac, `muggle init` asks whether to set up iOS testing. Yes checks the machine, lists what is missing and its size, installs what Muggle can, and names the exact action for anything only the user can do.
2. **Test.** The user asks Muggle to test their change. Works states its decision in one line, such as "iOS app, running on this Mac" or "iOS app, running on Muggle AI because this is Windows".
3. **Watch.** Studio shows the simulator screen, each step as it happens, and the verdict.

## Preflight

Preflight answers two questions, in order, before any test starts.

**What is the target?** Works looks at the app nearest to the changed files, then at the repository as a whole.

| Evidence | Target |
| :------- | :----- |
| The user named a target, or gave an app bundle or a URL | That one |
| An Xcode project or workspace, or an app manifest that requires iOS | iOS |
| A cross-platform project with an iOS target | iOS, and web too when it has a web target the change touches |
| A web front end or dev server | Web |
| The change touches both | Both, each run and reported separately |
| None of these | Ask; an unattended run stops and says why |

**Where can it run?** This applies to iOS targets only. Web targets keep today's rules.

| This machine | Where it runs |
| :----------- | :------------ |
| Mac that can run the iOS simulator, set up | Here |
| Mac that can run it, not set up | Nowhere yet: offer setup, and name Muggle AI's infrastructure as the alternative |
| Windows, Linux, or a Mac too old for a supported Xcode | Muggle AI's infrastructure |

A machine that cannot run a simulator cannot build the app either, so the infrastructure path needs a simulator build. Works takes it from the user or from an earlier upload, and says so when there is none.

The user can always override the location. The decision, with its reason, goes in the run's report.

## Setup

Setup plans, confirms once, then runs its steps. Each step checks whether its result is already in place, so a rerun does only what is missing. It can be run on its own at any time, and the status check reports it.

| Step | Who acts |
| :--- | :------- |
| Machine: macOS version, chip, free disk | Muggle |
| Xcode, in a version this macOS supports | User: the download needs their Apple account. Setup opens the right page and resumes when Xcode is present |
| Xcode licence | User: it needs their password. Setup prints the one command |
| iOS simulator runtime | Muggle |
| Simulator driver, pinned and checksum-verified | Muggle, into its own folder |
| Studio, in a version that runs iOS | Muggle |
| Proof: boot a simulator, take a screenshot, tap, shut it down | Muggle |

Setup is finished only when the proof passes. iOS testing is then on, and later upgrades keep the driver and Studio current.

## The local run

Studio runs the iOS agent itself. It boots a fresh simulator, installs the build, drives the app toward the task, and deletes the simulator at the end. The window is the one designed for live pool runs, fed directly instead of through the relay. Model calls use the source the user already chose for local runs.

Works builds the app first. The first time, it works out the build command, proves it, and remembers it for that repository, as it does for dev servers. Credentials reach the run by name and are redacted from the record.

The result is a local run like any other: same statuses, same step reader, same failure path. A harness failure is inconclusive, never a failed test.

## Decisions

- **Studio hosts the agent.** It already ships signed, updates itself and supports every model source. Rejected: a separate iOS runner download, which would add a second program to sign, update and give model access.
- **No relay on a local run.** Rejected: running the pool's services on the Mac so the live window works unchanged; that is three extra processes to move frames between two parts of one machine.
- **The OS decides the location, setup does not.** Rejected: sending an unprepared Mac to Muggle AI's infrastructure without asking, which would upload the user's build and spend credit because a tool was missing.
- **Preflight decides once, in Works.** Every test skill reads the same answer. Rejected: each skill judging the app type from its own instructions, which would drift.
- **Evidence comes from the change before the repository.** A repository can hold both a web app and an iOS app. Rejected: one fixed type per repository.
- **Muggle's driver lives in Muggle's folder.** Setup also uses its own pointer to Xcode and leaves the system's selection alone. Rejected: installing through the user's package manager and switching their developer tools, which changes their machine and lets versions drift.
- **Setup is opt-in.** Xcode and a simulator runtime take tens of gigabytes. Accepting init's recommended defaults never starts that download.

## What changes where

| Part | Change |
| :--- | :----- |
| Works: init | The iOS question, in the terminal and in the agent, on Macs only |
| Works: setup | The steps above, a plan-only mode, and a line in the status check |
| Works: preflight | Target and location detection, used by every test skill |
| Works: test skills | iOS mode gains the local path; the pool stays as the infrastructure path |
| Works: local execution | A tool that runs an iOS build locally and records it as a local run |
| Studio | Ships the iOS agent, runs it, and feeds the iOS window directly |
| iOS agent | Accepts Studio's model client and a given Xcode and driver location |

The Studio part builds on the live iOS window in multiplex-ai/muggle-ai-teaching-service#712. The infrastructure path depends on that PR and its two siblings, multiplex-ai/muggle-ai-prompt-service#1421 and multiplex-ai/muggle-ai-works#869. The local path needs only #712.

## Acceptance

Run on a Mac with the packaged Studio, using MockShop, the sample shopping app, as the customer's app.

1. From a Mac without Xcode, setup names Xcode as the user's step, changes nothing it was not asked to, and resumes after the install.
2. A MockShop change is detected as iOS and runs on this Mac.
3. `sign-in-valid` passes, and Studio shows the screen and the steps while it runs.
4. `promo-discount` is reported failed: the app has a planted pricing bug.
5. A web-only change in the same repository is detected as web.
6. Detection on Windows and Linux chooses Muggle AI's infrastructure, and a compatible Mac that is not set up is offered setup.

## Out of scope

- Physical devices.
- Android.
- Recording an iOS run as a replayable script; each run is driven by the agent.
- Rendering iOS runs in the pull request walkthrough; results go in the conversation.
- New capacity for the iOS pool.
