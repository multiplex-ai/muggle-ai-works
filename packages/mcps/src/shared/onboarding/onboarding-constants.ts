/**
 * Constants for the first-run onboarding walkthrough.
 */

import { PreferenceKey, PreferenceValue } from "../preferences-types.js";
import {
  OnboardingBlanketChoice,
  type IOnboardingBlanketOption,
  type IOnboardingChoiceLayout,
  type IOnboardingGroupLayout,
} from "./onboarding-types.js";

/** Opening sentence of the primer. */
export const ONBOARDING_PRIMER_HEADLINE = "Muggle Test drives a real browser against your app.";

/** Supporting points shown under the primer headline. */
export const ONBOARDING_PRIMER_BULLETS: readonly string[] = [
  "Tests are plain English",
  "Scripts replay as regressions",
  "Run locally or in the cloud",
  "Real logins, real inboxes",
  "Screenshots land on your PR",
];

/**
 * How many times the walkthrough may be declined before it retires itself.
 * Past this the offer is never shown again.
 */
export const ONBOARDING_MAX_OFFERS = 3;

/**
 * Value written for a toggle entry the user leaves off, where the key has a gate to
 * prompt at. `ask` rather than `never`, because declining to automate something means
 * "check with me", not "disable this feature permanently".
 */
export const ONBOARDING_UNSELECTED_TOGGLE_VALUE = PreferenceValue.Ask;

/** Question text shown above every toggle group's entries. */
export const ONBOARDING_TOGGLE_PROMPT =
  'Which of these should Muggle do on its own? Anything you leave off is set to "ask".';

/**
 * Multi-key groups whose members are each toggled on (`always`) or left off.
 * Extends the grouping the `/mprefs` configure picker uses, so first-run setup covers
 * every toggleable key without inventing new headings.
 */
export const ONBOARDING_TOGGLE_GROUPS: readonly IOnboardingGroupLayout[] = [
  {
    header: "Auth & session",
    keys: [
      PreferenceKey.AutoLogin,
      PreferenceKey.AutoSelectProject,
      PreferenceKey.CheckForUpdates,
      PreferenceKey.VerboseOutput,
    ],
  },
  {
    header: "Test setup",
    keys: [
      PreferenceKey.AutoSelectLocalHost,
      PreferenceKey.AutoDetectChanges,
      PreferenceKey.AutoReuseValidationContext,
      PreferenceKey.ReusePreparePlan,
    ],
  },
  {
    header: "Test run",
    keys: [PreferenceKey.ShowElectronBrowser, PreferenceKey.OpenTestResultsAfterRun],
  },
  {
    header: "Suggestions",
    keys: [PreferenceKey.SuggestRelatedUseCases, PreferenceKey.SuggestRelatedTestCases],
  },
  {
    header: "PR",
    keys: [
      PreferenceKey.PostPRVisualWalkthrough,
      PreferenceKey.AutoCreatePR,
      PreferenceKey.AutoWatchPR,
      PreferenceKey.AutoRouteBuildToMuggleDo,
    ],
  },
  {
    header: "Branch hygiene",
    keys: [
      PreferenceKey.AutoUseWorktree,
      PreferenceKey.AutoRebase,
      PreferenceKey.AutoCleanup,
      PreferenceKey.AutoResolveConflicts,
    ],
  },
  {
    header: "Watch sessions",
    keys: [PreferenceKey.WatchRestoreSessions, PreferenceKey.WatchRelinkRemoteControl, PreferenceKey.WatchAlignTitles],
  },
  {
    header: "Watch work",
    keys: [
      PreferenceKey.WatchArmPullRequests,
      PreferenceKey.WatchRestartReapedWork,
      PreferenceKey.WatchNudgeSessions,
      PreferenceKey.WatchMonitorLocalE2e,
    ],
  },
];

/**
 * Single-key groups whose values are domain-specific rather than
 * always/ask/never, so they cannot be expressed as a toggle.
 */
export const ONBOARDING_CHOICE_GROUPS: readonly IOnboardingChoiceLayout[] = [
  {
    header: "E2E acceptance",
    key: PreferenceKey.AutoE2ETest,
    prompt: "Run E2E acceptance at the end of every dev cycle?",
    optionLabels: [
      { value: PreferenceValue.Always, label: "Always run it at the end" },
      { value: PreferenceValue.Ask, label: "Ask each cycle" },
    ],
  },
  {
    header: "Default mode",
    key: PreferenceKey.DefaultExecutionMode,
    prompt: "Where should tests run by default?",
    optionLabels: [
      { value: PreferenceValue.Local, label: "Local — run on my computer" },
      { value: PreferenceValue.Remote, label: "Remote — run in the Muggle Test cloud" },
      { value: PreferenceValue.Ask, label: "Ask each time" },
    ],
  },
  {
    header: "CI check",
    key: PreferenceKey.AutoInstallCiWorkflow,
    prompt: "Add the Muggle E2E check to a repository's CI? It fails a pull request whose walkthrough is missing or reports a failed test.",
    optionLabels: [
      { value: PreferenceValue.Always, label: "Always — add it to every repo Muggle works in" },
      { value: PreferenceValue.Ask, label: "Ask in each repo" },
      { value: PreferenceValue.Never, label: "Never — I'll run muggle ci-install myself" },
    ],
  },
  {
    header: "Muggle Watch",
    key: PreferenceKey.AutoInstallWatchService,
    prompt: "Run Muggle Watch in the background? Every few minutes it brings back dead PR watchers and moves idle sessions onto the newest install.",
    optionLabels: [
      { value: PreferenceValue.Always, label: "Always — install it now and refresh it on every upgrade" },
      { value: PreferenceValue.Ask, label: "Ask me later" },
      { value: PreferenceValue.Never, label: "Never — I'll run muggle watch install myself" },
    ],
  },
  {
    header: "Taste profile",
    key: PreferenceKey.TasteProfileUpload,
    prompt: "Upload your taste profile? It is a short summary distilled on this machine, with short quotes of your feedback, screened for secrets first. Test runs judge your app by it; your code taste is stored with it.",
    optionLabels: [
      { value: PreferenceValue.Always, label: "Always — upload it whenever it is rebuilt" },
      { value: PreferenceValue.Ask, label: "Ask me each time" },
      { value: PreferenceValue.Never, label: "Never — keep it on this machine" },
    ],
  },
  {
    header: "Chat capture",
    key: PreferenceKey.TasteChatCapture,
    prompt: "Capture your choices from coding-agent chat? Needs Muggle Watch, reads only what you type from now on, uses a small model on your own agent allowance, and uploads nothing from chat unless you allow it below.",
    optionLabels: [
      { value: PreferenceValue.Always, label: "Always — capture my choices" },
      { value: PreferenceValue.Ask, label: "Not now" },
      { value: PreferenceValue.Never, label: "Never — leave my chat unread" },
    ],
  },
  {
    header: "Chat upload",
    key: PreferenceKey.TasteChatUpload,
    prompt: "Upload the taste preferences learned from your chat with the rest of your taste profile? They go through the same screen: secrets and emails redacted, profanity masked. Way-of-working preferences never leave this machine.",
    optionLabels: [
      { value: PreferenceValue.Always, label: "Always — upload them with my profile" },
      { value: PreferenceValue.Ask, label: "Not now — keep them on this machine" },
      { value: PreferenceValue.Never, label: "Never — keep them on this machine" },
    ],
  },
  {
    header: "Review comments",
    key: PreferenceKey.TasteReviewCollection,
    prompt: "Collect the review comments you write on pull and merge requests? Needs Muggle Watch, reads the last 12 months and then new ones in repositories you used a coding agent in here, keeps only your own words, and uses a small model on your own agent allowance.",
    optionLabels: [
      { value: PreferenceValue.Always, label: "Always — collect my review comments" },
      { value: PreferenceValue.Ask, label: "Not now" },
      { value: PreferenceValue.Never, label: "Never — leave my reviews unread" },
    ],
  },
  {
    header: "Questions",
    key: PreferenceKey.FrontloadQuestions,
    prompt: "When should a long run ask you its questions?",
    optionLabels: [
      { value: PreferenceValue.Always, label: "All up front — then run unattended and list any defaults it took" },
      { value: PreferenceValue.Never, label: "As each one comes up — the run waits for my answer" },
    ],
  },
  {
    header: "Background",
    key: PreferenceKey.AutoRunInBackground,
    prompt: "Run long work in the background so you can keep working? You are notified when it finishes.",
    optionLabels: [
      { value: PreferenceValue.Always, label: "Always — run in the background" },
      { value: PreferenceValue.Ask, label: "Ask me each run" },
      { value: PreferenceValue.Never, label: "Never — run in the session" },
    ],
  },
  {
    header: "Design build",
    key: PreferenceKey.AutoBuildAfterDesign,
    prompt: "When a design spec merges, start building it right away? Merging the design is the approval.",
    optionLabels: [
      { value: PreferenceValue.Always, label: "Always — start the build" },
      { value: PreferenceValue.Ask, label: "Ask me on the merged PR" },
      { value: PreferenceValue.Never, label: "Never — only suggest it" },
    ],
  },
  {
    header: "Chat questions",
    key: PreferenceKey.ChatQuestions,
    prompt: "May the agent stop to ask you things in chat? Never also approves the coding agent's permission prompts for you.",
    optionLabels: [
      { value: PreferenceValue.Ask, label: "Ask — the agent may stop for a question or a permission prompt" },
      { value: PreferenceValue.Never, label: "Never — take defaults, list them, and approve permission prompts" },
    ],
  },
  {
    header: "Decision channel",
    key: PreferenceKey.DecisionChannel,
    prompt: "Where should a decision the agent needs from you go?",
    optionLabels: [
      { value: PreferenceValue.Document, label: "A document — written where it survives the session" },
      { value: PreferenceValue.Chat, label: "Chat — asked in the session when you are there to answer" },
    ],
  },
  {
    header: "Decision document",
    key: PreferenceKey.DecisionDocument,
    prompt: "Which document should carry a decision written to a document?",
    optionLabels: [
      { value: PreferenceValue.Auto, label: "Auto — the change's spec document when it has one, else the PR" },
      { value: PreferenceValue.Spec, label: "Spec — the change's spec document, else the PR, noted" },
      { value: PreferenceValue.Pr, label: "PR — always the pull request" },
      { value: PreferenceValue.Ticket, label: "Ticket — the Linear issue the work came from, else the PR, noted" },
    ],
  },
  {
    header: "PR watcher",
    key: PreferenceKey.WatcherLifetime,
    prompt: "How long should a PR watcher keep polling for new reviews?",
    optionLabels: [
      { value: PreferenceValue.OneDay, label: "Retire after 1 day" },
      { value: PreferenceValue.SevenDays, label: "Retire after 7 days" },
      { value: PreferenceValue.Never, label: "Never retire — no time-based reaper for an orphaned loop" },
    ],
  },
  {
    header: "Rebase budget",
    key: PreferenceKey.MaxCatchUpRebases,
    prompt: "How many times should a PR be rebased onto a moving base before you are asked to step in?",
    optionLabels: [
      { value: PreferenceValue.TenRebases, label: "Stop after 10" },
      { value: PreferenceValue.TwentyRebases, label: "Stop after 20" },
      { value: PreferenceValue.FiftyRebases, label: "Stop after 50" },
      { value: PreferenceValue.Never, label: "Never stop — an active base can rebase a PR for as long as it stays open" },
    ],
  },
];

/** Dispositions offered before the per-group questions. */
export const ONBOARDING_BLANKET_OPTIONS: readonly IOnboardingBlanketOption[] = [
  {
    choice: OnboardingBlanketChoice.AcceptDefaults,
    label: "Accept recommended defaults",
    description: "Automate the safe parts, run tests locally, show the browser. Done in one keystroke.",
  },
  {
    choice: OnboardingBlanketChoice.AskEverything,
    label: "Ask me before everything",
    description: "Nothing proceeds unattended. Features stay available; Muggle just checks with you first.",
  },
  {
    choice: OnboardingBlanketChoice.Customize,
    label: "Walk me through the questions",
    description: "Go group by group, with the recommended answer pre-selected.",
  },
  {
    choice: OnboardingBlanketChoice.Skip,
    label: "Skip for now",
    description: "Use defaults without saving a choice. Offered again next session.",
  },
];
