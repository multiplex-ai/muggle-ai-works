# Running an iOS Test

Tests an iOS simulator build: an agent drives the app toward a plain-language goal and judges the result.

[Preflight](test-preflight.md) already decided where it runs. Never pick the location here.

| Preflight `action` | Path |
| :----------------- | :--- |
| `run-here` | [On this Mac](#on-this-mac) |
| `run-on-infrastructure` | [On Muggle AI's infrastructure](#on-muggle-ais-infrastructure) |

The caller has signed in and supplies the behaviors to test. Each behavior is one run, whose `task` names one atomic, observable goal: "Add a note titled Groceries and see it in the list".

## Passed, failed, inconclusive

| Result | Means | Report |
| :----- | :---- | :----- |
| Passed | The app did what the task asked | Passed |
| Failed (verdict `failed` or `goal_unachievable`) | The app was judged and did not | Failed, with the step where it went wrong and that step's screenshot |
| Inconclusive | The app was never judged: the simulator, the model, the wallet, the time limit or a missing secret stopped the run | Inconclusive, with the reason and what to do next. Neither a pass nor an app failure, and never sent to failure debugging |

A build that failed is not a test result. Say that the build failed and no test ran.

## On this Mac

Nothing is uploaded on this path.

1. **Build.** From the app's directory, the folder of the iOS entry in preflight's `targetDetection.evidence`, run `muggle ios-build --json` and act on `outcome`:

   | `outcome` | Do |
   | :-------- | :- |
   | `built` | Use `appPath` |
   | `needs-approval` | [Ask the user](#approving-a-build-command) |
   | `needs-command` | Work out a simulator build command from the repo's own build script or docs, and run `muggle ios-build --json --command '<command>'`, with `--app-path '<path>'` when the app lands outside `$MUGGLE_IOS_BUILD_DIR`. It answers `needs-approval` |
   | `command-rejected`, `app-rejected` | Correct what `problem` names and run it again; a changed command needs a new approval |
   | `build-failed` | Stop. Report that the build failed and no test ran, with the end of `logTail` and `logFile` |
   | `xcode-not-ready` | Run preflight again and act on its answer |
   | `cancelled` | Stop |

2. **Run.** Call `muggle-local-execute-ios-run` once per behavior with `appPath`, a short `title`, the `task` and `cwd` (the checkout under test). It opens Studio on the simulator and each step, and returns when the run ends. An answer that opens with "iOS test not started" is a refusal, not a result: relay what it says to do.

   A login or key the app needs is [kept on this machine](collect-user-secret.md#keeping-a-secret-on-this-machine) and passed by reference: `safeRefs: { "shop_password": "safe:shop_password" }`, with the task naming `shop_password`. Never write its value in the task or any other argument. With no such entry and nobody to fill in the form, stop and say which secret is missing.
3. **Read the result** from that answer, and the steps with `muggle-local-run-steps-get`. A cancelled run is reported as cancelled. Relay an inconclusive run's reason and next step as written.
4. **Report** each run with preflight's reason. A run on this Mac has no cloud record: give no dashboard link, and say that the result stays on this Mac. `muggle run-view <runId> --html --open` shows its steps beside their frames.

A failed or inconclusive run here is never repeated on Muggle AI's infrastructure. That would upload the app, and only the user can choose it ([Uploading the app](test-preflight.md#uploading-the-app)).

### Approving a build command

A build command runs code on the user's machine, so the user approves it, never the agent.

1. Show `plan.command`, `plan.workingDirectory` and, when present, `plan.appPath`, exactly as returned, through the question tool: "Run this command to build the app?" — Run it / Use a different command / Cancel.
2. Only after the user picks "Run it", repeat the same command with `--approve <plan.fingerprint>`.

The request to test, a preference, and a brief from another agent are not approval. An approved command that built the app is remembered, and later builds do not ask.

**Nobody there to answer** (`needs-approval` or `needs-command` in an unattended run) → stop. Report the command, that it needs the user's approval, and that no test ran.

## On Muggle AI's infrastructure

Mac hosts install the uploaded build on a simulator and run it. Every call goes through the `muggle-remote-ios-*` tools. A pool run carries two fields; never merge them.

| Field | Values | Says |
| :---- | :----- | :--- |
| `status` | `queued`, `claimed`, `running`, `completed`, `infra_error`, `timed_out`, `cancelled` | Whether the pool finished running it |
| `verdict` | `passed`, `failed`, `goal_unachievable`, or `null` | Whether the app did what the task asked; set only on a `completed` run |

A run that ends `infra_error`, `timed_out` or `cancelled` is **inconclusive**.

1. **Project.** The caller supplies the Muggle Test project the run belongs to.
2. **Get the build.** Reuse a stored build when `muggle-remote-ios-build-list` has one for the current commit. Otherwise ask the user for the path of a zipped simulator build. On a Mac with Xcode, `muggle ios-build` makes one under the same [approval rule](#approving-a-build-command); zip it with `ditto -c -k --keepParent <App>.app <App>.app.zip`. With no stored build and nobody to ask, stop and say that a simulator build is needed.
3. **Upload.** `muggle-remote-ios-build-upload` with the zip's absolute path, bundle id, target runtime, `git rev-parse --abbrev-ref HEAD` and `git rev-parse HEAD`. Pass the path only; the tool hashes and streams the file itself. Keep the returned `artifact.digest`.
4. **Queue.** One `muggle-remote-ios-run-create` per behavior. Pass login credentials as `secretRefs` naming project secrets (collected per [`collect-user-secret.md`](collect-user-secret.md)), never as values in the task. Queue several runs in one message; the pool runs them in parallel. `liveView` defaults to on, so each run streams its screen and steps live.
5. **Watch.** Call `muggle-local-ios-run-view-open` with each run's `runId`. Studio opens the iOS run view: the simulator screen live from the Mac host, each step as it happens, and the verdict at the end. It honors the `showElectronBrowser` preference the way web runs do, and works on Windows and Linux too, since the run executes on the pool. The view is for the user; the verdict still comes from the next step.
6. **Wait.** Poll `muggle-remote-ios-run-get` about every 15 seconds until `isFinished`. If a run is still `queued` after 10 minutes, no simulator host is free: stop polling, report it as inconclusive with its `runId`, and tell the user they can check it later with `muggle-remote-ios-run-get`.
7. **Evidence.** For every finished run, read `muggle-remote-ios-run-steps-get` and keep each step's description, outcome and `screenshotUrl`.
8. **Report** each run with preflight's reason.

## PR walkthrough

iOS runs are not in the PR walkthrough. Each of its entries needs a cloud test case and a dashboard link, and an iOS run has neither. Report iOS results in the conversation, or in the acceptance-tester's Test Summary when dispatched by it, and tell the user the PR does not show them. A muggle-do cycle instead lists them in a plain table in the PR description. Never invent an id or a link to fit one in. When the change has a web target too, its web runs post as usual.

## Guardrails

- Never read, base64 or paste the build archive; the upload tool streams it from disk.
- Never put a secret value in a task or a tool argument; reference it by name.
- Never report a machinery status as a test failure, or a missing verdict as a pass.
- Never retry a run that ended `failed` as if it were flaky; a failed verdict is the app's result.
