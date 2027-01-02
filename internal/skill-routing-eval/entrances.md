# Skill entrances

The "entrance" of a skill is the surface where it becomes relevant and should be recommended: the user intents, phrasings, and contexts that route to it — and the sibling skills it must *not* steal from. This is the contract the router eval (`eval-set.json` + `router_eval.py`) measures each skill's `description` against.

Scope: the 23 skills that auto-trigger from natural language (now including `muggle-pr-followup` and `muggle-do`, both made model-invocable). The `m*` short aliases fire only on explicit `/command` typing and are out of scope. `muggle-works-npm-release` is maintainer-only (relocated to `internal/`) and excluded.

The hardest routing lives at the boundaries between siblings; each entrance below names the neighbor it is most often confused with and the discriminator.

## muggle
**Engage when:** the user types bare `muggle` / `/muggle`, or asks what Muggle commands/options exist ("what can muggle do", "muggle help", "muggle menu"). Pure router/menu.
**Boundary:** any *specific* intent (test, status, upgrade…) should route straight to that skill, not the menu. The menu is the fallback only when intent is absent or genuinely ambiguous.

## muggle-test
**Engage when:** the user wants to E2E-acceptance-test **their recent code changes** — "test my changes", "validate my work before I push", "did my changes break anything", "regression test what I just did", "test on staging/preview". Change-driven: detect diff → map to use cases → run locally or remotely → publish + PR summary.
**Boundary vs `muggle-test-feature-local`:** that one targets *one named feature/flow on localhost* ("test the signup flow"); `muggle-test` is *change-driven* over the whole diff. When the user anchors on "my changes / my work / before push" → `muggle-test`. When they anchor on a *specific flow* or *localhost* → feature-local.
**Boundary vs `muggle-pr-visual-walkthrough`:** running the tests → `muggle-test`; only *posting existing results* to a PR → walkthrough.
**iOS apps:** testing an iOS app, iPhone app or Xcode simulator build ("test my iOS app", "upload this .app and test sign-up") is `muggle-test` too, in its iOS mode; there is no separate iOS skill.

## muggle-test-feature-local
**Engage when:** the user wants a real-browser E2E test of a **specific feature or user flow on localhost / a dev server** — "test the checkout flow on localhost:3000", "verify the new signup form works", "click through the onboarding and check it works". Feature-anchored, local.
**Boundary vs `muggle-test`:** see above — named flow/localhost vs whole-diff/before-push. Also fires for generic "test/validate this UI behavior" even without the word *muggle* or *E2E*.
**Boundary vs `muggle-browser-task`:** verifying a flow *works* → feature-local; *performing* a real action (actually post the tweet, actually submit the form) → browser-task.

## muggle-browser-task
**Engage when:** the user wants to **perform an action on a website** via natural language — "log into X and post this", "fill out this form on the site", "click through this flow and submit" — not implement code, not assert correctness.
**Boundary vs `muggle-test-feature-local`:** browser-task *does the thing*; feature-local *tests that the thing works*. Intent to accomplish a task ≠ intent to validate.

## muggle-test-import
**Engage when:** the user wants to bring **existing tests or test artifacts INTO Muggle** — Playwright/Cypress specs, Gherkin `.feature` files, a test-plan doc, Notion export, or a mix of test files and a PRD. "import my playwright tests", "migrate from cypress", "track my specs in muggle".
**Boundary vs `muggle-prd-import`:** a PRD, product spec or requirements doc on its own → prd-import; existing tests, or tests and a PRD together → import, which hands the PRD to prd-import.
**Boundary vs `muggle-test-regenerate-missing`:** import = *new* cases from an outside source; regenerate-missing = *existing* cases in the project that lack a script. **Boundary vs `none`:** importing a library/package into code (`import lodash`) is not this.

## muggle-prd-import
**Engage when:** the user wants a **PRD, product spec or requirements document turned into Muggle use cases and test cases** — "import my PRD", "upload this spec to muggle", "turn this PRD into tests", "create muggle test cases from docs/checkout-prd.md", "seed the project from our requirements doc". It uploads each file, shows the use cases Muggle proposes, adds the ones the user picks, lets Muggle write their test cases in one batch, and reports them with links.
**Boundary vs `muggle-test-import`:** existing Playwright/Cypress/Gherkin tests, or tests and a PRD together → import; a requirements document alone → this skill.
**Boundary vs `muggle-do`:** "implement the feature in this spec and open a PR" builds code → muggle-do; this skill only turns the document into tests.
**Boundary vs `muggle-project-create`:** discovering flows from the live site → project-create.

## muggle-test-regenerate-missing
**Engage when:** the user wants to **bulk-fill scripts for test cases that lack one** across a project — "regenerate missing scripts", "fill the gaps in my test scripts", "generate scripts for every case without one", "rebuild stale DRAFT cases".
**Boundary vs `muggle-test-import`:** no external source — operates on cases already in the project. **Boundary vs `muggle-test`:** project-wide script catch-up, not change-driven test execution.

## muggle-test-prepare
**Engage when:** the user needs **local dev servers / sibling services up before testing** — "are my services running", "spin up the dev servers", "get my local env ready for tests", "make sure localhost is up before we test". Also engaged *by* other muggle skills when ports aren't listening.
**Boundary vs `muggle-test*`:** preparation/environment readiness, not the test run itself.

## muggle-pr-visual-walkthrough
**Engage when:** the user wants to **post/attach existing E2E results to a PR** — "post the test results to the PR", "add the visual walkthrough", "share the E2E screenshots on the PR", "put the pass/fail summary on the PR".
**Boundary vs `muggle-test`:** purely the *publish-to-PR* step; assumes a run already happened.

## muggle-feedback
**Engage when:** the user wants to **flag what went wrong with a generated test/script or run** — "step 3 clicked the wrong button", "the test was wrong", "the summary is incorrect", "give feedback on this run", or pastes a Muggle dashboard URL to critique. Also view/delete prior feedback.
**Boundary vs `muggle-test`:** feedback is *after* a run, about quality; not a request to run anything.

## muggle-preferences
**Engage when:** the user wants to **view/set/reset Muggle config** — "show my muggle settings", "set autoLogin to always", "change muggle preference", "muggle config", "reset muggle preferences".
**Boundary vs `none`:** general tool config (prettier, eslint, git config) is not this — must be *Muggle* preferences.

## muggle-model-source
**Engage when:** the user asks which model Muggle runs on or wants to change who supplies it — "which model does muggle use", "use my claude subscription for muggle", "point muggle at my ollama", "use my own anthropic key for muggle runs", "run muggle on a local llm", "switch muggle's model source".
**Boundary vs `muggle-preferences`:** any other Muggle setting (autoRebase, autoLogin, the full configure flow) is preferences; the model source is this skill.
**Boundary vs `muggle-login`:** signing in or switching the Muggle account is login, not the model source.
**Boundary vs `muggle-local-setup`:** installing Ollama and a model from nothing, or putting Claude Code on a local model too, is local setup; pointing Muggle at an endpoint that already serves a model is this skill.
**Boundary vs `none`:** the model settings of the user's own app and buying Muggle credit are not this skill.

## muggle-local-setup
**Engage when:** the user wants this machine **set up to run on a local model end to end** — "set muggle up to run on a local model from scratch", "set up a local model for claude code and muggle", "install ollama and run my tests on my GPU", "make claude code and muggle use my 5090", "muggle local setup".
**Boundary vs `muggle-model-source`:** switching who supplies the model, or pointing Muggle at an endpoint that already serves one, is model-source; installing Ollama, pulling the model and setting up both Claude Code and Studio is this skill.
**Boundary vs `muggle-login`:** this skill signs in when it has to, as one of its steps; a request only to sign in is login.
**Boundary vs `none`:** installing a model for the user's own app, or configuring Claude Code's own settings, is not this skill.

## muggle-status
**Engage when:** the user wants a **health check of the Muggle install** — "muggle status", "is muggle healthy", "check MCP health", "is my auth still valid", "muggle isn't connecting, is it set up right".
**Boundary vs `muggle-repair`:** status *diagnoses/reports*; repair *fixes*. "Is it broken?" → status; "fix it" → repair. Ambiguous "muggle's acting up" leans status first (diagnose before fix).

## muggle-repair
**Engage when:** the user wants to **fix a broken Muggle install** — "muggle repair", "fix my muggle setup", "muggle MCP won't load, repair it", "reinstall/repair the muggle tooling".
**Boundary vs `muggle-status`:** explicit fix intent. **Boundary vs `none`:** fixing the user's *app* build is not this.

## muggle-upgrade
**Engage when:** the user wants to **update Muggle to the latest version** — "muggle upgrade", "update muggle", "get the latest muggle".
**Boundary vs `none`:** upgrading the user's npm deps / other tooling is not this.

## muggle-register
**Engage when:** the user wants a **Muggle AI account of their own** and has none — "create a muggle account", "sign up for muggle", "I don't have a muggle account yet", "muggle register".
**Boundary vs `muggle-status`:** status reports on an existing login; register creates the account. "Is my login valid?" → status.
**Boundary vs `muggle-login`:** login signs in to an account that exists; register creates one.
**Boundary vs `muggle-browser-task`:** creating an account on the user's own app or another site is a browser task; the account here is Muggle's.

## muggle-project-create
**Engage when:** the user wants a **Muggle Test project started for a site** — "set up Muggle for my site", "create a Muggle project for https://shop.example.com", "start a new project for my app", "scan my site and find what to test", "onboard my web app to Muggle". It creates or reuses the project for the address, scans the live site, approves the core flows and points the repo at the project.
**Boundary vs `muggle-test-feature-local`:** testing one named flow on localhost → feature-local; standing up the project and its flows → this skill.
**Boundary vs `muggle-test-import` and `muggle-prd-import`:** turning existing Playwright/Cypress tests into Muggle tests → import, a PRD → prd-import; discovering flows from the live site → this skill.
**Boundary vs `muggle-browser-task`:** creating a project, record or account *on the user's own site* is a browser task; the project here is Muggle's.
**Boundary vs `muggle-test`:** testing recent changes → `muggle-test`, which picks an existing project; a request about *creating* the project routes here.

## muggle-pr-followup
**Engage when:** the user wants **ongoing follow-up on a PR's review thread** — "watch my PR for review comments and address them", "keep an eye on PR #123 and respond to reviews as they come in", "follow up on my PR's reviews", "babysit this PR's review thread". It polls the PR for newly submitted reviews and hands them to `muggle-do`. Also: no args → auto-track every PR pushed this session; a PR URL → bootstrap a watcher on that PR.
**Boundary vs `muggle-do`:** the watcher only polls + dispatches; the classify/edit/reply/E2E work is `muggle-do`. **Boundary vs `muggle-pr-visual-walkthrough`:** watching a PR for incoming reviews ≠ posting test results to a PR. **Boundary vs `none`:** a one-off "review this PR" or "merge my PR" is not a standing watcher.
**Known limitation (accepted):** this skill competes with the platform's built-in `loop` skill, whose own examples ("poll for status", "keep running /babysit-prs") claim the "watch/poll/monitor a PR" phrasings. In the expanded eval it routed 6/24 — `loop` wins most of those head-to-head, and description tuning across two rewrites couldn't beat it (0→6→5). This is accepted: `loop` is a reasonable first hop that can itself run this skill, and explicit `/muggle:muggle-pr-followup` always works. Routing here is best-effort, not guaranteed.

## muggle-do
**Engage when:** the user wants something **built, implemented, added, or fixed and carried to an opened PR** — "implement rate limiting and raise a PR", "build the CSV export and put up a PR", "take this ticket and run with it, ping me when the PR is up", "fix this bug and open a pr", "muggle do …". It writes the code, runs unit and real-browser tests, opens the PR with the walkthrough, and hands it to the watcher. Also the internal `address-reviews` directive the watcher dispatches.
**Boundary vs `muggle-test`:** validating changes that already exist ("make sure my branch didn't break anything before I open the PR") → `muggle-test`; muggle-do is the one that writes the change. **Boundary vs `muggle-pr-followup`:** watching a PR's incoming reviews → the watcher, which dispatches muggle-do once per review wave. **Boundary vs `none`:** a code edit with no PR in the ask is ordinary coding, not this pipeline.

## muggle-init
**Engage when:** the user asks to run Muggle's onboarding walkthrough — "muggle init", "run the muggle onboarding", "take me through the first-run questions".
**Boundary vs `muggle-preferences`:** changing one saved setting → preferences; the whole first-run walkthrough → init.
**Boundary vs `muggle`:** "what can muggle do" is the menu; init saves answers.

## muggle-ci-install
**Engage when:** the user wants the Muggle walkthrough check in a repository's CI — "muggle ci-install", "require Muggle E2E in CI", "add the muggle check to GitHub Actions".
**Boundary:** a generic workflow that runs the project's own tests is not Muggle's; `autoInstallCiWorkflow` as a setting → `muggle-preferences`.

## muggle-login
**Engage when:** the user wants to sign in to Muggle or switch Muggle accounts — "muggle login", "re-authenticate muggle", "switch my muggle account".
**Boundary vs `muggle-browser-task`:** logging into another site to act there is a browser task.
**Boundary vs `muggle-status`:** asking whether the login is valid is status.

## muggle-logout
**Engage when:** the user wants to sign out of Muggle or clear its stored credentials — "muggle logout", "clear my muggle credentials".
**Boundary:** logout logic in the user's own app is not Muggle's.

## muggle-run-view
**Engage when:** the user wants to see what a local Muggle run did — "muggle run-view", "show my last local run", "view the frames from that run".
**Boundary:** a CI run, or a run on the dashboard, is not a local run.

## muggle-board
**Engage when:** the user wants to see where all their agent sessions' tasks stand, or record a task's milestone — "muggle board", "where do all my sessions stand", "which of my tasks need me", "mark the backfill done on the board".
**Boundary vs `muggle-status`:** the health of the Muggle install is status; the state of the user's own tasks is the board.

## muggle-cleanup
**Engage when:** the user wants old Muggle runner versions or obsolete skills removed — "muggle cleanup", "free disk space from old muggle versions".
**Boundary:** cleanup after a merged PR and clearing project caches are not Muggle version cleanup.

## muggle-billing
**Engage when:** the user wants to see a Muggle wallet, buy tokens, or set up, change or turn off auto top-up, for themselves or an organization — "top up my muggle wallet", "how many tokens do I have left", "turn on auto top-up", "I'm out of muggle tokens".
**Boundary vs `muggle-bug-report`:** a charge that failed or a billing page that errors is a bug in Muggle; buying, reading the balance and auto top-up are this skill.
**Boundary vs `muggle-model-source`:** switching runs from Muggle AI credit to another model source is model-source; buying more credit is this skill.
**Boundary vs `none`:** a run that failed for another reason, and billing in the user's own app (a Stripe integration, a checkout page), are not this skill.

## Maintainer-only skills

`muggle-works-npm-release` (cutting a `@muggleai/works` npm release) is maintainer-only, relocated to `internal/` (PR #217) — not a customer-facing routing target.

## none (negative class)
Queries that share vocabulary with the above but must **not** route to any muggle skill: unit tests (jest/vitest), debugging a flaky CI test, reviewing a PR, importing a code library, upgrading app dependencies, configuring unrelated tools, checking infra/k8s health, fixing the app build, writing product release notes. These guard against keyword over-triggering.
