/**
 * Constants for the user preferences system.
 */

import {
  PreferenceKey,
  PreferenceValue,
  type IPreferences,
  type IPreferenceSchemaEntry,
} from "./preferences-types.js";

/** Preferences file name. */
export const PREFERENCES_FILE_NAME = "preferences.json";

/** Repo-local directory holding the legacy per-project preferences file, read only to migrate it. */
export const PREFERENCES_PROJECT_DIR_NAME = ".muggle-ai";

/** Current schema version. */
export const PREFERENCES_VERSION = 1;

/**
 * Default preferences — max automation out of the box. Every knob defaults
 * to its proceed-without-asking value. Deliberate exceptions:
 * `showElectronBrowser` stays visible so a new user sees their first run,
 * `verboseOutput` stays quiet (it's UX noise, not automation), and
 * `autoInstallCiWorkflow` asks — it writes a file into the user's repository,
 * and a default is not consent to do that. `autoInstallWatchService` asks for
 * the same reason: it schedules an OS job that restarts idle sessions.
 * `tasteProfileUpload` asks because it sends a summary of the user's taste, with
 * short excerpts of their own feedback as evidence, off the machine, which needs
 * the user's own opt-in. `tasteChatCapture` asks because it reads what the user
 * types to their coding agent, `tasteChatUpload` because it sends taste
 * distilled from that chat off the machine, and `tasteReviewCollection` because
 * it reads pull requests through the user's own code host sign-in.
 * `defaultExecutionMode` resolves to `local` rather than re-prompting.
 * `autoRunInBackground` asks: a background agent frees the session but sees only
 * its brief, not the conversation, so each run offers the trade instead of
 * making it; a run that cannot ask keeps the work in the session.
 * `autoBuildAfterDesign` starts the build: merging a design spec is the user's
 * approval of it, so asking again only stalls the work the merge approved.
 * `chatQuestions` stays `ask` because `never` also answers the host's permission
 * prompts, which only the user's own choice may switch on.
 * `decisionChannel` defaults to `document` and `decisionDocument` to `auto`: a
 * decision written into the change's own document survives the session that
 * posted it, while a chat question needs someone present to answer.
 * The Muggle Watch capabilities ask, and the watch reads `ask` as off: each one
 * restarts or wakes sessions, or arms watches, on its own, which needs the
 * user's opt-in. `watchRelinkRemoteControl` is the exception: the watch kept
 * sessions on Remote Control before it had a switch, so it stays on.
 */
export const DEFAULT_PREFERENCES: IPreferences = {
  [PreferenceKey.AutoLogin]: PreferenceValue.Always,
  [PreferenceKey.AutoSelectProject]: PreferenceValue.Always,
  [PreferenceKey.AutoSelectLocalHost]: PreferenceValue.Always,
  [PreferenceKey.ShowElectronBrowser]: PreferenceValue.Always,
  [PreferenceKey.OpenTestResultsAfterRun]: PreferenceValue.Always,
  [PreferenceKey.DefaultExecutionMode]: PreferenceValue.Local,
  [PreferenceKey.SuggestRelatedUseCases]: PreferenceValue.Always,
  [PreferenceKey.SuggestRelatedTestCases]: PreferenceValue.Always,
  [PreferenceKey.AutoDetectChanges]: PreferenceValue.Always,
  [PreferenceKey.PostPRVisualWalkthrough]: PreferenceValue.Always,
  [PreferenceKey.AutoCreatePR]: PreferenceValue.Always,
  [PreferenceKey.CheckForUpdates]: PreferenceValue.Always,
  [PreferenceKey.VerboseOutput]: PreferenceValue.Never,
  [PreferenceKey.AutoUseWorktree]: PreferenceValue.Always,
  [PreferenceKey.AutoRebase]: PreferenceValue.Always,
  [PreferenceKey.AutoCleanup]: PreferenceValue.Always,
  [PreferenceKey.AutoE2ETest]: PreferenceValue.Always,
  [PreferenceKey.AutoResolveConflicts]: PreferenceValue.Always,
  [PreferenceKey.AutoReuseValidationContext]: PreferenceValue.Always,
  [PreferenceKey.AutoRouteBuildToMuggleDo]: PreferenceValue.Always,
  [PreferenceKey.AutoWatchPR]: PreferenceValue.Always,
  [PreferenceKey.AutoInstallCiWorkflow]: PreferenceValue.Ask,
  [PreferenceKey.AutoInstallWatchService]: PreferenceValue.Ask,
  [PreferenceKey.ReusePreparePlan]: PreferenceValue.Always,
  [PreferenceKey.FrontloadQuestions]: PreferenceValue.Always,
  [PreferenceKey.ChatQuestions]: PreferenceValue.Ask,
  [PreferenceKey.DecisionChannel]: PreferenceValue.Document,
  [PreferenceKey.DecisionDocument]: PreferenceValue.Auto,
  [PreferenceKey.TasteProfileUpload]: PreferenceValue.Ask,
  [PreferenceKey.TasteChatCapture]: PreferenceValue.Ask,
  [PreferenceKey.TasteChatUpload]: PreferenceValue.Ask,
  [PreferenceKey.TasteReviewCollection]: PreferenceValue.Ask,
  [PreferenceKey.AutoRunInBackground]: PreferenceValue.Ask,
  [PreferenceKey.AutoBuildAfterDesign]: PreferenceValue.Always,
  [PreferenceKey.WatchRestoreSessions]: PreferenceValue.Ask,
  [PreferenceKey.WatchRelinkRemoteControl]: PreferenceValue.Always,
  [PreferenceKey.WatchAlignTitles]: PreferenceValue.Ask,
  [PreferenceKey.WatchArmPullRequests]: PreferenceValue.Ask,
  [PreferenceKey.WatchRestartReapedWork]: PreferenceValue.Ask,
  [PreferenceKey.WatchNudgeSessions]: PreferenceValue.Ask,
  [PreferenceKey.WatchMonitorLocalE2e]: PreferenceValue.Ask,
  [PreferenceKey.WatcherLifetime]: PreferenceValue.SevenDays,
  [PreferenceKey.MaxCatchUpRebases]: PreferenceValue.TwentyRebases,
};

const ALWAYS_ASK_NEVER = [
  PreferenceValue.Always,
  PreferenceValue.Ask,
  PreferenceValue.Never,
] as const;

// "Ask whether to ask up front" has no meaning, so frontloadQuestions offers no `ask`.
const ALWAYS_NEVER = [
  PreferenceValue.Always,
  PreferenceValue.Never,
] as const;

// "Always ask in chat" is what `ask` already means, so chatQuestions offers no `always`.
const ASK_NEVER = [
  PreferenceValue.Ask,
  PreferenceValue.Never,
] as const;

const DECISION_CHANNELS = [
  PreferenceValue.Chat,
  PreferenceValue.Document,
] as const;

const DECISION_DOCUMENTS = [
  PreferenceValue.Auto,
  PreferenceValue.Spec,
  PreferenceValue.Pr,
  PreferenceValue.Ticket,
] as const;

const ALWAYS_ASK = [
  PreferenceValue.Always,
  PreferenceValue.Ask,
] as const;

const LOCAL_REMOTE_ASK = [
  PreferenceValue.Local,
  PreferenceValue.Remote,
  PreferenceValue.Ask,
] as const;

const WATCHER_LIFETIMES = [
  PreferenceValue.OneDay,
  PreferenceValue.SevenDays,
  PreferenceValue.Never,
] as const;

const CATCH_UP_REBASE_BUDGETS = [
  PreferenceValue.TenRebases,
  PreferenceValue.TwentyRebases,
  PreferenceValue.FiftyRebases,
  PreferenceValue.Never,
] as const;

/**
 * Per-key allowed values. Most preferences accept `always`/`ask`/`never`.
 * `defaultExecutionMode` is the exception: it accepts `local`/`remote`/`ask`
 * because "always" / "never" don't meaningfully describe a binary mode choice.
 */
export const PREFERENCE_ALLOWED_VALUES: Record<PreferenceKey, readonly PreferenceValue[]> = {
  [PreferenceKey.AutoLogin]: ALWAYS_ASK_NEVER,
  [PreferenceKey.AutoSelectProject]: ALWAYS_ASK_NEVER,
  [PreferenceKey.AutoSelectLocalHost]: ALWAYS_ASK_NEVER,
  [PreferenceKey.ShowElectronBrowser]: ALWAYS_ASK_NEVER,
  [PreferenceKey.OpenTestResultsAfterRun]: ALWAYS_ASK_NEVER,
  [PreferenceKey.DefaultExecutionMode]: LOCAL_REMOTE_ASK,
  [PreferenceKey.SuggestRelatedUseCases]: ALWAYS_ASK_NEVER,
  [PreferenceKey.SuggestRelatedTestCases]: ALWAYS_ASK_NEVER,
  [PreferenceKey.AutoDetectChanges]: ALWAYS_ASK_NEVER,
  [PreferenceKey.PostPRVisualWalkthrough]: ALWAYS_ASK_NEVER,
  [PreferenceKey.AutoCreatePR]: ALWAYS_ASK_NEVER,
  [PreferenceKey.CheckForUpdates]: ALWAYS_ASK_NEVER,
  [PreferenceKey.VerboseOutput]: ALWAYS_ASK_NEVER,
  [PreferenceKey.AutoUseWorktree]: ALWAYS_ASK_NEVER,
  [PreferenceKey.AutoRebase]: ALWAYS_ASK_NEVER,
  [PreferenceKey.AutoCleanup]: ALWAYS_ASK_NEVER,
  [PreferenceKey.AutoE2ETest]: ALWAYS_ASK,
  [PreferenceKey.AutoResolveConflicts]: ALWAYS_ASK_NEVER,
  [PreferenceKey.AutoReuseValidationContext]: ALWAYS_ASK_NEVER,
  [PreferenceKey.AutoRouteBuildToMuggleDo]: ALWAYS_ASK_NEVER,
  [PreferenceKey.AutoWatchPR]: ALWAYS_ASK_NEVER,
  [PreferenceKey.AutoInstallCiWorkflow]: ALWAYS_ASK_NEVER,
  [PreferenceKey.AutoInstallWatchService]: ALWAYS_ASK_NEVER,
  [PreferenceKey.ReusePreparePlan]: ALWAYS_ASK_NEVER,
  [PreferenceKey.FrontloadQuestions]: ALWAYS_NEVER,
  [PreferenceKey.ChatQuestions]: ASK_NEVER,
  [PreferenceKey.DecisionChannel]: DECISION_CHANNELS,
  [PreferenceKey.DecisionDocument]: DECISION_DOCUMENTS,
  [PreferenceKey.TasteProfileUpload]: ALWAYS_ASK_NEVER,
  [PreferenceKey.TasteChatCapture]: ALWAYS_ASK_NEVER,
  [PreferenceKey.TasteChatUpload]: ALWAYS_ASK_NEVER,
  [PreferenceKey.TasteReviewCollection]: ALWAYS_ASK_NEVER,
  [PreferenceKey.AutoRunInBackground]: ALWAYS_ASK_NEVER,
  [PreferenceKey.AutoBuildAfterDesign]: ALWAYS_ASK_NEVER,
  [PreferenceKey.WatchRestoreSessions]: ALWAYS_ASK_NEVER,
  [PreferenceKey.WatchRelinkRemoteControl]: ALWAYS_ASK_NEVER,
  [PreferenceKey.WatchAlignTitles]: ALWAYS_ASK_NEVER,
  [PreferenceKey.WatchArmPullRequests]: ALWAYS_ASK_NEVER,
  [PreferenceKey.WatchRestartReapedWork]: ALWAYS_ASK_NEVER,
  [PreferenceKey.WatchNudgeSessions]: ALWAYS_ASK_NEVER,
  [PreferenceKey.WatchMonitorLocalE2e]: ALWAYS_ASK_NEVER,
  [PreferenceKey.WatcherLifetime]: WATCHER_LIFETIMES,
  [PreferenceKey.MaxCatchUpRebases]: CATCH_UP_REBASE_BUDGETS,
};

/** Human-readable schema for each preference — used in setup wizard and validation. */
export const PREFERENCES_SCHEMA: Record<PreferenceKey, IPreferenceSchemaEntry> = {
  [PreferenceKey.AutoLogin]: {
    description: "When a tool requires auth and saved credentials exist, reuse them without prompting",
  },
  [PreferenceKey.AutoSelectProject]: {
    description: "When a skill needs a Muggle Test project and one was used previously in this repo, reuse it without prompting",
  },
  [PreferenceKey.AutoSelectLocalHost]: {
    description: "When running local tests, reuse the dev server URL from the previous run in this repo without prompting",
  },
  [PreferenceKey.ShowElectronBrowser]: {
    description: "When running local E2E tests, show the Electron browser window",
  },
  [PreferenceKey.OpenTestResultsAfterRun]: {
    description: "After a local E2E test run completes, open the per-run results page on Muggle Test dashboard",
  },
  [PreferenceKey.DefaultExecutionMode]: {
    description: "When a skill supports both local and remote test execution, which to default to",
  },
  [PreferenceKey.SuggestRelatedUseCases]: {
    description: "After creating or running a use case, suggest related use cases to add",
  },
  [PreferenceKey.SuggestRelatedTestCases]: {
    description: "After creating or running a test case, suggest related test cases to add",
  },
  [PreferenceKey.AutoDetectChanges]: {
    description: "When running muggle-test, scan local git changes and map to affected test cases",
  },
  [PreferenceKey.PostPRVisualWalkthrough]: {
    description: "After test results are available, post visual walkthrough comment with screenshots to the PR",
  },
  [PreferenceKey.AutoCreatePR]: {
    description: "At the end of the muggle-do dev cycle (or when a test needs an open PR to post results to), push the branch and open a PR without prompting",
  },
  [PreferenceKey.CheckForUpdates]: {
    description: "Check daily for a newer Muggle Test version on the installed release lane, and remind at session start and on every skill call",
  },
  [PreferenceKey.VerboseOutput]: {
    description: "Show detailed progress logs during skill and tool execution",
  },
  [PreferenceKey.AutoUseWorktree]: {
    description: "When starting non-trivial development work, create a git worktree to isolate the change from the current checkout",
  },
  [PreferenceKey.AutoRebase]: {
    description: "Before running dev servers or E2E tests on a branch behind origin, rebase onto the default branch first",
  },
  [PreferenceKey.AutoCleanup]: {
    description: "After a PR is merged, automatically run the cleanup sequence: remove worktree, delete branches, clear local artifacts, prune [gone] branches",
  },
  [PreferenceKey.AutoE2ETest]: {
    description: "Run Stage 6 (E2E acceptance) at the end of every /muggle-do cycle (default always — running E2E is the point of muggle-do; never is not an option)",
  },
  [PreferenceKey.AutoResolveConflicts]: {
    description: "When a rebase onto the default branch hits conflicts, resolve them autonomously behind a verify-or-rollback gate instead of aborting and escalating",
  },
  [PreferenceKey.AutoReuseValidationContext]: {
    description: "When a prior session left an E2E validation context for this working tree, reuse it instead of re-asking the validation questions",
  },
  [PreferenceKey.AutoRouteBuildToMuggleDo]: {
    description: "When a prompt looks like a build/implement/fix request, route it through the /muggle-do pipeline (requirements → build → impact → tests → PR → E2E → watcher)",
  },
  [PreferenceKey.AutoWatchPR]: {
    description: "After a test run opens a PR, start a muggle-pr-followup watcher that polls for new reviews and hands them to /muggle-do",
  },
  [PreferenceKey.AutoInstallCiWorkflow]: {
    description: "When muggle init runs in a repository, or /muggle-do opens a PR in one, that lacks .github/workflows/muggle-walkthrough.yml, add it — the CI check that fails a PR whose E2E walkthrough is missing or reports a failed or inconclusive test case",
  },
  [PreferenceKey.AutoInstallWatchService]: {
    description: "When muggle works installs or upgrades, schedule or refresh the Muggle Watch job (Task Scheduler, launchd, a systemd user timer or cron) — it tracks sessions and PR watchers, resumes the owner of a dead watcher, and brings idle sessions onto the installed build",
  },
  [PreferenceKey.ReusePreparePlan]: {
    description: "Reuse the saved prepare plan for this stack (skip discovery, jump to check-running + smoke-test) instead of rediscovering from scratch",
  },
  [PreferenceKey.FrontloadQuestions]: {
    description: "Ask every question a run can foresee in one batch before its first long-running step; after that, take a best-effort default for anything new and list it in the final report instead of blocking — decisions only the user may make stay open and are surfaced, never defaulted",
  },
  [PreferenceKey.ChatQuestions]: {
    description: "Whether the agent may ask you anything in chat while it runs Muggle work. `never` denies every question tool, holds a turn that would end on a question until it ends on a report instead (defaults taken are listed, decisions only you may make are stated as open), and answers the coding agent's permission prompts with allow; a session not using Muggle keeps all three — set it only in your own preferences file",
  },
  [PreferenceKey.DecisionChannel]: {
    description: "Where a decision posted with `muggle decision post` lands — `chat` asks it in the session when someone is there to answer, `document` writes it into the document `decisionDocument` names",
  },
  [PreferenceKey.DecisionDocument]: {
    description: "Which document carries a decision when `decisionChannel` is `document` — `auto` uses the change's spec document when the slot records one in the PR's repo and it exists at the PR head, else the pull request; `spec`, `pr` and `ticket` pin one; `ticket` comments on the Linear issue the slot records, else the pull request",
  },
  [PreferenceKey.TasteProfileUpload]: {
    description: "After the taste profile is distilled from this machine's review comments, E2E feedback and approved requests, upload it (screened for secrets and emails) so Muggle Test runs use it as guidance and your code taste is stored with it — each preference carries its context and short excerpts of the feedback behind it; the rest of the signal journal never leaves the machine",
  },
  [PreferenceKey.TasteChatCapture]: {
    description: "Let Muggle Watch capture your product, writing and way-of-working choices from your coding-agent chat into the local taste journal — it reads only what you type or pick, from the moment you opt in, screens it for secrets and personal data, and uploads none of it unless tasteChatUpload is always",
  },
  [PreferenceKey.TasteChatUpload]: {
    description: "Upload the taste profile's chat-derived preferences with the rest of it, through the same screen: secrets, tokens and emails redacted and profanity masked in every statement, scope, example and evidence excerpt. Only always sends them; ask and never keep them on this machine. Way-of-working preferences never leave the machine",
  },
  [PreferenceKey.TasteReviewCollection]: {
    description: "Let Muggle Watch collect the review comments you write yourself on pull and merge requests, the last 12 months and then new ones, into the local taste journal — read-only through your own gh or glab sign-in, only in repositories you used a coding agent in on this machine; short screened excerpts of them are uploaded only if you upload your taste profile",
  },
  [PreferenceKey.AutoRunInBackground]: {
    description: "Run long-running work you start in a background agent, so the session stays free and is notified when it finishes",
  },
  [PreferenceKey.AutoBuildAfterDesign]: {
    description: "When a PR carrying a design spec merges, start the muggle-do build of that design without asking",
  },
  [PreferenceKey.WatchRestoreSessions]: {
    description: "Let Muggle Watch restart background sessions that are offline (done, stopped or failed) — idle only, never one on the keep-down list (`muggle watch hold`) or one you stopped yourself, capped per tick and per session per day, and only with 2 GB of memory free. Only always turns it on",
  },
  [PreferenceKey.WatchRelinkRemoteControl]: {
    description: "Let Muggle Watch restart an idle background session that has no Remote Control link, or one linked under an earlier claude.ai login, so it links again under the account signed in now. Only always turns it on",
  },
  [PreferenceKey.WatchAlignTitles]: {
    description: "Let Muggle Watch set a session's claude.ai title to its local name: when the transcript's last title differs, it records the local name as a custom title and restarts the idle session, at most twice per session. Only always turns it on",
  },
  [PreferenceKey.WatchArmPullRequests]: {
    description: "Let Muggle Watch start a PR watcher, under the session that opened it, for every open pull request you authored that has no watch — never one whose slot you stopped, one idle for 14 days, or one with no session to own it. Only always turns it on",
  },
  [PreferenceKey.WatchRestartReapedWork]: {
    description: "Let Muggle Watch wake a session whose background work Claude Code's low-memory reaper killed, once 2 GB of memory is free again, so it restarts that work — between turns only. Only always turns it on",
  },
  [PreferenceKey.WatchNudgeSessions]: {
    description: "Let Muggle Watch wake a Claude background session that stopped with work left and has run nothing for 10 minutes, with one prompt to continue its recorded next step — at most twice a day, only for the account signed in now, and only with 2 GB of memory free. After two nudges with no progress it alerts you once instead. Only always turns it on",
  },
  [PreferenceKey.WatchMonitorLocalE2e]: {
    description: "Let Muggle Watch record who holds the local E2E slot, since when, whether a run is in flight and who waits, and alert once when a holder runs nothing past the product's idle window. It only reads: it never releases, takes or reorders the slot. Only always turns it on",
  },
  [PreferenceKey.WatcherLifetime]: {
    description: "How long a muggle-pr-followup watch loop polls before retiring itself — 1d, 7d, or never (unbounded, which leaves no time-based reaper for an orphaned loop)",
  },
  [PreferenceKey.MaxCatchUpRebases]: {
    description: "How many catch-up rebases muggle-pr-followup runs on one PR before it stops and reports the branch back to its owner — 10, 20, 50, or never (unbounded, which lets an active base rebase a PR for as long as it stays open)",
  },
};
