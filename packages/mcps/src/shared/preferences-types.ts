/**
 * Type definitions for the user preferences system.
 */

/**
 * Preference keys — one per behavioral knob.
 */
export enum PreferenceKey {
  /** Reuse saved credentials when a tool requires auth. */
  AutoLogin = "autoLogin",
  /** Reuse the last-used Muggle Test project for this repo. */
  AutoSelectProject = "autoSelectProject",
  /** Reuse the last-used local dev server URL for this repo. */
  AutoSelectLocalHost = "autoSelectLocalHost",
  /** Show the Electron browser window during local E2E tests. */
  ShowElectronBrowser = "showElectronBrowser",
  /** Open the per-run results page on Muggle Test dashboard after local test completion. */
  OpenTestResultsAfterRun = "openTestResultsAfterRun",
  /** Default to local or remote test execution. */
  DefaultExecutionMode = "defaultExecutionMode",
  /** Suggest related use cases after creating or running one. */
  SuggestRelatedUseCases = "suggestRelatedUseCases",
  /** Suggest related test cases after creating or running one. */
  SuggestRelatedTestCases = "suggestRelatedTestCases",
  /** Scan local git changes and map to affected test cases. */
  AutoDetectChanges = "autoDetectChanges",
  /** Post visual walkthrough comment with screenshots to the PR. */
  PostPRVisualWalkthrough = "postPRVisualWalkthrough",
  /** Push the branch and open a PR at the end of the dev cycle. */
  AutoCreatePR = "autoCreatePR",
  /** Check daily for newer Muggle Test versions and remind on every skill call. */
  CheckForUpdates = "checkForUpdates",
  /** Show detailed progress logs during execution. */
  VerboseOutput = "verboseOutput",
  /** Create a git worktree before starting non-trivial development work. */
  AutoUseWorktree = "autoUseWorktree",
  /** Rebase onto the default branch before running dev servers or E2E tests. */
  AutoRebase = "autoRebase",
  /** After a PR is merged, run the cleanup sequence (worktree, branches, artifacts) automatically. */
  AutoCleanup = "autoCleanup",
  /** Run Stage 6 (E2E acceptance) at the end of every /muggle-do cycle. */
  AutoE2ETest = "autoE2ETest",
  /** Resolve rebase conflicts autonomously (verify-or-rollback) instead of escalating. */
  AutoResolveConflicts = "autoResolveConflicts",
  /** Reuse a prior session's E2E validation context instead of re-asking. */
  AutoReuseValidationContext = "autoReuseValidationContext",
  /** Route build/implement/fix requests through the /muggle-do pipeline. */
  AutoRouteBuildToMuggleDo = "autoRouteBuildToMuggleDo",
  /** After a test run opens a PR, start a muggle-pr-followup watcher on it. */
  AutoWatchPR = "autoWatchPR",
  /** Install the muggle-walkthrough E2E check workflow into a repository that lacks it. */
  AutoInstallCiWorkflow = "autoInstallCiWorkflow",
  /** Schedule the Muggle Watch job with the OS scheduler when muggle works installs or upgrades. */
  AutoInstallWatchService = "autoInstallWatchService",
  /** How long a muggle-pr-followup watch loop may poll before retiring itself. */
  WatcherLifetime = "watcherLifetime",
  /** How many catch-up rebases muggle-pr-followup runs on one PR before handing it back. */
  MaxCatchUpRebases = "maxCatchUpRebases",
  /** Reuse the saved prepare plan for this stack instead of rediscovering. */
  ReusePreparePlan = "reusePreparePlan",
  /** Ask every question a run can foresee up front, and never block mid-run on a new one. */
  FrontloadQuestions = "frontloadQuestions",
  /** Whether the agent may ask the user anything in chat — a question tool, a closing question, or a permission prompt. */
  ChatQuestions = "chatQuestions",
  /** Where a decision posted with `muggle decision post` lands: asked in chat, or written into a document. */
  DecisionChannel = "decisionChannel",
  /** Which document carries decisions when `decisionChannel` is `document`: the spec, the pull request, the ticket, or whichever fits. */
  DecisionDocument = "decisionDocument",
  /** Upload the distilled taste profile: test runs use its product taste, and Code taste is stored with it. */
  TasteProfileUpload = "tasteProfileUpload",
  /** Capture the user's choices from coding-agent chat into the local taste journal. */
  TasteChatCapture = "tasteChatCapture",
  /** Upload the taste profile's chat-derived preferences with the rest of it. */
  TasteChatUpload = "tasteChatUpload",
  /** Collect the user's own pull and merge request review comments into the local taste journal. */
  TasteReviewCollection = "tasteReviewCollection",
  /** Run long-running work the user starts in a background agent instead of the session. */
  AutoRunInBackground = "autoRunInBackground",
  /** Start the build of a design spec as soon as the PR carrying it merges. */
  AutoBuildAfterDesign = "autoBuildAfterDesign",
  /** Let Muggle Watch restart offline background sessions. */
  WatchRestoreSessions = "watchRestoreSessions",
  /** Let Muggle Watch restart idle sessions that have no Remote Control link. */
  WatchRelinkRemoteControl = "watchRelinkRemoteControl",
  /** Let Muggle Watch set a session's claude.ai title to its local name. */
  WatchAlignTitles = "watchAlignTitles",
  /** Let Muggle Watch arm a watch on every open pull request you authored that has none. */
  WatchArmPullRequests = "watchArmPullRequests",
  /** Let Muggle Watch wake a session to restart background work the low-memory reaper killed. */
  WatchRestartReapedWork = "watchRestartReapedWork",
  /** Let Muggle Watch wake a session that stopped with work left. */
  WatchNudgeSessions = "watchNudgeSessions",
  /** Let Muggle Watch record who holds the local E2E slot and flag a holder that runs nothing. */
  WatchMonitorLocalE2e = "watchMonitorLocalE2e",
}

/**
 * Allowed values for preference knobs.
 *
 * Most knobs use `Always` / `Ask` / `Never`. A few use domain-specific values:
 *  - `DefaultExecutionMode` uses `Local` / `Remote` / `Ask`.
 *  - `WatcherLifetime` uses `OneDay` / `SevenDays` / `Never`.
 *  - `DecisionChannel` uses `Chat` / `Document`.
 *  - `DecisionDocument` uses `Auto` / `Spec` / `Pr` / `Ticket`.
 *  - `MaxCatchUpRebases` uses `TenRebases` / `TwentyRebases` / `FiftyRebases` / `Never`.
 *
 * Per-key validity is enforced via `PREFERENCE_ALLOWED_VALUES` in preferences-constants.ts.
 */
export enum PreferenceValue {
  /** Proceed without asking. */
  Always = "always",
  /** Ask the user each time. */
  Ask = "ask",
  /** Skip without asking. */
  Never = "never",
  /** For DefaultExecutionMode: always run tests on the local Electron browser. */
  Local = "local",
  /** For DefaultExecutionMode: always run tests in the Muggle Test cloud. */
  Remote = "remote",
  /** For WatcherLifetime: retire a PR watch loop after one day. */
  OneDay = "1d",
  /** For WatcherLifetime: retire a PR watch loop after seven days. */
  SevenDays = "7d",
  /** For DecisionChannel: ask the decision in the session when someone is there to answer. */
  Chat = "chat",
  /** For DecisionChannel: write the decision into a document. */
  Document = "document",
  /** For DecisionDocument: the change's spec document when one exists at the PR head, else the pull request. */
  Auto = "auto",
  /** For DecisionDocument: the change's spec document. */
  Spec = "spec",
  /** For DecisionDocument: the pull request. */
  Pr = "pr",
  /** For DecisionDocument: a comment on the Linear issue the work came from. */
  Ticket = "ticket",
  /** For MaxCatchUpRebases: ten catch-up rebases per PR. */
  TenRebases = "10",
  /** For MaxCatchUpRebases: twenty catch-up rebases per PR. */
  TwentyRebases = "20",
  /** For MaxCatchUpRebases: fifty catch-up rebases per PR. */
  FiftyRebases = "50",
}

/**
 * Map of all preference keys to their values.
 */
export type IPreferences = Record<PreferenceKey, PreferenceValue>;

/**
 * Subset of preference keys — the shape actually stored on disk.
 */
export type IPartialPreferences = Partial<IPreferences>;

/**
 * On-disk preferences file shape.
 */
export interface IPreferencesFile {
  /** Schema version for future migrations. */
  version: number;
  /** The preference key-value pairs. */
  preferences: IPartialPreferences;
  /**
   * Environment variables forwarded to the Studio process at spawn (`MUGGLE_LLM_*`). A sibling
   * of `preferences` because these are free-text, unlike the closed enum of preference values.
   */
  llmEnv?: Record<string, string>;
  /**
   * When a human completed or permanently declined the first-run walkthrough.
   *
   * A sibling of `preferences` because the file exists from the first silent `muggle setup`,
   * so its presence says nothing about whether anyone was ever asked.
   */
  onboardingCompletedAt?: string;
  /** How many times the first-run walkthrough has been declined without being completed. */
  onboardingOfferCount?: number;
  /**
   * When the defaults an earlier setup seeded were cleared, or when the first preference was saved
   * into a file that was never seeded. Every value saved since is the user's own.
   */
  seededDefaultsRemovedAt?: string;
  /** When the first-run telemetry disclosure was shown. Written by `@muggleai/telemetry`. */
  disclosureShownAt?: string;
  /** Whether client telemetry is enabled. Written by `@muggleai/telemetry`. */
  telemetryEnabled?: boolean;
}

/**
 * Schema entry describing a single preference knob.
 */
export interface IPreferenceSchemaEntry {
  /** Human-readable description of what this knob gates. */
  description: string;
}
