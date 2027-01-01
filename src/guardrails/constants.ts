// gh success lines: `✓ Merged pull request #<n> (title)` — also the
// "Squashed and merged" / "Rebased and merged" strategy variants — and
// `✓ Closed pull request owner/repo#<n> (title)`. Newer gh prefixes the number
// with owner/repo, older prints a bare `#<n>`; the first group holds the repo or
// nothing. Anchoring on the full verb phrase (never a bare MERGED/CLOSED token) is
// what keeps `"state":"MERGED"` out: every `gh pr view --json`/API fetch
// carries that token, and matching it would arm the gate on a routine status
// query. It also excludes git's own merge-commit subject ("Merge pull
// request #N"), which differs by verb tense.
export const GH_PR_MERGED_LINE = /\b(?:Merged|Squashed and merged|Rebased and merged) pull request ([\w./-]*)#(\d+)/;
export const GH_PR_CLOSED_LINE = /\bClosed pull request ([\w./-]*)#(\d+)/;

// `gh pr reopen` success line: `✓ Reopened pull request owner/repo#12 (title)`.
// A reopen retracts a close, and is the only signal that un-does a terminal
// verdict. Closing and reopening is a routine maneuver — it re-fires a lost
// workflow trigger to start checks, and re-syncs a head left pointing at the
// base branch after a force-push through it — so without this the transient
// close leaves a post-merge handoff owed on a change that is open again.
export const GH_PR_REOPENED_LINE = /\bReopened pull request [\w./-]*#(\d+)/;

// The pr-followup watch's exit line, `TERMINAL pr=331 state=MERGED`, printed by
// pr-watch-loop.sh when the PR goes terminal and by pr-watch-arm.sh when asked to
// arm one that already is. It also surfaces when a monitor event notification is
// replayed through a tool result. The `pr=331: MERGED` form is what the
// generated watch.sh printed, still running in any slot not re-armed since.
export const PR_MONITOR_TERMINAL_LINE = /\bTERMINAL pr=(\d+)(?: state=|: )(MERGED|CLOSED)\b/;

export const MAX_PR_TERMINAL_BLOCKS = 3;

// The tools that carry a shell command. A session picks its shell by platform,
// so the same `gh pr create` arrives under either name — and a guard that reads
// only one of them is blind on the other half of the fleet. Codex reports every
// shell call as `Bash`, whatever the platform.
export const SHELL_TOOL_NAMES = ["Bash", "PowerShell"] as const;

/** Tools that write a file's contents directly. */
export const FILE_WRITE_TOOL_NAMES = ["Write", "Edit", "MultiEdit"] as const;

/** A prepare tracking file: `~/.muggle-ai/prepare/running/<source-key>.json`, either separator. */
export const PREPARE_TRACKING_FILE_PATH = /[\\/]\.muggle-ai[\\/]prepare[\\/]running[\\/][^\\/]+\.json$/i;

/**
 * A shell command naming the prepare tracking directory, however it spells the path: a literal with either separator,
 * or the segments handed to `Join-Path` / `path.join` as separate strings.
 */
export const PREPARE_TRACKING_DIR_MENTION = /prepare\W{1,4}running/i;

/**
 * A shell command setting `external` true, in JSON, a PowerShell property assignment or a jq/JS one. Prepare writes
 * `startedAt` and `external: false` through the shell for every service it starts, so only the flag set true is read.
 */
export const EXTERNAL_SET_TRUE_IN_SHELL = /external\W{0,6}[:=]\W{0,6}\$?true\b/i;

/** A byte-order mark leading a file PowerShell wrote; JSON.parse rejects it. */
export const UTF8_BYTE_ORDER_MARK_PREFIX = new RegExp(`^${String.fromCharCode(0xfeff)}`);

/** An `external: true` in JSON text, for a fragment that cannot be parsed whole. */
export const EXTERNAL_TRUE_JSON = /"external"\s*:\s*true/i;

/** Why a write that would keep prepare's services alive past their lease is refused. */
export const LEASE_BYPASS_DENIAL =
  "Blocked: this write would keep local services alive past their stack lease. A service prepare launched (its " +
  "tracking entry has a `log` or `launcherPid`) is prepare's to stop: marking it `external: true`, or moving its " +
  "`startedAt` forward, only leaves servers running with no job on them — and the lease ignores the flag on a " +
  "launched service anyway. Backend runs the local stack executes (a bulk replay or generation dispatched by a local " +
  "prompt-service) already count as lease activity, so nothing needs bypassing. Start services only when the run " +
  "is ready, and on a failed run release the stack (`muggle stack release --cwd <checkout>`) before debugging; claim " +
  "again when the next run is ready.";

// Stamped on every command of plugin/hooks/codex-hooks.json. Codex exports
// CLAUDE_PLUGIN_ROOT to plugin hooks for compatibility, so without the stamp a
// Codex hook is indistinguishable from a Claude Code one.
export const HOOK_HOST_ENV_VAR = "MUGGLE_HOOK_HOST";

// The structured question tools that can carry the post-merge next-options
// offer: Claude Code's, and Codex's (offered only in some Codex modes).
export const NEXT_OPTIONS_OFFER_TOOL_NAMES = ["AskUserQuestion", "request_user_input"] as const;

// Shell programs whose job is printing a file. A host with no Read tool (Codex)
// opens a skill's stage files this way, so these are what count as a read.
export const FILE_PRINTING_PROGRAMS = [
  "cat",
  "sed",
  "head",
  "tail",
  "nl",
  "less",
  "more",
  "bat",
  "batcat",
  "awk",
  "get-content",
  "gc",
  "type",
] as const;

/** How many times the watcher-arm Stop gate blocks a turn end before releasing, so a genuinely un-watchable PR can't trap the session. */
export const MAX_WATCH_BLOCKS = 3;

/** How old a slot's `watch-heartbeat` may grow before its watch loop counts as dead — the window reconcile re-arms a silent watcher after. */
export const WATCH_HEARTBEAT_STALE_MS = 15 * 60_000;

/** The `prs.json` states a watcher records once its PR reaches an end state, after which no watch is owed. */
export const TERMINAL_SLOT_PR_STATES = ["merged", "closed"] as const;

/**
 * The `**Final state:** <state>` line of a slot's `result.md`, capturing the state. muggle-do seeds `result.md` when
 * the PR opens, so only a terminal value here finalizes the slot.
 */
export const RESULT_FINAL_STATE_LINE = /^\*\*Final state:\*\*[ \t]*([A-Za-z]+)/m;

/** The suffix the owner's stop renames a slot dir to; nothing may revive a slot carrying it. */
export const STOPPED_SLOT_SUFFIX = ".stopped";

/**
 * The literal the user types to hold a PR's watcher work, followed by the PR's number: `HOLD WATCH #<pr-number>`.
 *
 * A literal for the same reason `SKIP E2E` is one: the agent cannot infer a hold from the cost of a CI run, from
 * impatience, or from its own reading of the task. The number scopes it to one PR, and keeps the docs that name the
 * phrase (always as `HOLD WATCH #<pr-number>`) from ever spelling a hold themselves.
 */
export const WATCH_HOLD_PHRASE_PREFIX = "HOLD WATCH #";

/** A hold as the user writes it; the group is the PR number. */
export const WATCH_HOLD_INSTRUCTION = /HOLD WATCH #(\d+)\b/g;

/** How much of the transcript tail the follow-through gate searches for a hold. A hold it finds is kept for the session, so this bounds only how long ago an unrecorded one may have been typed. */
export const WATCH_HOLD_TRANSCRIPT_TAIL_BYTES = 4_000_000;

/**
 * The literal the user types to hold the build of a merged design spec, followed by the PR's number:
 * `HOLD BUILD #<pr-number>`. A literal for the same reason `HOLD WATCH #` is one: the agent cannot infer it.
 */
export const BUILD_HOLD_PHRASE_PREFIX = "HOLD BUILD #";

/** A build hold as the user writes it; the group is the PR number. */
export const BUILD_HOLD_INSTRUCTION = /HOLD BUILD #(\d+)\b/g;

/** Where a chat's ledger of finished PRs lives under HOME: `<dir>/<session-id>.json`. */
export const MUGGLE_DO_CHATS_PATH_SEGMENTS = [".muggle-ai", "muggle-do", "chats"] as const;

/** The title prefix a design PR carries; a merged PR titled with it carries a design spec. */
export const DESIGN_PR_TITLE_PREFIX = "[DESIGN]";

/** The terminal state a ledger record carries for a merged PR. */
export const MERGED_PR_STATE = "merged";

/** A build slot's iteration-log marker proving its build reached code. */
export const BUILD_STARTED_MARKER = /^Stage 3 done\b/m;

/** The PR number in a ledger record's PR reference: a GitHub PR or GitLab MR URL, else `<owner>/<repo>#<n>`. */
export const LEDGER_PR_NUMBER_PATTERNS = [/\/pull\/(\d+)/, /\/merge_requests\/(\d+)/, /#(\d+)\b/] as const;

/** A URL inside a ledger record's PR reference. */
export const LEDGER_PR_URL_PATTERN = /https?:\/\/\S+/;

/** Stop-hook reminders about an unanswered build request before the gate releases the session. */
export const MAX_BUILD_BLOCKS = 3;

/** The plugin namespace a skill command may carry, as in `/muggle:muggle-do`. */
export const MUGGLE_PLUGIN_NAMESPACE = "muggle";

/** The command names that invoke muggle-do: the skill and its alias. */
export const MUGGLE_DO_COMMAND_NAMES: readonly string[] = ["muggle-do", "mdo"];

/** How many times the walkthrough Stop gate blocks a turn end before releasing, so a result that genuinely can't be posted can't trap the session. */
export const MAX_WALKTHROUGH_BLOCKS = 3;

/** Ceiling on each `gh` lookup the walkthrough gate runs at turn end; a hung call must never hold the turn open. */
export const GH_LOOKUP_TIMEOUT_MS = 10_000;

/**
 * A muggle MCP tool's name as every host reports it. Claude Code and Cursor keep
 * the server's hyphens; Codex turns every character outside [A-Za-z0-9_] into
 * `_` (`mcp__muggle__muggle_local_execute_replay`), so each hyphen in the
 * spelling given here matches either.
 */
function mcpToolNamePattern(hyphenatedSource: string): RegExp {
  return new RegExp(hyphenatedSource.replaceAll("-", "[-_]"), "i");
}

// The muggle-test skill's own first-step telemetry emit
// (mcp__…muggle-local-telemetry-skill-emit with skillName "muggle-test").
// Registering it as an E2E run covers the clean-SKIP verdict: the skill runs
// change detection, legitimately concludes there is no browser surface to
// drive, and ends without any execute/replay MCP call — previously the only
// signal the gate could see, so it kept blocking on changes it structurally
// couldn't test. Keyed on the emitting tool name plus its own skillName input
// (never Bash text), so casual mentions of "muggle-test" stay inert.
export const MUGGLE_SKILL_EMIT_TOOL = mcpToolNamePattern("muggle-local-telemetry-skill-emit");
export const MUGGLE_TEST_SKILL_NAME = "muggle-test";

/** Optional SKILL.md frontmatter key holding the stage files a skill cannot be executed without. */
export const MANDATORY_STAGES_FRONTMATTER_KEY = "mandatoryStages";

// The Skill tool's input key for the invoked skill has differed across harness
// versions (and Cursor's equivalent), so the resolver reads the first of these
// that carries a string. The bash wrapper builds its extraction from the same
// list — a key present in one and missing from the other makes the gate dead
// code for exactly the harness that names it that way.
export const SKILL_NAME_INPUT_KEYS = ["skill", "skillName", "name", "command"] as const;

/** How many times the mandatory-stage Stop gate blocks a turn end before releasing, so a stage that genuinely can't be read can't trap the session. */
export const MAX_STAGE_BLOCKS = 3;

/** How many times the debug-path Stop gate blocks a turn end before releasing, so a failure with no reachable evidence can't trap the session. */
export const MAX_DEBUG_BLOCKS = 3;

// Recorded when a pre-execution-classification event carries no testCaseId.
// The field is optional in the emit schema, so an otherwise-correct Step 6f
// would deny the very run it classified; the wildcard makes the gate treat the
// batch as classified rather than block work that actually followed the step.
export const ANY_TEST_CASE = "*";

// The local execution tools the classification gate stands in front of, and the
// pair whose non-passing result owes a debug path. Both burn a real browser run
// (~5 minutes), which is what makes a pre-flight check worth a hook.
export const MUGGLE_EXECUTION_TOOL = mcpToolNamePattern("muggle-local-(execute-test-generation|execute-replay)");

// The tools that start an acceptance run: the local execution tools and the
// remote replay launches. The run lookups name a replay too
// (`muggle-remote-wf-get-ts-replay-latest-run`) but start nothing, and a session
// that only checked on a past run has not run one.
export const MUGGLE_E2E_RUN_TOOL = mcpToolNamePattern(
  "muggle-(local-execute-(test-generation|replay)|remote-workflow-start-test-script-replay)",
);

/** A `NAME=value` shell word: an assignment, never the program a command runs. */
export const SHELL_ASSIGNMENT = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s;

/** A heredoc's opener, `<<EOF`, `<<-EOF` or `<<'EOF'`, never a here-string (`<<<`) or a shift by a number. */
export const HEREDOC_OPENER = /<<(?!<)(-?)[ \t]*(?:(["'])(?<quotedDelimiter>[^"'\n]+)\2|\\?(?<bareDelimiter>[A-Za-z_][\w.-]*))/y;

/** Feeds a program one word on its input: `cat <<< word`. */
export const HERE_STRING_OPERATOR = "<<<";

/** A PowerShell here-string, `@'` to a `'@` that opens a line. */
export const POWERSHELL_HERE_STRING = /@(['"])\r?\n([\s\S]*?)\r?\n\1@/y;

/** Words that group or negate commands without running anything themselves. */
export const COMMAND_GROUP_WORDS: readonly string[] = ["{", "}", "!"];

/** Words that may stand in front of the program a simple command runs: `if gh pr merge 5`, `do gh pr merge 5`. */
export const COMMAND_PREFIX_WORDS: readonly string[] = ["if", "then", "elif", "else", "while", "until", "do", "time", ...COMMAND_GROUP_WORDS];

/** Programs that run the command named among their operands, after options of their own: `timeout 60 gh pr merge 5`. */
export const COMMAND_LAUNCHER_PROGRAMS: readonly string[] = ["env", "timeout", "xargs", "sudo", "nohup", "command", "exec"];

/** Programs whose every run is a test-suite run, however they are launched. */
export const TEST_RUNNER_PROGRAMS: readonly string[] = ["jest", "vitest", "pytest"];

/** Toolchains whose `test` subcommand runs the suite: `go test`, `cargo test`. */
export const TEST_SUBCOMMAND_PROGRAMS: readonly string[] = ["go", "cargo"];

/** Package managers whose `test` script runs the suite: `pnpm test`, `npm run test`, `yarn test:unit`. */
export const PACKAGE_MANAGER_PROGRAMS: readonly string[] = ["pnpm", "npm", "yarn"];

/** Package-manager subcommands that run the binary named next: `pnpm exec vitest`. */
export const PACKAGE_EXEC_SUBCOMMANDS: readonly string[] = ["exec", "dlx"];

/** Launchers that run the binary named by their first operand: `npx jest`. */
export const PACKAGE_RUNNER_PROGRAMS: readonly string[] = ["npx", "pnpx", "bunx"];

/** Interpreters that run a module named after `-m`: `python -m pytest`. */
export const PYTHON_PROGRAMS: readonly string[] = ["python", "python3", "py"];

/** Shells that run the script passed after a {@link SCRIPT_SHELL_FLAG}: `bash -c "pnpm test"`. */
export const SCRIPT_SHELL_PROGRAMS: readonly string[] = ["bash", "sh", "zsh", "pwsh", "powershell"];

/** A flag that hands a shell its script as the next word: `-c`, alone or bundled (`-lc`, `-ec`), or PowerShell's `-Command`. */
export const SCRIPT_SHELL_FLAG = /^-(?:[a-z]*c|command)$/i;

/** The telemetry emit that carries the Step 6f / debug-path decisions the stage gates key on. */
export const MUGGLE_EVENT_EMIT_TOOL = mcpToolNamePattern("muggle-local-telemetry-event-emit");

/** The feedback submission that counts as debug-path evidence for the run it names. */
export const MUGGLE_FEEDBACK_CREATE_TOOL = mcpToolNamePattern("muggle-remote-user-feedback-create");

/** Step 6f's event type — the classification that calls `muggle-remote-test-script-list` before a run is spent. */
export const PRE_EXECUTION_CLASSIFICATION_EVENT = "pre-execution-classification";

/** The debug path's own telemetry events (`replay-`/`regen-failure-classified|resolved`), each carrying the runId it diagnosed. */
export const FAILURE_DIAGNOSIS_EVENT = /-failure-(classified|resolved)$/;

// A local execute/replay result is markdown the MCP tool renders itself, so the
// run id and verdict are pinned to that rendering rather than guessed from a
// JSON shape the hook never sees.
export const MUGGLE_RUN_ID_LINE = /\*\*Run ID:\*\*\s*([^\s*]+)/;
export const MUGGLE_RUN_STATUS_LINE = /\*\*Status:\*\*\s*([A-Za-z_]+)/;
export const MUGGLE_RUN_PASSED_STATUS = "passed";
export const MUGGLE_RUN_VIEW_URL_LINE = /\*\*View URL:\*\*\s*(https?:\/\/\S+)/;

// GitHub's GraphQL mutation that closes a review thread. The `\b` prefix is
// load-bearing: `unresolveReviewThread` re-opens a thread — the opposite act,
// and one a reviewer may legitimately want — so it must not match here.
export const GITHUB_RESOLVE_THREAD_MUTATION = /\bresolveReviewThread\b/;

// GitLab's REST equivalent: a PUT on a discussion carrying `resolved=true`.
// `resolved=false` re-opens and stays allowed, mirroring the GitHub arm.
export const GITLAB_RESOLVE_DISCUSSION_CALL = /discussions\/[^\s"']*[?&]resolved=true/i;

// Only a real API invocation is a resolve. Without this, the gate would also
// deny greps, doc reads, and the skill files that name the mutation to forbid
// it — including the very tests that assert this guardrail works.
export const PROVIDER_API_INVOCATION = /\b(?:gh|glab)\s+api\b/;

// The hidden marker `sign-body.sh --mode loop` prefixes onto every comment the
// loop posts (plugin/skills/_shared/pr-followup-helpers/loop-signature.md). It
// is the only reliable loop-vs-human signal — under a shared account the author
// login is ambiguous — so the reply gate classifies threads by it, exactly as
// the unresolved-thread recipes do.
export const LOOP_REPLY_MARKER = "<!-- muggle-do:bot -->";

// The unresolved-thread fetches a review round works from: GitHub's
// `reviewThreads` GraphQL query and GitLab's MR discussions listing. Their
// responses are the only place the round sees which threads still await an
// answer, which makes them the gate's owed-reply source.
export const REVIEW_THREAD_FETCH_COMMAND = /reviewThreads|merge_requests\/\d+\/discussions/;

// The threaded-reply POSTs, each carrying the id it answers: GitHub's
// `/pulls/<n>/comments/<id>/replies` and GitLab's `/discussions/<id>/notes`.
export const THREADED_REPLY_TARGET = /pulls\/\d+\/comments\/(\d+)\/replies|discussions\/([\w-]+)\/notes/g;


/** How many times the comment-reply Stop gate blocks a turn end before releasing, so a thread that genuinely cannot be answered can't trap the session. */
export const MAX_REPLY_BLOCKS = 3;

/** How much of the transcript tail the capability-claim gate parses. Only the closing turn is under judgment, and a session transcript grows to megabytes. */
export const CAPABILITY_CLAIM_TRANSCRIPT_TAIL_BYTES = 64_000;

/** How long a hook's session-state write waits for the lock before deferring itself to a detached commit. The store sits in the critical path of every tool call, so a guardrail must never stall the harness on contention. */
export const SESSION_STATE_LOCK_WAIT_MS = 250;

/**
 * How long the detached commit of a deferred session-state write waits for the lock. Off the hook
 * path, waiting stalls nothing; the bound only keeps a lock wedged by a live, stuck holder from
 * keeping the job alive, and the next deferral starts a fresh wait over the same entries.
 */
export const DEFERRED_STATE_LOCK_WAIT_MS = 30_000;

/** Joins a session's state file name to each of its deferred mutations: `<session>.deferred-<ms>-<pid>-<seq>.json`. */
export const DEFERRED_STATE_MUTATION_INFIX = ".deferred-";

/** How often a waiter re-probes a lock it could not take. */
export const LOCK_POLL_INTERVAL_MS = 10;

/**
 * How old a lock file that names no holder must be before a waiter breaks it. A holder writes its
 * record the moment it creates the file, so one still empty after this long was left by a process
 * killed in between — a hook cut off by its host's timeout — and has no pid left to probe.
 */
export const UNRECORDED_LOCK_HOLDER_GRACE_MS = 10_000;

// Signals that a tool call was rejected rather than performed. Anchored tightly
// because the bodies these recorders inspect legitimately contain "error" and
// "failed" — a walkthrough reports failing tests, and `gh api` echoes that body
// back in its response. Matching those words loosely would withhold a recording
// on a call that plainly succeeded.
export const CALL_FAILURE_SIGNALS = [
  /\bgh:\s/,
  /\bglab:\s/,
  /\bHTTP\s(?:4|5)\d\d\b/,
  /"status"\s*:\s*"?(?:4|5)\d\d/,
  /"isError"\s*:\s*true/,
];

/**
 * The commands that can legitimately produce a forge merge, close or reopen success line, by their first words.
 *
 * A tool call that merely prints the phrase — a grep, a log tail, a diff of a
 * test fixture — is not evidence that a pull request went terminal.
 */
export const FORGE_TERMINAL_COMMANDS: readonly (readonly string[])[] = ["merge", "close", "reopen"].flatMap((action) => [
  ["gh", "pr", action],
  ["glab", "mr", action],
]);

// The commands that can legitimately produce the watch's TERMINAL line: the loop,
// and the arm script that launches every watch — it execs the loop and itself
// reports a PR that is already terminal, so its command never names the loop.
// The line is machine-generated, so it is trusted with no command at all (a
// Monitor event, or a replayed notification) — but when a Bash command *is*
// present, only these may produce it. Anything else printing the line is an
// echo, the same way a grep of a fixture echoes a forge merge line.
export const WATCH_TERMINAL_CMD = /pr-watch-(?:loop|arm)\.sh/;

/** Joins the reasons or context of several gates that fired on one event into one hook response. */
export const MERGED_GATE_OUTPUT_SEPARATOR = "\n\n";

/** A GitHub pull request's web URL, as `gh` prints it and as a brief quotes it. */
export const GITHUB_PR_URL = /https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/pull\/\d+/;

/** A GitLab merge request's web URL, as `glab` prints it and as a brief quotes it. */
export const GITLAB_MR_URL = /https?:\/\/[^/\s]+\/[^\s]+\/-\/merge_requests\/\d+/;

/** The `gh`/`glab` step that opens or readies a PR; its head-branch flag is read from here on. */
export const PR_OPEN_COMMAND = /\b(?:gh\s+pr\s+(?:create|ready)|glab\s+mr\s+(?:create|update))\b/;

/** `gh pr create --head`/`-H` or `glab mr create --source-branch`/`-s`, capturing the branch, `owner:`-prefixed or not. */
export const PR_HEAD_BRANCH_FLAG = /\s(?:--head(?:=|\s+)|-H\s+|--source-branch(?:=|\s+)|-s\s+)["']?([^\s"';|&)]+)/;

/** A folder move anywhere in a shell text, plain or nested in a condition, a substitution or a child shell's script. */
export const DIRECTORY_CHANGE_COMMAND =
  /(?:^|[\s;&|(`])(?:cd|pushd|popd|chdir|Push-Location|Pop-Location|Set-Location)(?=[\s;&|)`]|$)/i;

/** Programs whose only effect is to move the shell to another folder, as {@link normalizeProgramName} spells them. */
export const DIRECTORY_MOVE_PROGRAMS: readonly string[] = [
  "cd",
  "pushd",
  "popd",
  "chdir",
  "push-location",
  "pop-location",
  "set-location",
];

/** Lowercased folder-move options that leave the next word as the destination. */
export const DIRECTORY_MOVE_FLAGS: readonly string[] = ["--", "-l", "-p", "-path", "-literalpath"];

/** A destination the shell computes rather than reads as written: a variable, a substitution, a glob, `~`, or `-`. */
export const UNREADABLE_DESTINATION = /[$`*?[\]{}]|^[~-]/;

/** A redirection word: `>`, `2>/dev/null`, `<in`. */
export const SHELL_REDIRECTION = /^\d*[<>]/;

/** An operator after which the next command always runs; empty before a script's first command. */
export const SEQUENTIAL_SHELL_OPERATOR = /^[;\n]*$/;

/** An operator after which the next command runs only when the one before it succeeded. */
export const CONDITIONAL_SHELL_OPERATOR = /^&&\n*$/;

/** A path Windows treats as absolute, on any platform. */
export const WINDOWS_ABSOLUTE_PATH = /^[A-Za-z]:[\\/]/;

/** Git Bash's spelling of a Windows path, `/c/repo`, capturing the drive letter and the rest. */
export const GIT_BASH_DRIVE_PATH = /^\/([A-Za-z])(?:\/(.*))?$/;

/** The remote whose URL names a working tree's repo. */
export const CHANGE_REPO_REMOTE = "origin";

/** The tools a host dispatches a subagent through; the name has differed across harness versions. */
export const SUBAGENT_DISPATCH_TOOL_NAMES = ["Agent", "Task"] as const;

/** The acceptance-tester agent's subagent type, bare or plugin-namespaced (`muggle:acceptance-tester`). */
export const ACCEPTANCE_TESTER_SUBAGENT_TYPE = /(?:^|:)acceptance-tester$/;

// The headings an acceptance-tester's finished report always carries: its own
// output contract's summary, and Stage 6's verdict line. A dispatch whose tool
// response already holds one ran in the foreground and is over; one that
// returned without it was launched into the background and is still running.
export const ACCEPTANCE_REPORT_MARKERS = ["## Test Summary", "**Overall:**"] as const;

// How long a background acceptance-tester counts as still running. Sized to a
// full Stage 6 scope on one local browser, because the cost is asymmetric:
// closing early steers the main session into a second browser run alongside the
// agent's, and two studio runs corrupt each other; staying open late only delays
// a reminder that the PR's own walkthrough check keeps enforcing regardless.
export const DELEGATED_E2E_WINDOW_MS = 60 * 60_000;

/** The do-runner agent's subagent type, bare or plugin-namespaced (`muggle:do-runner`). */
export const DO_RUNNER_SUBAGENT_TYPE = /(?:^|:)do-runner$/;

/** The heading a do-runner's finished report opens with; a dispatch already holding it ran in the foreground. */
export const DO_RUNNER_REPORT_MARKER = "DO-RUNNER REPORT";

/** A `Branch: <name>` line in a do-runner brief, naming the prefix every branch of its cycle starts with. */
export const DO_RUNNER_BRIEF_BRANCH_LINE = /^[ \t]*(?:[-*][ \t]*)?Branch:[ \t]*`?([^\s`]+)`?[ \t]*$/gm;

// How long a background do-runner counts as still running. A forward cycle
// builds, unit-tests, opens its PRs and runs E2E, so it outlasts one acceptance
// run several times over; the same asymmetry applies — closing early pushes the
// main session into a second browser run, closing late only delays a reminder
// the PR's own walkthrough check still enforces.
export const DELEGATED_DO_RUN_WINDOW_MS = 4 * 60 * 60_000;

// The owed-E2E Stop block, rendered ahead of time beside the session state so
// guardrail-e2e-gate.sh can return it without starting Node. A Stop hook that
// outlives its one-second cap is dropped and the turn ends unblocked, and on a
// loaded Windows machine Node's cold start alone has taken seconds — so a block
// that needs Node to be decided is a block that silently never lands. The file
// holds the block budget on its first line and the hook output after it.
export const E2E_STOP_VERDICT_SUFFIX = ".e2e-stop-verdict";

// One byte per block the shell returned from the rendered verdict, appended
// with a builtin redirect. Node adds it to `e2eBlockCount`, so the shell and
// Node share one budget and the release still happens after MAX_E2E_BLOCKS.
export const E2E_SHELL_BLOCKS_SUFFIX = ".e2e-shell-blocks";

/**
 * The session's Muggle work marker, non-empty from a Muggle skill's invocation until the user's next prompt. A file
 * beside the state, so guardrail-end-muggle-work.sh empties it with a builtin redirect and the permission gate reads
 * it without starting Node. Ends in `.json` so gc-state.sh collects it with the session's other files.
 */
export const MUGGLE_WORK_MARKER_SUFFIX = ".muggle-work.json";

/** The preference that makes an acceptance run owed whenever a session opens a PR or goes unit-green. */
export const AUTO_E2E_TEST_PREFERENCE_KEY = "autoE2ETest";

/** The preference that makes posting the run's visual walkthrough to the PR owed. */
export const POST_PR_VISUAL_WALKTHROUGH_PREFERENCE_KEY = "postPRVisualWalkthrough";

/** The preference that turns the npm version lookup and every upgrade notice on or off. */
export const CHECK_FOR_UPDATES_PREFERENCE_KEY = "checkForUpdates";

/** Where session-maintenance.sh leaves `installed|latest`, under the home directory, only while an upgrade exists. */
export const UPGRADE_AVAILABLE_PATH_SEGMENTS = [".cache", "muggle", "upgrade-available"] as const;

/** The skills that perform the upgrade, so a reminder to run them would only repeat what they are doing. */
export const UPGRADE_SKILL_NAMES = ["muggle-upgrade", "mupgrade"] as const;

/** Hook events whose synchronous guardrail run has a `guardrail-rewake.sh` companion in plugin/hooks/hooks.json. */
export const REWAKE_HOOK_EVENTS = ["Stop", "UserPromptSubmit"];

/** The guardrails.mjs subcommand a rewake companion runs. */
export const REWAKE_SUBCOMMAND = "rewake";

/** The companion's own script; a transcript hook record naming it is never the synchronous run's. */
export const REWAKE_HOOK_SCRIPT = "guardrail-rewake.sh";

/** Part of every muggle guardrail hook command, telling its transcript records from another plugin's. */
export const GUARDRAIL_HOOK_COMMAND_MARKER = "guardrail-";

// Sidecar holding the last synchronous run's output for one hook event, as
// `<session>.<event>-sync-output.json`. The run may commit state and then be
// killed before printing, after which re-running its gates says nothing, so
// the companion delivers this saved output rather than a fresh decision.
export const SYNC_HOOK_OUTPUT_SUFFIX = "-sync-output.json";

/** The transcript attachment type Claude Code writes for a hook it killed at its timeout. */
export const TRANSCRIPT_HOOK_CANCELLED_TYPE = "hook_cancelled";

/** Prefix of every transcript attachment type that records a hook's run. */
export const TRANSCRIPT_HOOK_RECORD_TYPE_PREFIX = "hook_";

/** How long the companion waits for the transcript to record how the synchronous run ended, kept under its hooks.json timeout. */
export const REWAKE_OUTCOME_WAIT_MS = 20_000;

/** Interval between the companion's transcript reads while it waits. */
export const REWAKE_OUTCOME_POLL_MS = 250;

/** How much of the transcript tail the companion reads to find the event and its hook record. */
export const REWAKE_TRANSCRIPT_TAIL_BYTES = 512_000;

/** Characters of the closing message or prompt matched to find the event's transcript line. */
export const REWAKE_ANCHOR_CHARS = 120;

/** The guardrails.mjs subcommand that runs the watch gate, as guardrail-watch-gate.sh names it. */
export const WATCH_GATE_SUBCOMMAND = "watch-gate";

/**
 * How long the Stop companion waits for the provider scan to answer the PRs the watch gate deferred. Added to
 * REWAKE_OUTCOME_WAIT_MS it stays under the companion's hooks.json timeout.
 */
export const WATCH_SCAN_WAIT_MS = 8_000;

/** Opens the message the Stop companion wakes Claude with when a PR the watch gate deferred turns out open. */
export const WATCH_SCAN_REWAKE_PREFIX =
  "Muggle Stop check, delivered after the turn ended because the PR's provider state answered only then — act on it now:";

/** Opens the message a companion wakes Claude with, so the model knows which check it comes from. */
export const REWAKE_MESSAGE_PREFIX: Record<string, string> = {
  Stop: "Muggle Stop check, delivered late because the turn-end hook outlasted its 1 s budget and was cancelled — act on it now:",
  UserPromptSubmit: "Muggle prompt check, delivered late because the prompt hook outlasted its 1 s budget and was cancelled:",
};

/** Transcript hook record types that carry a hook's output to the model even when they name no command. */
export const COMMANDLESS_HOOK_DELIVERY_TYPES = ["hook_additional_context", "hook_blocking_error"];

/** The transcript line role that closes each event: the reply a Stop judges, the prompt a UserPromptSubmit sees. */
export const REWAKE_ANCHOR_ROLE_BY_EVENT: Record<string, string> = {
  Stop: "assistant",
  UserPromptSubmit: "user",
};

/** The hook event whose cancelled synchronous runs the Stop companion reconciles from the transcript. */
export const RECONCILED_HOOK_EVENT = "PostToolUse";

// The transcript hook record a reconcile last replayed, as `<session>.reconciled-record`
// holding its uuid, so a later turn end replays only records written after it.
export const RECONCILED_RECORD_SUFFIX = ".reconciled-record";

/** How long one replayed recorder run may take inside the async Stop companion, which nothing waits on. */
export const RECONCILE_REPLAY_TIMEOUT_MS = 15_000;

/** A guardrail script's subcommand assignment, which names the guardrails.mjs handler the script feeds. */
export const GUARDRAIL_SUBCOMMAND_ASSIGNMENT = /^GUARDRAIL_SUBCOMMAND="([\w-]+)"/m;

/** The scripts a hooks.json command hands hook-entry.sh: `set -- <script> [gate scripts]; . …`. */
export const HOOK_COMMAND_SCRIPTS = /^set -- ([^;]+);/;

/** The dispatcher a hook command runs its gate scripts through; it names no subcommand of its own. */
export const GUARDRAIL_DISPATCH_SCRIPT = "guardrail-dispatch.sh";

/** The `/muggle-do` forward stages that precede the build, in order, as the build-intent messages name them. */
export const MUGGLE_DO_STAGES_BEFORE_BUILD = "requirements → design (user approves before any code)";

/** The `/muggle-do` forward stages that follow the build, in order, as the build-intent messages name them. */
export const MUGGLE_DO_STAGES_AFTER_BUILD = "impact → unit tests → PR → E2E → watcher";

// Draft-PR gate. Muggle opens every PR/MR ready for review — a draft hides the
// change from reviewers and from CI that skips drafts, so the gate denies every
// shell route to one. Flag checks run on the command with its quoted strings
// blanked, so a title or body that merely says "--draft" never trips them.
export const GITHUB_PR_CREATE_CMD = /\bgh\s+pr\s+create\b/;
export const GITHUB_PR_READY_CMD = /\bgh\s+pr\s+ready\b/;
export const GITLAB_MR_CREATE_OR_UPDATE_CMD = /\bglab\s+mr\s+(?:create|update)\b/;
// `--draft`, `--draft=true` and gh's `-d` short form; `--draft=false` stays allowed.
export const DRAFT_FLAG = /(?:^|\s)(?:--draft(?:=true)?|-d)(?=\s|$)/i;
// glab's `--wip` is its older alias for `--draft`.
export const GITLAB_WIP_FLAG = /(?:^|\s)--wip(?=\s|$)/i;
export const UNDO_FLAG = /(?:^|\s)--undo(?=\s|$)/;
// GitLab marks an MR draft from its title alone: `Draft:`, `[Draft]`, `(Draft)` or `WIP:`.
export const GITLAB_DRAFT_TITLE =
  /\bglab\s+mr\s+(?:create|update)\b[^;&|\n]*?(?:--title|-t)(?:=|\s+)["']?\s*(?:draft\s*:|\[draft\]|\(draft\)|wip\s*:)/i;
// GraphQL mutation that turns an open PR back into a draft.
export const GITHUB_CONVERT_TO_DRAFT_MUTATION = /\bconvertPullRequestToDraft\b/;
// REST create/update of a pull with a draft field set: `gh api repos/o/r/pulls -F draft=true`.
export const GITHUB_REST_DRAFT_FIELD = /\bgh\s+api\b[^;&|\n]*\bpulls\b[^;&|\n]*\bdraft=true\b/i;

/** A muggle-do slot's free-form state file, which names the cycle's working tree. */
export const SLOT_STATE_FILE_NAME = "state.md";

/** The slot dir holding each iteration's stage markers. */
export const SLOT_ITERATIONS_DIR_NAME = "iterations";

/** A `state.md` line recording that the cycle's PRs form a multi-repo wave: `- Wave: on`. */
export const SLOT_WAVE_ON_LINE = /^\s*[-*]?\s*(?:\*\*)?Wave(?:\*\*)?:\s*`?on\b/im;

/** The `state.md` line the wave's member lines follow: `- Wave members:`. */
export const SLOT_WAVE_MEMBERS_HEADER = /^\s*[-*]?\s*(?:\*\*)?Wave members(?:\*\*)?:/i;

/**
 * One member line under `Wave members` — `- acme/web → C:\wt\web (branch users/me/x)` — capturing its `owner/repo`,
 * its branch, and the PR number Stage 5.5 appends to it, written after a `#` or as the PR's URL.
 */
export const SLOT_WAVE_MEMBER_LINE =
  /^\s*[-*]\s*`?([\w.-]+\/[\w.-]+)`?\s*(?:→|->).*?\(branch\s+`?([^\s`)]+)`?\)(?:.*?(?:#|\/pull\/)(\d+))?/;

/** The host a wave member's PR lives on: `state.md` records each member as a bare `owner/repo`. */
export const WAVE_MEMBER_HOST = "github.com";

/** The stage marker the forward pipeline writes once Stage 8 hands the PR to its watcher. */
export const STAGE_8_DONE_MARKER = /\bStage 8 done\b/;

/** A `state.md` line naming the cycle's branch, capturing it: `- Branch: users/me/x` or `**Branch:** users/me/x`. */
export const SLOT_BRANCH_LINE = /^\s*[-*]?\s*(?:\*\*)?Branch(?:\*\*)?:(?:\*\*)?[ \t]*`?([^\s`,]+)/im;

/** A `state.md` line naming the cycle's working tree: `- Working tree: C:\repo\.claude\worktrees\x` or `- Worktree: /repo/x`. */
export const SLOT_WORKING_TREE_LINE = /^\s*[-*]?\s*(?:\*\*)?(?:Working tree|Worktree)(?:\*\*)?:\s*(.+)$/gim;

/** An absolute path inside a `state.md` working-tree line, Windows or POSIX, without a backtick quoting it. */
export const ABSOLUTE_PATH_IN_TEXT = /([A-Za-z]:[\\/][^\s,()`]*|\/[^\s,()`]+)/;

/**
 * How recently a pre-handoff slot must have been touched to count as a forward cycle in flight. A cycle abandoned
 * before Stage 8 would otherwise keep denying questions in its worktree forever.
 */
export const FORWARD_CYCLE_ACTIVE_WINDOW_MS = 24 * 60 * 60_000;

/** Why an in-session question is denied while a muggle-do slot is active. */
export const ASK_QUESTION_DENY_REASON =
  "Muggle: a muggle-do slot is active, so a question goes to the owner's decision channel. Post it with `muggle decision post ...`: ask it in chat only on a turn whose post printed `DECISION-CHAT`; otherwise end the turn, and the watcher resumes when it is answered.";

/** Why an in-session question is denied under `chatQuestions=never` with no muggle-do slot active. */
export const CHAT_QUESTION_DENY_REASON =
  "Muggle: chatQuestions=never — ask nothing in chat. Take the best-effort default (the shipped default, else the recommended option, else the one that changes nothing outside this session), record `Defaulted: <question> → <choice> (<reason>)`, and keep going. A decision only the user may make stays undone and is stated as `Open: <decision>` in the report.";

/** The hook event Claude Code fires when it is about to show the user a permission prompt. */
export const PERMISSION_REQUEST_EVENT_NAME = "PermissionRequest";

/** The PermissionRequest decision that approves the tool call in the user's place. */
export const PERMISSION_ALLOW_BEHAVIOR = "allow";

/** A closing line that hands the turn to the user without a question mark. */
export const NEEDS_INPUT_LINE = /^needs input:/i;

/** Markdown emphasis or code that may trail a closing question: `**Which one?**`. */
export const TRAILING_MARKDOWN = /[*_`\s]+$/;

/** `muggle decision post`'s output line for a PR comment, as a tool result carries it into the transcript. */
export const DECISION_POSTED_LINE = /DECISION-POSTED id=(\S+)(?: channel=pr)? comment=(\d+)/g;

/**
 * `muggle decision post`'s output line for a spec-document block, one whole line of a tool result:
 * `DECISION-POSTED id=<id> channel=spec doc=<path> push=required[ fallback-from=<channel>]`. The path may hold spaces.
 */
export const DECISION_SPEC_POSTED_LINE =
  /^DECISION-POSTED id=([A-Za-z0-9._-]+) channel=spec doc=(.+?) push=required(?: fallback-from=[a-z]+)?$/;

/**
 * `muggle decision post`'s output line for a Linear issue comment, one whole line of a tool result:
 * `DECISION-POSTED id=<id> channel=ticket issue=<identifier> url=<comment url>[ fallback-from=<channel>]`.
 */
export const DECISION_TICKET_POSTED_LINE =
  /^DECISION-POSTED id=([A-Za-z0-9._-]+) channel=ticket issue=([A-Z][A-Z0-9]*-\d+) url=\S+(?: fallback-from=[a-z]+)?$/;

/**
 * `muggle decision post`'s output line when the owner's channel is chat and someone can answer there, one whole line
 * of a tool result, so the rule file quoting it, or a placeholder such as `id=<id>`, never matches.
 */
export const DECISION_CHAT_LINE = /^DECISION-CHAT id=[A-Za-z0-9._-]+$/;

/** How many times the question gate blocks a closing question before letting the turn end. */
export const MAX_QUESTION_GATE_BLOCKS = 3;

/** One numbered option of a closing message's list: `1. Release`, `2) Queued work`, `- 3. Deferred items`. */
export const NUMBERED_OPTION_LINE = /^\s*(?:[-*]\s+)?\d+[.)]\s+\S/;

/** How many numbered options make a closing message's list an offer of next options. */
export const MIN_OFFERED_OPTIONS = 2;

/** Why a session-named settle declined: the session's last skip was verified for a change the PR is not part of. */
export const SKIP_DECLARED_FOR_ANOTHER_CHANGE_REASON =
  "the session's last E2E skip was verified for another change; declare this PR's own skip from its working tree";

/** The literal a user types to keep background work the low-memory reaper stopped stopped. */
export const REAPED_WORK_HOLD_PHRASE = "HOLD REAPED WORK";

/**
 * How much of the transcript tail the reaped-work gate parses. The bash pre-filter sees a shorter tail; once a
 * block is recorded it fires on the state alone, so this bounds how far back an unrestarted notice is still found.
 */
export const REAPED_WORK_TRANSCRIPT_TAIL_BYTES = 4 * 1024 * 1024;

/** One background task's notification block in a transcript entry. */
export const TASK_NOTIFICATION_BLOCK = /<task-notification>([\s\S]*?)<\/task-notification>/g;

/** The status a notification carries for a task Claude Code stopped. */
export const KILLED_TASK_STATUS = "<status>killed</status>";

/** A notification summary saying the low-memory reaper stopped the task: "running low" or "critically low on memory". */
export const LOW_MEMORY_REAP_SUMMARY = /low on memory/i;

/** A notification's summary tag. */
export const TASK_SUMMARY_TAG = /<summary>([\s\S]*?)<\/summary>/;

/** A notification's task id tag. */
export const TASK_ID_TAG = /<task-id>([\s\S]*?)<\/task-id>/;

/** The quoted name in a reap summary: `Background command "npm run dev" was stopped because …`. */
export const REAPED_WORK_LABEL = /^[^"]*"([\s\S]*)"\s+was stopped\b/;

/** The tool that starts a background monitor; any call of it is a background launch. */
export const MONITOR_TOOL_NAME = "Monitor";

/** Longest killed-work label the reaped-work gate quotes; a reaped heredoc can run to kilobytes. */
export const REAPED_WORK_LABEL_MAX_CHARS = 160;

/** The tag opening a background task's notification; text carrying it is the harness's, never a typed hold. */
export const TASK_NOTIFICATION_OPEN_TAG = "<task-notification>";

/** The artifact check's turn-end gate: Codex's foreground ask, and the subcommand the Stop companion starts the check for. */
export const TASTE_CHECK_GATE_SUBCOMMAND = "taste-check-gate";

/** Delivers the findings a background artifact check left for the agent's next tool result. */
export const TASTE_CHECK_DELIVER_SUBCOMMAND = "taste-check-deliver";

/** Longest Codex's turn-end gate waits on the check's change set; Codex allows its hooks the launcher allowance on top. */
export const TASTE_CHECK_GATE_TIMEOUT_MS = 8_000;

/** Code-host CLIs whose commands publish text. */
export const CODE_HOST_PROGRAMS: readonly string[] = ["gh", "glab"];

/** What `gh` and `glab` publish text on. */
export const PUBLISHING_GROUPS: readonly string[] = ["pr", "mr", "issue", "release", "gist", "snippet"];

/** The groups whose posts belong to an account, so that no repository says who can read them. */
export const ACCOUNT_POST_GROUPS: readonly string[] = ["gist", "snippet"];

/** Their options taking a value of their own. */
export const ACCOUNT_POST_VALUE_OPTIONS: readonly string[] = [
  "-a", "--add", "-d", "--desc", "--description", "-f", "--filename", "-r", "--remove", "-t", "--title", "-v", "--visibility", "-R", "--repo",
];

/** An option naming a file added to one. */
export const ACCOUNT_POST_FILE_OPTIONS: readonly string[] = ["-a", "--add"];

/** Their subcommands whose first operand is the post rather than a file. */
export const ACCOUNT_POST_CHANGE_VERBS: readonly string[] = ["edit", "update"];

/** The subcommands that put text there. */
export const PUBLISHING_VERBS: readonly string[] = [
  "create", "new", "edit", "update", "comment", "note", "review", "close", "reopen", "merge", "upload",
];

/** `gh api` and `glab api` options taking a value of their own. */
export const API_VALUE_OPTIONS: readonly string[] = [
  "-X", "--method", "-H", "--header", "-f", "--raw-field", "-F", "--field", "--form", "--input", "-q", "--jq", "-t", "--template", "--hostname", "-p", "--preview", "--cache", "-R", "--repo",
];

/** An `api` option that sends something, and so makes the call a post when no method is named. */
export const API_SENDING_OPTION = /^(?:-[fF]|--(?:raw-)?field|--form|--input)/;

/** An option naming the file whose text is posted; `-F` is that for every command but `api`. */
export const BODY_FILE_OPTION = /^(?:--body-file|--notes-file|--input)(?:=|$)/;
export const SHORT_BODY_FILE_OPTION = "-F";

/** `git` options, before its subcommand, taking a value of their own. */
export const GIT_VALUE_OPTIONS: readonly string[] = ["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path"];

/** `git push` options taking a value of their own. */
export const PUSH_VALUE_OPTIONS: readonly string[] = ["-o", "--push-option", "--receive-pack", "--exec", "--repo"];

/** `git` subcommands that leave what a later push in the same command publishes as it is. */
export const COMMIT_KEEPING_GIT_COMMANDS: readonly string[] = [
  "add", "status", "diff", "log", "show", "fetch", "rev-parse", "rev-list", "ls-files", "ls-remote", "symbolic-ref", "merge-base", "describe", "push",
];

/** A substitution that names the branch checked out. */
export const CURRENT_BRANCH_SUBSTITUTION = /^(?:\$\(|`)\s*git (?:branch --show-current|rev-parse --abbrev-ref HEAD|symbolic-ref --short HEAD)\s*[)`]$/;

/** A word the shell computes. */
export const SHELL_COMPUTED_WORD = /[$`]/;

/** Largest file read for a check; a larger text is refused and a larger binary file passed over. */
export const MAX_PUBLISHED_FILE_BYTES = 1_048_576;

/** Bytes looked at to tell a text from a binary file. */
export const BINARY_PROBE_BYTES = 8_192;

/** Text long enough to be file contents encoded for an API. */
export const BASE64_TEXT = /^(?:[A-Za-z0-9+/]{4}\s*){4,}(?:[A-Za-z0-9+/]{2,3}={0,2})?\s*$/;

/** The GraphQL mutation that commits through the API, and the field naming where to. */
export const COMMIT_MUTATION = "createCommitOnBranch";
export const COMMIT_REPOSITORY = /repositoryNameWithOwner\\?["']?\s*:\s*\\?["']([^"'\\]+)/g;

/** A call of a GraphQL mutation, which takes one `input`. */
export const GRAPHQL_MUTATION_CALL = /(\w+)\s*\((?:\s|\\n)*input\s*:/g;

/** An `api` field whose value is read from a file, capturing the file. */
export const API_FILE_FIELD = /^(?:-F|--field=)?[^=\s]+=@(.+)$/;

/** The home directory as a shell path starts with it. */
export const HOME_PREFIX = /^(?:~|\$HOME|\$\{HOME\})(?=[\\/])/;

/** A file named without depending on the working directory. */
export const ABSOLUTE_FILE = /^(?:[\\/]|[A-Za-z]:[\\/]|(?:~|\$HOME|\$\{HOME\})[\\/])/;

/** What makes git use another repository or other remotes than its directory's: variables, options, and `-c` settings. */
export const GIT_REPOSITORY_VARIABLE = /^(?:\$env:)?GIT_(?:DIR|WORK_TREE|COMMON_DIR|NAMESPACE|CONFIG\w*)(?:=|$)/i;

/** Commands that set a variable for what runs after them. */
export const VARIABLE_SETTING_PROGRAMS: readonly string[] = ["export", "declare", "typeset", "readonly"];

/** Programs that write a heredoc to a file as it stands. */
export const HEREDOC_WRITING_PROGRAMS: readonly string[] = ["cat", "tee"];

/** An output redirection, with the file when it is written in the same word. */
export const OUTPUT_REDIRECTION = /^\d*>+/;

/** Names of standard input as a body file. */
export const STANDARD_INPUT_FILES: readonly string[] = ["-", "/dev/stdin"];
export const GIT_REPOSITORY_OPTION = /^--(?:git-dir|work-tree|namespace|bare)(?:=|$)/;
export const GIT_REMOTE_SETTING = /^(?:-c|--config-env=)?(?:remote|branch|push|url|include|includeif|core\.worktree)\b.*=/i;
