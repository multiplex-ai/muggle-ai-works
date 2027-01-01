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
- `multiSelect: true`, `header: "PR"` — `postPRVisualWalkthrough`, `autoCreatePR`, `autoWatchPR`, `autoRouteBuildToMuggleDo`
- `multiSelect: true`, `header: "Branch hygiene"` — `autoUseWorktree`, `autoRebase`, `autoCleanup`, `autoResolveConflicts`
- `multiSelect: true`, `header: "Watch sessions"` — `watchRestoreSessions`, `watchRelinkRemoteControl`, `watchAlignTitles`
- `multiSelect: true`, `header: "Watch work"` — `watchArmPullRequests`, `watchRestartReapedWork`, `watchNudgeSessions`, `watchMonitorLocalE2e`. Each Muggle Watch capability is one thing the service does on its own; only `always` turns it on.
- `multiSelect: false`, `header: "CI check"` — `autoInstallCiWorkflow`. Options: `Always — add it to every repo Muggle works in` (`always`), `Ask in each repo` (`ask` — default), `Never` (`never`).
- `multiSelect: false`, `header: "Muggle Watch"` — `autoInstallWatchService`. Options: `Always — install it now and refresh it on every upgrade` (`always`), `Ask me later` (`ask` — default), `Never` (`never`).
- `multiSelect: false`, `header: "Taste profile"` — `tasteProfileUpload`. Options: `Always — upload it whenever it is rebuilt` (`always`), `Ask me each time` (`ask` — default), `Never — keep it on this machine` (`never`).
- `multiSelect: false`, `header: "Chat capture"` — `tasteChatCapture`. Options: `Always — capture my choices` (`always`; needs Muggle Watch, uploads nothing from chat unless `tasteChatUpload` is `always`), `Not now` (`ask` — default), `Never — leave my chat unread` (`never`).
- `multiSelect: false`, `header: "Chat upload"` — `tasteChatUpload`. Options: `Always — upload chat-derived taste with my profile` (`always`; same screen, way-of-working taste stays local), `Not now` (`ask` — default), `Never — keep it on this machine` (`never`).
- `multiSelect: false`, `header: "Review comments"` — `tasteReviewCollection`. Options: `Always — collect my review comments` (`always`; needs Muggle Watch and `gh` or `glab`, your own words only), `Not now` (`ask` — default), `Never — leave my reviews unread` (`never`).
- `multiSelect: false`, `header: "E2E acceptance"` — `autoE2ETest`. Options: `Always run Stage 6 at the end` (`always` — default), `Ask each cycle` (`ask`). No `never` option.
- `multiSelect: false`, `header: "Default mode"` — `defaultExecutionMode`. Options: `Local — run on my computer` (`local`), `Remote — run in the Muggle Test cloud` (`remote`), `Ask each time` (don't change).
- `multiSelect: false`, `header: "Background"` — `autoRunInBackground`. Options: `Always — run in the background` (`always`), `Ask me each run` (`ask` — default), `Never — run in the session` (`never`).
- `multiSelect: false`, `header: "Build after design"` — `autoBuildAfterDesign`. Options: `Always — start the build when a design merges` (`always` — default), `Ask me on the merged PR` (`ask`), `Never — only suggest it` (`never`).
- `multiSelect: false`, `header: "Questions"` — `frontloadQuestions`. Options: `All up front — then run unattended` (`always` — default), `As each one comes up` (`never`). No `ask` option.
- `multiSelect: false`, `header: "Chat questions"` — `chatQuestions`. Options: `Ask — questions and permission prompts reach me` (`ask` — default), `Never — during Muggle work, take defaults and approve permission prompts` (`never`). No `always` option.
- `multiSelect: false`, `header: "Decision channel"` — `decisionChannel`. Options: `Document — write decisions into a document` (`document` — default), `Chat — ask decisions in the session` (`chat`).
- `multiSelect: false`, `header: "Decision document"` — `decisionDocument`. Options: `Auto — the spec document when the change has one, else the PR` (`auto` — default), `Spec — the spec document, else the PR, noted` (`spec`), `PR — always the pull request` (`pr`), `Ticket — the Linear issue, else the PR, noted` (`ticket`).
- `multiSelect: false`, `header: "PR watcher"` — `watcherLifetime`. Options: `Retire after 1 day` (`1d`), `Retire after 7 days` (`7d` — default), `Never retire` (`never`).
- `multiSelect: false`, `header: "Rebase budget"` — `maxCatchUpRebases`. Options: `Stop after 20 rebases` (`20` — default), `Stop after 10` (`10`), `Stop after 50` (`50`), `Never stop` (`never`).

The question tool accepts up to 4 questions per call — split across calls.

## Step 4 — apply selections

For each toggled key (multi-select questions): `muggle-local-preferences-set` with `value: "always"`. For `defaultExecutionMode`: only set if user picked Local/Remote (skip "Ask each time").

## Step 5 — `never` follow-up

Ask: `Want any of these set to "never" (auto-skip without asking)? Name them, e.g. "never on showElectronBrowser", or say "no".`. For named keys, call `muggle-local-preferences-set` with `value: "never"`.

## Step 6 — confirm

One-liner summary: `Set autoLogin=always, openTestResultsAfterRun=always.`
