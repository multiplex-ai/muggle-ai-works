# Configure (interactive picker)

Use whenever the user wants to change preferences without naming a specific key. Drives selections through the question tool so they toggle with the keyboard instead of typing key names.

## Step 1 — show current state

Print the preference table per `ops/list.md` so the user sees what's set today.

## Step 2 — usage instructions

Print verbatim before calling the question tool:

```
How to use this picker:
  ↑/↓        move between options
  space      toggle a preference (selected = set to `always`)
  tab        move to the next question
  enter      confirm

Anything you don't toggle keeps its current value. After this picker
you can tell me which (if any) should instead be set to `never`.
```

## Step 3 — call the question tool

For each option: label = key name, description = first paragraph of `preference-gates/<key>.md`. Multi-select question text = `Which of these should auto-proceed (set to "always")?`; selected = `always`.

- `multiSelect: true`, `header: "Auth & session"` — `autoLogin`, `autoSelectProject`, `checkForUpdates`, `verboseOutput`
- `multiSelect: true`, `header: "Test setup"` — `autoSelectLocalHost`, `autoDetectChanges`, `autoReuseValidationContext`, `reusePreparePlan`
- `multiSelect: true`, `header: "Test run"` — `showElectronBrowser`, `openTestResultsAfterRun`
- `multiSelect: true`, `header: "Suggestions"` — `suggestRelatedUseCases`, `suggestRelatedTestCases`
- `multiSelect: true`, `header: "PR"` — these four options use the label and description below instead of the key name and gate paragraph, and each maps back to its key in Step 4:
  - `Open the PR for me` (`autoCreatePR`) — `When muggle-do finishes its commits, or a test run needs a PR to post results to, push the branch and open the pull request without asking.`
  - `Post test results to the PR` (`postPRVisualWalkthrough`) — `After E2E tests finish, comment on the PR with each test's pass or fail result, its step-by-step screenshots and a link to the run on the dashboard.`
  - `Watch the PR for reviews` (`autoWatchPR`) — `Once a PR is open, check it for new reviews in the background and hand each one to muggle-do, which pushes the fixes and replies to the reviewer.`
  - `Send build requests to muggle-do` (`autoRouteBuildToMuggleDo`) — `When you ask to build, implement or fix something, run it through muggle-do: code, unit tests, a PR, real-browser E2E tests and a review watcher.`
- `multiSelect: true`, `header: "Branch hygiene"` — `autoUseWorktree`, `autoRebase`, `autoCleanup`, `autoResolveConflicts`
- `multiSelect: false`, `header: "CI check"` — `autoInstallCiWorkflow`. Options: `Always — add it to every repo Muggle works in` (`always`), `Ask in each repo` (`ask` — default), `Never` (`never`).
- `multiSelect: false`, `header: "Muggle Watch"` — `autoInstallWatchService`. Options: `Always — install it now and refresh it on every upgrade` (`always`), `Ask me later` (`ask` — default), `Never` (`never`).
- `multiSelect: false`, `header: "Taste profile"` — `tasteProfileUpload`. Options: `Always — upload it whenever it is rebuilt` (`always`), `Ask me each time` (`ask` — default), `Never — keep it on this machine` (`never`).
- `multiSelect: false`, `header: "Chat capture"` — `tasteChatCapture`. Options: `Always — capture my choices` (`always`; needs Muggle Watch, uploads nothing from chat unless `tasteChatUpload` is `always`), `Not now` (`ask` — default), `Never — leave my chat unread` (`never`).
- `multiSelect: false`, `header: "Chat upload"` — `tasteChatUpload`. Options: `Always — upload chat-derived taste with my profile` (`always`; same screen, way-of-working taste stays local), `Not now` (`ask` — default), `Never — keep it on this machine` (`never`).
- `multiSelect: false`, `header: "Review comments"` — `tasteReviewCollection`. Options: `Always — collect my review comments` (`always`; needs Muggle Watch and `gh` or `glab`, your own words only), `Not now` (`ask` — default), `Never — leave my reviews unread` (`never`).
- `multiSelect: false`, `header: "E2E acceptance"` — `autoE2ETest`. Options: `Always run Stage 6 at the end` (`always` — default), `Ask each cycle` (`ask`). No `never` option.
- `multiSelect: false`, `header: "Default mode"` — `defaultExecutionMode`. Options: `Local — run on my computer` (`local`), `Remote — run in the Muggle Test cloud` (`remote`), `Ask each time` (don't change).
- `multiSelect: false`, `header: "Background"` — `autoRunInBackground`. Options: `Always — run in the background` (`always`), `Ask me each run` (`ask` — default), `Never — run in the session` (`never`).
- `multiSelect: false`, `header: "Questions"` — `frontloadQuestions`. Options: `All up front — then run unattended` (`always` — default), `As each one comes up` (`never`). No `ask` option.
- `multiSelect: false`, `header: "Chat questions"` — `chatQuestions`. Options: `Ask — questions and permission prompts reach me` (`ask` — default), `Never — during Muggle work, take defaults and approve permission prompts` (`never`). No `always` option.
- `multiSelect: false`, `header: "Decision channel"` — `decisionChannel`. Options: `Document — write decisions into a document` (`document` — default), `Chat — ask decisions in the session` (`chat`).
- `multiSelect: false`, `header: "Decision document"` — `decisionDocument`. Options: `Auto — the spec document when the change has one, else the PR` (`auto` — default), `Spec — the spec document, else the PR, noted` (`spec`), `PR — always the pull request` (`pr`).
- `multiSelect: false`, `header: "PR watcher"` — `watcherLifetime`. Question: `How long should a PR watcher keep checking for reviews?` Options: `Retire after 1 day` (`1d`; description `The watcher stops checking one day after it starts; reviews after that wait for you.`), `Retire after 7 days` (`7d` — default; description `The watcher stops checking a week after it starts, which covers most review cycles.`), `Never retire` (`never`; description `The watcher checks until the PR is merged or closed; one left behind by a closed session keeps running until the machine restarts.`).
- `multiSelect: false`, `header: "Rebase budget"` — `maxCatchUpRebases`. Question: `How many times may a PR watcher rebase one PR onto a moving base branch before it stops and tells you?` Options: `Stop after 20 rebases` (`20` — default; description `Enough for a busy base branch; a PR rebased 20 times is not converging and comes back to you.`), `Stop after 10` (`10`; description `Hands a PR back sooner when its base branch keeps moving.`), `Stop after 50` (`50`; description `For a base branch that takes many merges a day.`), `Never stop` (`never`; description `Rebases the PR for as long as it stays open, rerunning CI each time.`).

The question tool accepts up to 4 questions per call — split across calls.

## Step 4 — apply selections

For each toggled key (multi-select questions): `muggle-local-preferences-set` with `value: "always"`. For `defaultExecutionMode`: only set if user picked Local/Remote (skip "Ask each time").

## Step 5 — `never` follow-up

Ask: `Want any of these set to "never" (auto-skip without asking)? Name them, e.g. "never on showElectronBrowser", or say "no".`. For named keys, call `muggle-local-preferences-set` with `value: "never"`.

## Step 6 — confirm

One-liner summary: `Set autoLogin=always, openTestResultsAfterRun=always.`
