import { spawnSync, spawn, execFileSync } from 'child_process';
import * as fs from 'fs';
import { readFileSync, rmSync, existsSync, readdirSync, openSync, fstatSync, readSync, closeSync, mkdirSync, writeFileSync, statSync, writeSync, unlinkSync, renameSync, realpathSync, lstatSync, readlinkSync } from 'fs';
import * as os from 'os';
import { freemem, homedir, hostname, tmpdir } from 'os';
import * as path2 from 'path';
import { join, dirname, isAbsolute, resolve, basename, extname, relative, sep, win32, posix } from 'path';
import { fileURLToPath } from 'url';
import { createHash, randomUUID, createHmac } from 'crypto';

// src/guardrails/cli.ts

// src/guardrails/ownership/constants.ts
var MUGGLE_AGENT_TYPE = /^muggle:|(?:^|:)(?:do-runner|acceptance-tester)$/;
var MUGGLE_AGENT_USE_MARKER = '{"isMuggleAgent":true}';
var SLOT_BRANCH_LINES = /^\s*[-*]?\s*(?:\*\*)?Branch(?:\*\*)?:(?:\*\*)?[ \t]*(.+)$/gim;
var SLOT_BRANCH_SEPARATOR = /[\s,`()]+/;
var COMPUTED_DIRECTORY = /[$`*?]|^~/;
var GIT_BASH_PATH = /^\/([A-Za-z])(?:\/(.*))?$/;
var CHANGE_DIRECTORY_PROGRAMS = ["cd", "pushd", "chdir", "set-location", "push-location"];
var WATCH_ARM_COMMAND = /pr-watch-arm\.sh/;
var PR_PUBLISH_ACTIONS = ["comment", "edit"];
var PR_NUMBER_OPERAND = /^#?(\d+)$/;
var PR_URL_PARTS = /github\.com\/([^/\s]+\/[^/\s]+)\/pull\/(\d+)/;
var REPO_FLAG = /(?:^|\s)(?:--repo|-R)[=\s]+["']?(?:https?:\/\/[^/\s]+\/)?([\w.-]+\/[\w.-]+)/;
var COMMENT_EDIT_REPO = /repos\/([\w.-]+\/[\w.-]+)\/issues\/comments\/\d/;
var BUILD_CYCLE_ENTRY_STAGE = /[\\/]do[\\/]pre-flight\.md$/i;

// src/guardrails/store/constants.ts
var ATOMIC_REPLACE_RETRY_WINDOW_MS = 250;
var ATOMIC_REPLACE_POLL_INTERVAL_MS = 10;
var HELD_FILE_ERROR_CODES = /* @__PURE__ */ new Set(["EPERM", "EACCES", "EBUSY"]);

// src/guardrails/store/pause.ts
function pauseThread(durationMs) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, durationMs);
}

// src/guardrails/store/types.ts
var HeldFileReplaceError = class extends Error {
  constructor(targetPath, lastRenameError) {
    super(`${targetPath} stayed held by another process; the replacing rename was refused`);
    this.targetPath = targetPath;
    this.lastRenameError = lastRenameError;
    this.name = "HeldFileReplaceError";
  }
};

// src/guardrails/store/atomicReplace.ts
var isHeldFileRefusal = (error) => process.platform === "win32" && HELD_FILE_ERROR_CODES.has(error.code ?? "");
function replaceFileSync(stagingPath, targetPath) {
  const deadline = Date.now() + ATOMIC_REPLACE_RETRY_WINDOW_MS;
  for (; ; ) {
    try {
      renameSync(stagingPath, targetPath);
      return;
    } catch (error) {
      if (!isHeldFileRefusal(error)) throw error;
      if (Date.now() >= deadline) {
        rmSync(stagingPath, { force: true });
        throw new HeldFileReplaceError(targetPath, error);
      }
      pauseThread(ATOMIC_REPLACE_POLL_INTERVAL_MS);
    }
  }
}

// src/guardrails/constants.ts
var GH_PR_MERGED_LINE = /\b(?:Merged|Squashed and merged|Rebased and merged) pull request ([\w./-]*)#(\d+)/;
var GH_PR_CLOSED_LINE = /\bClosed pull request ([\w./-]*)#(\d+)/;
var GH_PR_REOPENED_LINE = /\bReopened pull request [\w./-]*#(\d+)/;
var PR_MONITOR_TERMINAL_LINE = /\bTERMINAL pr=(\d+)(?: state=|: )(MERGED|CLOSED)\b/;
var MAX_PR_TERMINAL_BLOCKS = 3;
var SHELL_TOOL_NAMES = ["Bash", "PowerShell"];
var FILE_WRITE_TOOL_NAMES = ["Write", "Edit", "MultiEdit"];
var PREPARE_TRACKING_FILE_PATH = /[\\/]\.muggle-ai[\\/]prepare[\\/]running[\\/][^\\/]+\.json$/i;
var PREPARE_TRACKING_DIR_MENTION = /prepare\W{1,4}running/i;
var EXTERNAL_SET_TRUE_IN_SHELL = /external\W{0,6}[:=]\W{0,6}\$?true\b/i;
var UTF8_BYTE_ORDER_MARK_PREFIX = new RegExp(`^${String.fromCharCode(65279)}`);
var EXTERNAL_TRUE_JSON = /"external"\s*:\s*true/i;
var LEASE_BYPASS_DENIAL = "Blocked: this write would keep local services alive past their stack lease. A service prepare launched (its tracking entry has a `log` or `launcherPid`) is prepare's to stop: marking it `external: true`, or moving its `startedAt` forward, only leaves servers running with no job on them \u2014 and the lease ignores the flag on a launched service anyway. Backend runs the local stack executes (a bulk replay or generation dispatched by a local prompt-service) already count as lease activity, so nothing needs bypassing. Start services only when the run is ready, and on a failed run release the stack (`muggle stack release --cwd <checkout>`) before debugging; claim again when the next run is ready.";
var HOOK_HOST_ENV_VAR = "MUGGLE_HOOK_HOST";
var NEXT_OPTIONS_OFFER_TOOL_NAMES = ["AskUserQuestion", "request_user_input"];
var FILE_PRINTING_PROGRAMS = [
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
  "type"
];
var MAX_WATCH_BLOCKS = 3;
var WATCH_HEARTBEAT_STALE_MS = 15 * 6e4;
var TERMINAL_SLOT_PR_STATES = ["merged", "closed"];
var RESULT_FINAL_STATE_LINE = /^\*\*Final state:\*\*[ \t]*([A-Za-z]+)/m;
var STOPPED_SLOT_SUFFIX = ".stopped";
var WATCH_HOLD_PHRASE_PREFIX = "HOLD WATCH #";
var WATCH_HOLD_INSTRUCTION = /HOLD WATCH #(\d+)\b/g;
var WATCH_HOLD_TRANSCRIPT_TAIL_BYTES = 4e6;
var BUILD_HOLD_PHRASE_PREFIX = "HOLD BUILD #";
var BUILD_HOLD_INSTRUCTION = /HOLD BUILD #(\d+)\b/g;
var MUGGLE_DO_CHATS_PATH_SEGMENTS = [".muggle-ai", "muggle-do", "chats"];
var DESIGN_PR_TITLE_PREFIX = "[DESIGN]";
var MERGED_PR_STATE = "merged";
var BUILD_STARTED_MARKER = /^Stage 3 done\b/m;
var LEDGER_PR_NUMBER_PATTERNS = [/\/pull\/(\d+)/, /\/merge_requests\/(\d+)/, /#(\d+)\b/];
var LEDGER_PR_URL_PATTERN = /https?:\/\/\S+/;
var MAX_BUILD_BLOCKS = 3;
var MUGGLE_PLUGIN_NAMESPACE = "muggle";
var MUGGLE_DO_COMMAND_NAMES = ["muggle-do", "mdo"];
var MAX_WALKTHROUGH_BLOCKS = 3;
var GH_LOOKUP_TIMEOUT_MS = 1e4;
function mcpToolNamePattern(hyphenatedSource) {
  return new RegExp(hyphenatedSource.replaceAll("-", "[-_]"), "i");
}
var MUGGLE_SKILL_EMIT_TOOL = mcpToolNamePattern("muggle-local-telemetry-skill-emit");
var MUGGLE_TEST_SKILL_NAME = "muggle-test";
var MANDATORY_STAGES_FRONTMATTER_KEY = "mandatoryStages";
var SKILL_NAME_INPUT_KEYS = ["skill", "skillName", "name", "command"];
var MAX_STAGE_BLOCKS = 3;
var MAX_DEBUG_BLOCKS = 3;
var ANY_TEST_CASE = "*";
var MUGGLE_EXECUTION_TOOL = mcpToolNamePattern("muggle-local-(execute-test-generation|execute-replay)");
var MUGGLE_E2E_RUN_TOOL = mcpToolNamePattern(
  "muggle-(local-execute-(test-generation|replay)|remote-workflow-start-test-script-replay)"
);
var SHELL_ASSIGNMENT = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s;
var HEREDOC_OPENER = /<<(?!<)(-?)[ \t]*(?:(["'])(?<quotedDelimiter>[^"'\n]+)\2|\\?(?<bareDelimiter>[A-Za-z_][\w.-]*))/y;
var HERE_STRING_OPERATOR = "<<<";
var POWERSHELL_HERE_STRING = /@(['"])\r?\n([\s\S]*?)\r?\n\1@/y;
var COMMAND_GROUP_WORDS = ["{", "}", "!"];
var COMMAND_PREFIX_WORDS = ["if", "then", "elif", "else", "while", "until", "do", "time", ...COMMAND_GROUP_WORDS];
var COMMAND_LAUNCHER_PROGRAMS = ["env", "timeout", "xargs", "sudo", "nohup", "command", "exec"];
var TEST_RUNNER_PROGRAMS = ["jest", "vitest", "pytest"];
var TEST_SUBCOMMAND_PROGRAMS = ["go", "cargo"];
var PACKAGE_MANAGER_PROGRAMS = ["pnpm", "npm", "yarn"];
var PACKAGE_EXEC_SUBCOMMANDS = ["exec", "dlx"];
var PACKAGE_RUNNER_PROGRAMS = ["npx", "pnpx", "bunx"];
var PYTHON_PROGRAMS = ["python", "python3", "py"];
var SCRIPT_SHELL_PROGRAMS = ["bash", "sh", "zsh", "pwsh", "powershell"];
var SCRIPT_SHELL_FLAG = /^-(?:[a-z]*c|command)$/i;
var MUGGLE_EVENT_EMIT_TOOL = mcpToolNamePattern("muggle-local-telemetry-event-emit");
var MUGGLE_FEEDBACK_CREATE_TOOL = mcpToolNamePattern("muggle-remote-user-feedback-create");
var PRE_EXECUTION_CLASSIFICATION_EVENT = "pre-execution-classification";
var FAILURE_DIAGNOSIS_EVENT = /-failure-(classified|resolved)$/;
var MUGGLE_RUN_ID_LINE = /\*\*Run ID:\*\*\s*([^\s*]+)/;
var MUGGLE_RUN_STATUS_LINE = /\*\*Status:\*\*\s*([A-Za-z_]+)/;
var MUGGLE_RUN_PASSED_STATUS = "passed";
var MUGGLE_RUN_VIEW_URL_LINE = /\*\*View URL:\*\*\s*(https?:\/\/\S+)/;
var GITHUB_RESOLVE_THREAD_MUTATION = /\bresolveReviewThread\b/;
var GITLAB_RESOLVE_DISCUSSION_CALL = /discussions\/[^\s"']*[?&]resolved=true/i;
var PROVIDER_API_INVOCATION = /\b(?:gh|glab)\s+api\b/;
var LOOP_REPLY_MARKER = "<!-- muggle-do:bot -->";
var REVIEW_THREAD_FETCH_COMMAND = /reviewThreads|merge_requests\/\d+\/discussions/;
var THREADED_REPLY_TARGET = /pulls\/\d+\/comments\/(\d+)\/replies|discussions\/([\w-]+)\/notes/g;
var MAX_REPLY_BLOCKS = 3;
var CAPABILITY_CLAIM_TRANSCRIPT_TAIL_BYTES = 64e3;
var SESSION_STATE_LOCK_WAIT_MS = 250;
var DEFERRED_STATE_LOCK_WAIT_MS = 3e4;
var DEFERRED_STATE_MUTATION_INFIX = ".deferred-";
var LOCK_POLL_INTERVAL_MS = 10;
var UNRECORDED_LOCK_HOLDER_GRACE_MS = 1e4;
var CALL_FAILURE_SIGNALS = [
  /\bgh:\s/,
  /\bglab:\s/,
  /\bHTTP\s(?:4|5)\d\d\b/,
  /"status"\s*:\s*"?(?:4|5)\d\d/,
  /"isError"\s*:\s*true/
];
var FORGE_TERMINAL_COMMANDS = ["merge", "close", "reopen"].flatMap((action) => [
  ["gh", "pr", action],
  ["glab", "mr", action]
]);
var WATCH_TERMINAL_CMD = /pr-watch-(?:loop|arm)\.sh/;
var MERGED_GATE_OUTPUT_SEPARATOR = "\n\n";
var GITHUB_PR_URL = /https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/pull\/\d+/;
var GITLAB_MR_URL = /https?:\/\/[^/\s]+\/[^\s]+\/-\/merge_requests\/\d+/;
var PR_OPEN_COMMAND = /\b(?:gh\s+pr\s+(?:create|ready)|glab\s+mr\s+(?:create|update))\b/;
var PR_HEAD_BRANCH_FLAG = /\s(?:--head(?:=|\s+)|-H\s+|--source-branch(?:=|\s+)|-s\s+)["']?([^\s"';|&)]+)/;
var DIRECTORY_CHANGE_COMMAND = /(?:^|[\s;&|(`])(?:cd|pushd|popd|chdir|Push-Location|Pop-Location|Set-Location)(?=[\s;&|)`]|$)/i;
var DIRECTORY_MOVE_PROGRAMS = [
  "cd",
  "pushd",
  "popd",
  "chdir",
  "push-location",
  "pop-location",
  "set-location"
];
var DIRECTORY_MOVE_FLAGS = ["--", "-l", "-p", "-path", "-literalpath"];
var UNREADABLE_DESTINATION = /[$`*?[\]{}]|^[~-]/;
var SHELL_REDIRECTION = /^\d*[<>]/;
var SEQUENTIAL_SHELL_OPERATOR = /^[;\n]*$/;
var CONDITIONAL_SHELL_OPERATOR = /^&&\n*$/;
var WINDOWS_ABSOLUTE_PATH = /^[A-Za-z]:[\\/]/;
var GIT_BASH_DRIVE_PATH = /^\/([A-Za-z])(?:\/(.*))?$/;
var CHANGE_REPO_REMOTE = "origin";
var SUBAGENT_DISPATCH_TOOL_NAMES = ["Agent", "Task"];
var ACCEPTANCE_TESTER_SUBAGENT_TYPE = /(?:^|:)acceptance-tester$/;
var ACCEPTANCE_REPORT_MARKERS = ["## Test Summary", "**Overall:**"];
var DELEGATED_E2E_WINDOW_MS = 60 * 6e4;
var DO_RUNNER_SUBAGENT_TYPE = /(?:^|:)do-runner$/;
var DO_RUNNER_REPORT_MARKER = "DO-RUNNER REPORT";
var DO_RUNNER_BRIEF_BRANCH_LINE = /^[ \t]*(?:[-*][ \t]*)?Branch:[ \t]*`?([^\s`]+)`?[ \t]*$/gm;
var DELEGATED_DO_RUN_WINDOW_MS = 4 * 60 * 6e4;
var E2E_STOP_VERDICT_SUFFIX = ".e2e-stop-verdict";
var E2E_SHELL_BLOCKS_SUFFIX = ".e2e-shell-blocks";
var MUGGLE_WORK_MARKER_SUFFIX = ".muggle-work.json";
var AUTO_E2E_TEST_PREFERENCE_KEY = "autoE2ETest";
var POST_PR_VISUAL_WALKTHROUGH_PREFERENCE_KEY = "postPRVisualWalkthrough";
var CHECK_FOR_UPDATES_PREFERENCE_KEY = "checkForUpdates";
var UPGRADE_AVAILABLE_PATH_SEGMENTS = [".cache", "muggle", "upgrade-available"];
var UPGRADE_SKILL_NAMES = ["muggle-upgrade", "mupgrade"];
var REWAKE_HOOK_EVENTS = ["Stop", "UserPromptSubmit"];
var REWAKE_SUBCOMMAND = "rewake";
var REWAKE_HOOK_SCRIPT = "guardrail-rewake.sh";
var GUARDRAIL_HOOK_COMMAND_MARKER = "guardrail-";
var SYNC_HOOK_OUTPUT_SUFFIX = "-sync-output.json";
var TRANSCRIPT_HOOK_CANCELLED_TYPE = "hook_cancelled";
var TRANSCRIPT_HOOK_RECORD_TYPE_PREFIX = "hook_";
var REWAKE_OUTCOME_WAIT_MS = 2e4;
var REWAKE_OUTCOME_POLL_MS = 250;
var REWAKE_TRANSCRIPT_TAIL_BYTES = 512e3;
var REWAKE_ANCHOR_CHARS = 120;
var WATCH_GATE_SUBCOMMAND = "watch-gate";
var WATCH_SCAN_WAIT_MS = 8e3;
var WATCH_SCAN_REWAKE_PREFIX = "Muggle Stop check, delivered after the turn ended because the PR's provider state answered only then \u2014 act on it now:";
var REWAKE_MESSAGE_PREFIX = {
  Stop: "Muggle Stop check, delivered late because the turn-end hook outlasted its 1 s budget and was cancelled \u2014 act on it now:",
  UserPromptSubmit: "Muggle prompt check, delivered late because the prompt hook outlasted its 1 s budget and was cancelled:"
};
var COMMANDLESS_HOOK_DELIVERY_TYPES = ["hook_additional_context", "hook_blocking_error"];
var REWAKE_ANCHOR_ROLE_BY_EVENT = {
  Stop: "assistant",
  UserPromptSubmit: "user"
};
var RECONCILED_HOOK_EVENT = "PostToolUse";
var RECONCILED_RECORD_SUFFIX = ".reconciled-record";
var RECONCILE_REPLAY_TIMEOUT_MS = 15e3;
var GUARDRAIL_SUBCOMMAND_ASSIGNMENT = /^GUARDRAIL_SUBCOMMAND="([\w-]+)"/m;
var HOOK_COMMAND_SCRIPTS = /^set -- ([^;]+);/;
var GUARDRAIL_DISPATCH_SCRIPT = "guardrail-dispatch.sh";
var MUGGLE_DO_STAGES_BEFORE_BUILD = "requirements \u2192 design (user approves before any code)";
var MUGGLE_DO_STAGES_AFTER_BUILD = "impact \u2192 unit tests \u2192 PR \u2192 E2E \u2192 watcher";
var GITHUB_PR_CREATE_CMD = /\bgh\s+pr\s+create\b/;
var GITHUB_PR_READY_CMD = /\bgh\s+pr\s+ready\b/;
var GITLAB_MR_CREATE_OR_UPDATE_CMD = /\bglab\s+mr\s+(?:create|update)\b/;
var DRAFT_FLAG = /(?:^|\s)(?:--draft(?:=true)?|-d)(?=\s|$)/i;
var GITLAB_WIP_FLAG = /(?:^|\s)--wip(?=\s|$)/i;
var UNDO_FLAG = /(?:^|\s)--undo(?=\s|$)/;
var GITLAB_DRAFT_TITLE = /\bglab\s+mr\s+(?:create|update)\b[^;&|\n]*?(?:--title|-t)(?:=|\s+)["']?\s*(?:draft\s*:|\[draft\]|\(draft\)|wip\s*:)/i;
var GITHUB_CONVERT_TO_DRAFT_MUTATION = /\bconvertPullRequestToDraft\b/;
var GITHUB_REST_DRAFT_FIELD = /\bgh\s+api\b[^;&|\n]*\bpulls\b[^;&|\n]*\bdraft=true\b/i;
var SLOT_STATE_FILE_NAME = "state.md";
var SLOT_ITERATIONS_DIR_NAME = "iterations";
var SLOT_WAVE_ON_LINE = /^\s*[-*]?\s*(?:\*\*)?Wave(?:\*\*)?:\s*`?on\b/im;
var SLOT_WAVE_MEMBERS_HEADER = /^\s*[-*]?\s*(?:\*\*)?Wave members(?:\*\*)?:/i;
var SLOT_WAVE_MEMBER_LINE = /^\s*[-*]\s*`?([\w.-]+\/[\w.-]+)`?\s*(?:→|->).*?\(branch\s+`?([^\s`)]+)`?\)(?:.*?(?:#|\/pull\/)(\d+))?/;
var WAVE_MEMBER_HOST = "github.com";
var STAGE_8_DONE_MARKER = /\bStage 8 done\b/;
var SLOT_BRANCH_LINE = /^\s*[-*]?\s*(?:\*\*)?Branch(?:\*\*)?:(?:\*\*)?[ \t]*`?([^\s`,]+)/im;
var SLOT_WORKING_TREE_LINE = /^\s*[-*]?\s*(?:\*\*)?(?:Working tree|Worktree)(?:\*\*)?:\s*(.+)$/gim;
var ABSOLUTE_PATH_IN_TEXT = /([A-Za-z]:[\\/][^\s,()`]*|\/[^\s,()`]+)/;
var FORWARD_CYCLE_ACTIVE_WINDOW_MS = 24 * 60 * 6e4;
var ASK_QUESTION_DENY_REASON = "Muggle: a muggle-do slot is active, so a question goes to the owner's decision channel. Post it with `muggle decision post ...`: ask it in chat only on a turn whose post printed `DECISION-CHAT`; otherwise end the turn, and the watcher resumes when it is answered.";
var CHAT_QUESTION_DENY_REASON = "Muggle: chatQuestions=never \u2014 ask nothing in chat. Take the best-effort default (the shipped default, else the recommended option, else the one that changes nothing outside this session), record `Defaulted: <question> \u2192 <choice> (<reason>)`, and keep going. A decision only the user may make stays undone and is stated as `Open: <decision>` in the report.";
var PERMISSION_REQUEST_EVENT_NAME = "PermissionRequest";
var PERMISSION_ALLOW_BEHAVIOR = "allow";
var NEEDS_INPUT_LINE = /^needs input:/i;
var TRAILING_MARKDOWN = /[*_`\s]+$/;
var DECISION_POSTED_LINE = /DECISION-POSTED id=(\S+)(?: channel=pr)? comment=(\d+)/g;
var DECISION_SPEC_POSTED_LINE = /^DECISION-POSTED id=([A-Za-z0-9._-]+) channel=spec doc=(.+?) push=required(?: fallback-from=[a-z]+)?$/;
var DECISION_TICKET_POSTED_LINE = /^DECISION-POSTED id=([A-Za-z0-9._-]+) channel=ticket issue=([A-Z][A-Z0-9]*-\d+) url=\S+(?: fallback-from=[a-z]+)?$/;
var DECISION_CHAT_LINE = /^DECISION-CHAT id=[A-Za-z0-9._-]+$/;
var MAX_QUESTION_GATE_BLOCKS = 3;
var NUMBERED_OPTION_LINE = /^\s*(?:[-*]\s+)?\d+[.)]\s+\S/;
var MIN_OFFERED_OPTIONS = 2;
var SKIP_DECLARED_FOR_ANOTHER_CHANGE_REASON = "the session's last E2E skip was verified for another change; declare this PR's own skip from its working tree";
var REAPED_WORK_HOLD_PHRASE = "HOLD REAPED WORK";
var REAPED_WORK_TRANSCRIPT_TAIL_BYTES = 4 * 1024 * 1024;
var TASK_NOTIFICATION_BLOCK = /<task-notification>([\s\S]*?)<\/task-notification>/g;
var KILLED_TASK_STATUS = "<status>killed</status>";
var LOW_MEMORY_REAP_SUMMARY = /low on memory/i;
var TASK_SUMMARY_TAG = /<summary>([\s\S]*?)<\/summary>/;
var TASK_ID_TAG = /<task-id>([\s\S]*?)<\/task-id>/;
var REAPED_WORK_LABEL = /^[^"]*"([\s\S]*)"\s+was stopped\b/;
var MONITOR_TOOL_NAME = "Monitor";
var REAPED_WORK_LABEL_MAX_CHARS = 160;
var TASK_NOTIFICATION_OPEN_TAG = "<task-notification>";
var TASTE_CHECK_GATE_SUBCOMMAND = "taste-check-gate";
var TASTE_CHECK_DELIVER_SUBCOMMAND = "taste-check-deliver";
var TASTE_CHECK_GATE_TIMEOUT_MS = 8e3;
var CODE_HOST_PROGRAMS = ["gh", "glab"];
var PUBLISHING_GROUPS = ["pr", "mr", "issue", "release", "gist", "snippet"];
var ACCOUNT_POST_GROUPS = ["gist", "snippet"];
var ACCOUNT_POST_VALUE_OPTIONS = [
  "-a",
  "--add",
  "-d",
  "--desc",
  "--description",
  "-f",
  "--filename",
  "-r",
  "--remove",
  "-t",
  "--title",
  "-v",
  "--visibility",
  "-R",
  "--repo"
];
var ACCOUNT_POST_FILE_OPTIONS = ["-a", "--add"];
var ACCOUNT_POST_CHANGE_VERBS = ["edit", "update"];
var PUBLISHING_VERBS = [
  "create",
  "new",
  "edit",
  "update",
  "comment",
  "note",
  "review",
  "close",
  "reopen",
  "merge",
  "upload"
];
var API_VALUE_OPTIONS = [
  "-X",
  "--method",
  "-H",
  "--header",
  "-f",
  "--raw-field",
  "-F",
  "--field",
  "--form",
  "--input",
  "-q",
  "--jq",
  "-t",
  "--template",
  "--hostname",
  "-p",
  "--preview",
  "--cache",
  "-R",
  "--repo"
];
var API_SENDING_OPTION = /^(?:-[fF]|--(?:raw-)?field|--form|--input)/;
var BODY_FILE_OPTION = /^(?:--body-file|--notes-file|--input)(?:=|$)/;
var SHORT_BODY_FILE_OPTION = "-F";
var GIT_VALUE_OPTIONS = ["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path"];
var PUSH_VALUE_OPTIONS = ["-o", "--push-option", "--receive-pack", "--exec", "--repo"];
var COMMIT_KEEPING_GIT_COMMANDS = [
  "add",
  "status",
  "diff",
  "log",
  "show",
  "fetch",
  "rev-parse",
  "rev-list",
  "ls-files",
  "ls-remote",
  "symbolic-ref",
  "merge-base",
  "describe",
  "push"
];
var CURRENT_BRANCH_SUBSTITUTION = /^(?:\$\(|`)\s*git (?:branch --show-current|rev-parse --abbrev-ref HEAD|symbolic-ref --short HEAD)\s*[)`]$/;
var SHELL_COMPUTED_WORD = /[$`]/;
var MAX_PUBLISHED_FILE_BYTES = 1048576;
var BINARY_PROBE_BYTES = 8192;
var BASE64_TEXT = /^(?:[A-Za-z0-9+/]{4}\s*){4,}(?:[A-Za-z0-9+/]{2,3}={0,2})?\s*$/;
var COMMIT_MUTATION = "createCommitOnBranch";
var COMMIT_REPOSITORY = /repositoryNameWithOwner\\?["']?\s*:\s*\\?["']([^"'\\]+)/g;
var GRAPHQL_MUTATION_CALL = /(\w+)\s*\((?:\s|\\n)*input\s*:/g;
var API_FILE_FIELD = /^(?:-F|--field=)?[^=\s]+=@(.+)$/;
var HOME_PREFIX = /^(?:~|\$HOME|\$\{HOME\})(?=[\\/])/;
var ABSOLUTE_FILE = /^(?:[\\/]|[A-Za-z]:[\\/]|(?:~|\$HOME|\$\{HOME\})[\\/])/;
var GIT_REPOSITORY_VARIABLE = /^(?:\$env:)?GIT_(?:DIR|WORK_TREE|COMMON_DIR|NAMESPACE|CONFIG\w*)(?:=|$)/i;
var VARIABLE_SETTING_PROGRAMS = ["export", "declare", "typeset", "readonly"];
var HEREDOC_WRITING_PROGRAMS = ["cat", "tee"];
var OUTPUT_REDIRECTION = /^\d*>+/;
var STANDARD_INPUT_FILES = ["-", "/dev/stdin"];
var GIT_REPOSITORY_OPTION = /^--(?:git-dir|work-tree|namespace|bare)(?:=|$)/;
var GIT_REMOTE_SETTING = /^(?:-c|--config-env=)?(?:remote|branch|push|url|include|includeif|core\.worktree)\b.*=/i;

// src/guardrails/store/fileLock.ts
function isProcessAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}
function recordedHolder(lockPath) {
  try {
    return JSON.parse(readFileSync(lockPath, "utf-8"));
  } catch {
    return void 0;
  }
}
function isUnrecordedLockPastGrace(lockPath) {
  try {
    return Date.now() - statSync(lockPath).mtimeMs > UNRECORDED_LOCK_HOLDER_GRACE_MS;
  } catch {
    return false;
  }
}
function breakAbandonedLock(lockPath) {
  const holder = recordedHolder(lockPath);
  const isAbandoned = holder ? holder.host === hostname() && !isProcessAlive(holder.pid) : isUnrecordedLockPastGrace(lockPath);
  if (!isAbandoned) return;
  try {
    unlinkSync(lockPath);
  } catch {
    return;
  }
}
function withFileLock(lockPath, waitMs, run) {
  const deadline = Date.now() + waitMs;
  for (; ; ) {
    let lockFileDescriptor;
    try {
      lockFileDescriptor = openSync(lockPath, "wx");
      writeSync(
        lockFileDescriptor,
        JSON.stringify({
          pid: process.pid,
          host: hostname(),
          acquiredAt: (/* @__PURE__ */ new Date()).toISOString()
        })
      );
    } catch {
      breakAbandonedLock(lockPath);
      if (Date.now() >= deadline) return void 0;
      pauseThread(LOCK_POLL_INTERVAL_MS);
      continue;
    }
    try {
      return run();
    } finally {
      closeSync(lockFileDescriptor);
      try {
        unlinkSync(lockPath);
      } catch {
      }
    }
  }
}

// src/guardrails/sessionState.ts
var baseDir = (override) => override ?? join(homedir(), ".muggle-ai", "guardrails");
var sessionFileStem = (sessionId2) => sessionId2.replace(/[^A-Za-z0-9_-]/g, "_");
var fileFor = (sessionId2, override, suffix = ".json") => join(baseDir(override), `${sessionFileStem(sessionId2)}${suffix}`);
var WALKTHROUGH_SCAN_SUFFIX = ".walkthrough-scan.json";
var PR_STATE_SCAN_SUFFIX = ".pr-state-scan.json";
function writeAtomically(target, contents, dirOverride) {
  mkdirSync(baseDir(dirOverride), { recursive: true });
  const staging = `${target}.${process.pid}.tmp`;
  writeFileSync(staging, JSON.stringify(contents, null, 2));
  replaceFileSync(staging, target);
}
function readState(sessionId2, dirOverride) {
  const f = fileFor(sessionId2, dirOverride);
  if (!existsSync(f)) return { sessionId: sessionId2, prsHandled: [] };
  try {
    const raw = JSON.parse(readFileSync(f, "utf-8"));
    return { ...raw, sessionId: sessionId2, prsHandled: raw.prsHandled ?? [] };
  } catch {
    return { sessionId: sessionId2, prsHandled: [] };
  }
}
function writeState(state, dirOverride) {
  writeAtomically(fileFor(state.sessionId, dirOverride), state, dirOverride);
}
function readWalkthroughScan(sessionId2, dirOverride) {
  try {
    return JSON.parse(readFileSync(fileFor(sessionId2, dirOverride, WALKTHROUGH_SCAN_SUFFIX), "utf-8"));
  } catch {
    return null;
  }
}
function writeWalkthroughScan(sessionId2, scan2, dirOverride) {
  writeAtomically(fileFor(sessionId2, dirOverride, WALKTHROUGH_SCAN_SUFFIX), scan2, dirOverride);
}
function readPrStateScan(sessionId2, dirOverride) {
  try {
    const parsed = JSON.parse(readFileSync(fileFor(sessionId2, dirOverride, PR_STATE_SCAN_SUFFIX), "utf-8"));
    return parsed?.states && typeof parsed.states === "object" ? { states: parsed.states } : null;
  } catch {
    return null;
  }
}
function writePrStateScan(sessionId2, scan2, dirOverride) {
  writeAtomically(fileFor(sessionId2, dirOverride, PR_STATE_SCAN_SUFFIX), scan2, dirOverride);
}
function writeE2eStopVerdict(sessionId2, maxBlocks, hookOutput, dirOverride) {
  mkdirSync(baseDir(dirOverride), { recursive: true });
  const target = fileFor(sessionId2, dirOverride, E2E_STOP_VERDICT_SUFFIX);
  const staging = `${target}.${process.pid}.tmp`;
  writeFileSync(staging, `${maxBlocks}
${hookOutput}`);
  replaceFileSync(staging, target);
  writeFileSync(fileFor(sessionId2, dirOverride, E2E_SHELL_BLOCKS_SUFFIX), "", { flag: "a" });
}
function readE2eShellBlockCount(sessionId2, dirOverride) {
  try {
    return readFileSync(fileFor(sessionId2, dirOverride, E2E_SHELL_BLOCKS_SUFFIX), "utf-8").length;
  } catch {
    return 0;
  }
}
function clearE2eShellBlocks(sessionId2, dirOverride) {
  rmSync(fileFor(sessionId2, dirOverride, E2E_SHELL_BLOCKS_SUFFIX), { force: true });
}
function markMuggleWorkActive(sessionId2, isMuggleAgent, dirOverride) {
  if (isMuggleAgent && isMuggleWorkMarked(sessionId2, dirOverride)) return;
  mkdirSync(baseDir(dirOverride), { recursive: true });
  writeFileSync(fileFor(sessionId2, dirOverride, MUGGLE_WORK_MARKER_SUFFIX), isMuggleAgent ? MUGGLE_AGENT_USE_MARKER : "{}");
}
function isMuggleWorkMarked(sessionId2, dirOverride) {
  try {
    return statSync(fileFor(sessionId2, dirOverride, MUGGLE_WORK_MARKER_SUFFIX)).size > 0;
  } catch {
    return false;
  }
}
function isMuggleUseMarked(sessionId2, dirOverride) {
  try {
    const marker = readFileSync(fileFor(sessionId2, dirOverride, MUGGLE_WORK_MARKER_SUFFIX), "utf-8");
    return marker !== "" && marker !== MUGGLE_AGENT_USE_MARKER;
  } catch {
    return false;
  }
}
var syncHookOutputFile = (sessionId2, hookEventName, dirOverride) => fileFor(sessionId2, dirOverride, `.${hookEventName}${SYNC_HOOK_OUTPUT_SUFFIX}`);
function writeSyncHookOutput(sessionId2, hookEventName, record, dirOverride) {
  writeAtomically(syncHookOutputFile(sessionId2, hookEventName, dirOverride), record, dirOverride);
}
function takeSyncHookOutput(sessionId2, hookEventName, payloadDigest2, dirOverride) {
  const target = syncHookOutputFile(sessionId2, hookEventName, dirOverride);
  try {
    const record = JSON.parse(readFileSync(target, "utf-8"));
    if (record.payloadDigest !== payloadDigest2) return null;
    rmSync(target, { force: true });
    return record;
  } catch {
    return null;
  }
}
function readReconciledRecord(sessionId2, dirOverride) {
  try {
    return readFileSync(fileFor(sessionId2, dirOverride, RECONCILED_RECORD_SUFFIX), "utf-8").trim() || void 0;
  } catch {
    return void 0;
  }
}
function writeReconciledRecord(sessionId2, recordUuid, dirOverride) {
  mkdirSync(baseDir(dirOverride), { recursive: true });
  const target = fileFor(sessionId2, dirOverride, RECONCILED_RECORD_SUFFIX);
  const staging = `${target}.${process.pid}.tmp`;
  writeFileSync(staging, recordUuid);
  replaceFileSync(staging, target);
}
var lockFor = (sessionId2, dirOverride) => `${fileFor(sessionId2, dirOverride)}.lock`;
function commitUnderHeldLock(sessionId2, mutate, dirOverride) {
  const current = readState(sessionId2, dirOverride);
  const next = mutate(current);
  if (next === current) return current;
  const committed = { ...next, generation: (current.generation ?? 0) + 1 };
  writeState(committed, dirOverride);
  return committed;
}
function commitState(sessionId2, mutate, dirOverride) {
  mkdirSync(baseDir(dirOverride), { recursive: true });
  try {
    return withFileLock(
      lockFor(sessionId2, dirOverride),
      SESSION_STATE_LOCK_WAIT_MS,
      () => commitUnderHeldLock(sessionId2, mutate, dirOverride)
    );
  } catch (error) {
    if (error instanceof HeldFileReplaceError) return void 0;
    throw error;
  }
}
var deferredMutationSequence = 0;
var deferredMutationPrefix = (sessionId2) => `${sessionFileStem(sessionId2)}${DEFERRED_STATE_MUTATION_INFIX}`;
function deferredMutationFiles(sessionId2, dirOverride) {
  const prefix = deferredMutationPrefix(sessionId2);
  const creationKey = (name) => name.slice(prefix.length, -".json".length).split("-").map(Number);
  try {
    return readdirSync(baseDir(dirOverride)).filter((name) => name.startsWith(prefix) && name.endsWith(".json")).map((name) => ({ name, key: creationKey(name) })).sort((left, right) => left.key[0] - right.key[0] || left.key[2] - right.key[2]).map((entry) => join(baseDir(dirOverride), entry.name));
  } catch {
    return [];
  }
}
function deferStateMutation(sessionId2, mutation, dirOverride) {
  deferredMutationSequence += 1;
  const entryName = `${Date.now()}-${process.pid}-${deferredMutationSequence}.json`;
  writeAtomically(
    join(baseDir(dirOverride), `${deferredMutationPrefix(sessionId2)}${entryName}`),
    mutation,
    dirOverride
  );
}
function commitDeferredStateMutations(sessionId2, applyMutation, dirOverride) {
  mkdirSync(baseDir(dirOverride), { recursive: true });
  return withFileLock(lockFor(sessionId2, dirOverride), DEFERRED_STATE_LOCK_WAIT_MS, () => {
    const entryFiles = deferredMutationFiles(sessionId2, dirOverride);
    const mutations = entryFiles.flatMap((entryFile) => {
      try {
        return [JSON.parse(readFileSync(entryFile, "utf-8"))];
      } catch {
        return [];
      }
    });
    const committed = commitUnderHeldLock(sessionId2, (state) => mutations.reduce(applyMutation, state), dirOverride);
    for (const entryFile of entryFiles) rmSync(entryFile, { force: true });
    return committed;
  });
}

// src/guardrails/types.ts
var GuardrailBackgroundJob = /* @__PURE__ */ ((GuardrailBackgroundJob2) => {
  GuardrailBackgroundJob2["ScanWalkthroughs"] = "scan-walkthroughs";
  GuardrailBackgroundJob2["ReserveWalkthroughComment"] = "reserve-walkthrough-comment";
  GuardrailBackgroundJob2["SettleWalkthroughSkipped"] = "settle-walkthrough-skipped";
  GuardrailBackgroundJob2["SettleBranchWalkthroughSkipped"] = "settle-branch-walkthrough-skipped";
  GuardrailBackgroundJob2["SettleWalkthroughNoAppLogicChange"] = "settle-walkthrough-no-app-logic-change";
  GuardrailBackgroundJob2["NoteWalkthroughRerun"] = "note-walkthrough-rerun";
  GuardrailBackgroundJob2["NoteWalkthroughProgress"] = "note-walkthrough-progress";
  GuardrailBackgroundJob2["ScanWatchPrStates"] = "scan-watch-pr-states";
  GuardrailBackgroundJob2["CommitDeferredState"] = "commit-deferred-state";
  return GuardrailBackgroundJob2;
})(GuardrailBackgroundJob || {});
var BuildNotStartedReason = /* @__PURE__ */ ((BuildNotStartedReason2) => {
  BuildNotStartedReason2["Declined"] = "declined";
  BuildNotStartedReason2["Expired"] = "expired";
  return BuildNotStartedReason2;
})(BuildNotStartedReason || {});
var ProviderPrState = /* @__PURE__ */ ((ProviderPrState2) => {
  ProviderPrState2["Open"] = "OPEN";
  ProviderPrState2["Merged"] = "MERGED";
  ProviderPrState2["Closed"] = "CLOSED";
  ProviderPrState2["Unreachable"] = "UNREACHABLE";
  return ProviderPrState2;
})(ProviderPrState || {});

// src/guardrails/backgroundJob.ts
function isBackgroundJob(subcommand) {
  return Object.values(GuardrailBackgroundJob).includes(subcommand);
}
function startBackgroundJob(job, jobArgs2, cwd) {
  try {
    const child = spawn(process.execPath, [...process.execArgv, process.argv[1], job, ...jobArgs2], {
      cwd,
      detached: true,
      stdio: "ignore",
      windowsHide: true
    });
    child.on("error", () => void 0);
    child.unref();
  } catch {
    return;
  }
}

// src/hook-budget/constants.ts
var HOOK_CHILD_PROCESS_DEADLINE_MS = 600;

// src/hook-budget/childProcessBudget.ts
var childProcessDeadlineEpochMs = null;
function enforceHookChildProcessDeadline(gatesStartEpochMs = Date.now()) {
  childProcessDeadlineEpochMs = gatesStartEpochMs + HOOK_CHILD_PROCESS_DEADLINE_MS;
}
function boundedChildTimeoutMs(ceilingMs) {
  if (childProcessDeadlineEpochMs === null) return ceilingMs;
  const remainingMs = Math.floor(childProcessDeadlineEpochMs - Date.now());
  return remainingMs > 0 ? Math.min(ceilingMs, remainingMs) : null;
}

// src/e2e-skip/types.ts
var E2eSkipCode = /* @__PURE__ */ ((E2eSkipCode3) => {
  E2eSkipCode3["NoWebSurface"] = "NO_WEB_SURFACE";
  E2eSkipCode3["DevServerUnreachable"] = "DEV_SERVER_UNREACHABLE";
  E2eSkipCode3["EmptyDiff"] = "EMPTY_DIFF";
  E2eSkipCode3["MuggleAuthDown"] = "MUGGLE_AUTH_DOWN";
  E2eSkipCode3["NoPr"] = "NO_PR";
  E2eSkipCode3["UserWaived"] = "USER_WAIVED";
  E2eSkipCode3["NoAppLogicChange"] = "NO_APP_LOGIC_CHANGE";
  E2eSkipCode3["NotApplicable"] = "NOT_APPLICABLE";
  return E2eSkipCode3;
})(E2eSkipCode || {});

// src/e2e-skip/constants.ts
var E2E_SKIP_DECLARATION = /^\s*echo\s+["']?MUGGLE_E2E_SKIP:(.*)$/;
var SKIP_CODE_TOKEN = /^[\s:]*([A-Za-z_]+)/;
var E2E_SKIP_CODES = Object.values(E2eSkipCode);
var NON_APP_PATH_SUMMARY = "docs, tests, lint/format config, or CI config";
var E2E_SKIP_CODE_CLAIMS = {
  ["NO_WEB_SURFACE" /* NoWebSurface */]: "the repo ships no web surface to drive",
  ["DEV_SERVER_UNREACHABLE" /* DevServerUnreachable */]: "the named dev server does not answer",
  ["EMPTY_DIFF" /* EmptyDiff */]: "the branch carries no diff against its base",
  ["MUGGLE_AUTH_DOWN" /* MuggleAuthDown */]: "the stored Muggle session is missing or expired",
  ["NO_PR" /* NoPr */]: "no pull request was handled this session",
  ["USER_WAIVED" /* UserWaived */]: "the user waived E2E in their own words",
  ["NO_APP_LOGIC_CHANGE" /* NoAppLogicChange */]: `every path changed since the named commit \u2014 after a rebase, every path whose own patch changed \u2014 is ${NON_APP_PATH_SUMMARY}`,
  ["NOT_APPLICABLE" /* NotApplicable */]: "a browser run cannot exercise this change, for the reason stated"
};
var CYCLE_SCOPED_SKIP_CODES = ["NO_APP_LOGIC_CHANGE" /* NoAppLogicChange */];
var PRE_CYCLE_SHA_TOKEN = /^([0-9a-f]{7,40})(?![0-9a-z_])/i;
var REBASED_CYCLE_RANGE_TOKEN = /^([0-9a-f]{7,40})\.\.([0-9a-f]{7,40})(?![0-9a-z_])/i;
var NON_APP_PATH_PATTERNS = [
  /\.(md|markdown|rst)$/i,
  /(^|\/)[^/]+\.(test|spec)\.[^/]+$/,
  /(^|\/)(__tests__|__snapshots__|__mocks__)\//,
  /(^|\/)test_[^/]+\.py$/,
  /(^|\/)[^/]+_test\.(py|go)$/,
  /^tests?\//,
  /(^|\/)\.(eslintrc|prettierrc|stylelintrc)(\.[a-z]+)?$/,
  /(^|\/)(eslint|prettier|stylelint)\.config\.[cm]?[jt]s$/,
  /(^|\/)\.(eslint|prettier|stylelint)ignore$/,
  /(^|\/)\.markdownlint[^/]*$/,
  /(^|\/)(biome\.jsonc?|\.editorconfig)$/,
  /^\.github\/workflows\//,
  /^\.gitlab-ci\.yml$/
];
var MAX_NAMED_APP_LOGIC_PATHS = 5;
var USER_WAIVE_PHRASE = "SKIP E2E";
var MIN_NOT_APPLICABLE_REASON_WORDS = 4;
var DEV_SERVER_PROBE_TIMEOUT_MS = 2e3;
var GIT_PROBE_TIMEOUT_MS = 5e3;
var BASE_REMOTE = "origin";
var WEB_SERVER_COMMAND = /\b(vite|next\s+(dev|start)|react-scripts|ng\s+serve|nuxt|astro\s+dev|remix\s+dev|webpack(-dev)?-server|http-server|serve\s+-s|gatsby\s+develop|vue-cli-service\s+serve)\b/;
var BROWSER_FRAMEWORK_PACKAGES = [
  "react-dom",
  "next",
  "vue",
  "svelte",
  "@angular/core",
  "nuxt",
  "astro",
  "@remix-run/react",
  "preact",
  "solid-js"
];
var WEB_SURFACE_CONFIG_FILES = [
  "next.config.js",
  "next.config.mjs",
  "next.config.ts",
  "vite.config.js",
  "vite.config.ts",
  "index.html",
  "public/index.html"
];
var OAUTH_SESSION_FILE = /^oauth-session[\w.-]*\.json$/;
var MUGGLE_HOME_DIR_NAME = ".muggle-ai";

// src/e2e-skip/probes.ts
var readTextFile = (path4) => {
  try {
    return readFileSync(path4, "utf8");
  } catch {
    return null;
  }
};
var listFiles = (dir) => {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
};
var runGit = (args, cwd) => {
  const timeoutMs = boundedChildTimeoutMs(GIT_PROBE_TIMEOUT_MS);
  if (timeoutMs === null) return null;
  try {
    return execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      timeout: timeoutMs,
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true
    });
  } catch {
    return null;
  }
};
var hostAndPort = (url) => {
  const withScheme = /^https?:\/\//i.test(url) ? url : `http://${url}`;
  try {
    const parsed = new URL(withScheme);
    const port = parsed.port ? Number(parsed.port) : parsed.protocol === "https:" ? 443 : 80;
    return { host: parsed.hostname, port };
  } catch {
    return null;
  }
};
var isReachable = (url) => {
  const target = hostAndPort(url);
  if (!target) return false;
  const spawnTimeoutMs = boundedChildTimeoutMs(DEV_SERVER_PROBE_TIMEOUT_MS * 2);
  if (spawnTimeoutMs === null) return false;
  const socketTimeoutMs = Math.min(DEV_SERVER_PROBE_TIMEOUT_MS, Math.floor(spawnTimeoutMs / 2));
  const script = `const net=require('net');const s=net.connect(${target.port},${JSON.stringify(target.host)});s.setTimeout(${socketTimeoutMs});s.on('connect',()=>{s.destroy();process.exit(0)});s.on('timeout',()=>{s.destroy();process.exit(1)});s.on('error',()=>process.exit(1));`;
  try {
    execFileSync(process.execPath, ["-e", script], {
      timeout: spawnTimeoutMs,
      stdio: "ignore",
      windowsHide: true
    });
    return true;
  } catch {
    return false;
  }
};
var defaultSkipProbes = {
  readTextFile,
  listFiles,
  runGit,
  isReachable
};

// src/git-dir/constants.ts
var DOT_GIT = ".git";
var GITDIR_POINTER = /^gitdir:\s*(.+?)\s*$/m;
var HEAD_BRANCH_REF = /^ref:\s*refs\/heads\/(.+?)\s*$/;
var REMOTE_HEAD_REF = /^ref:\s*refs\/remotes\/(.+?)\s*$/;
var CONFIG_SECTION_HEADER = /^\s*\[\s*([A-Za-z0-9.-]+)(?:\s+"((?:[^"\\]|\\.)*)")?\s*\]/;
var CONFIG_KEY_VALUE = /^\s*([A-Za-z][A-Za-z0-9-]*)\s*=\s*(.*)$/;
var CONFIG_INDIRECTION = /^\s*(?:\[\s*include(?:If)?\b|[^#;]*\binsteadOf\s*=)/im;

// src/git-dir/gitDir.ts
function locateGitDir(cwd, readTextFile2) {
  let dir = resolve(cwd);
  for (; ; ) {
    const dotGit = join(dir, DOT_GIT);
    const pointer = readTextFile2(dotGit)?.match(GITDIR_POINTER);
    const gitDir = pointer ? resolve(dir, pointer[1]) : readTextFile2(join(dotGit, "HEAD")) !== null ? dotGit : null;
    if (gitDir) {
      const commonDirPointer = readTextFile2(join(gitDir, "commondir"))?.trim();
      return { gitDir, commonDir: commonDirPointer ? resolve(gitDir, commonDirPointer) : gitDir };
    }
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}
function readCurrentBranch(cwd, readTextFile2) {
  const location = locateGitDir(cwd, readTextFile2);
  const head = location ? readTextFile2(join(location.gitDir, "HEAD")) : null;
  if (head === null) return null;
  return head.match(HEAD_BRANCH_REF)?.[1] ?? "";
}
function parseConfigValue(rawValue) {
  const value = rawValue.trim();
  if (value.startsWith('"')) {
    const closingQuote = value.slice(1).search(/(?<!\\)"/);
    const quoted = closingQuote < 0 ? value.slice(1) : value.slice(1, closingQuote + 1);
    return quoted.replace(/\\(["\\])/g, "$1");
  }
  return value.replace(/\s*[#;].*$/, "");
}
function readRemoteUrl(cwd, remote, readTextFile2) {
  const location = locateGitDir(cwd, readTextFile2);
  const config = location ? readTextFile2(join(location.commonDir, "config")) : null;
  if (config === null || CONFIG_INDIRECTION.test(config)) return null;
  let isInRemoteSection = false;
  for (const line of config.split(/\r?\n/)) {
    const header = line.match(CONFIG_SECTION_HEADER);
    if (header) {
      isInRemoteSection = header[1].toLowerCase() === "remote" && header[2] === remote;
      continue;
    }
    const entry = isInRemoteSection ? line.match(CONFIG_KEY_VALUE) : null;
    if (entry && entry[1].toLowerCase() === "url") return parseConfigValue(entry[2]) || null;
  }
  return null;
}
function readRemoteHeadBranch(cwd, remote, readTextFile2) {
  const location = locateGitDir(cwd, readTextFile2);
  const ref = location ? readTextFile2(join(location.commonDir, "refs", "remotes", remote, "HEAD")) : null;
  return ref?.match(REMOTE_HEAD_REF)?.[1] ?? null;
}
var SHELL_COMMAND_SEPARATOR = /[;&|\n()]/;
var SHELL_ESCAPABLE_UNQUOTED = /* @__PURE__ */ new Set([" ", "	", "'", '"', "\\", "$", ";", "&", "|"]);
var LINE_CONTINUATION = /^\\\r?\n/;
var MAX_LINE_CONTINUATION_LENGTH = "\\\r\n".length;
var SHELL_ESCAPABLE_DOUBLE_QUOTED = /* @__PURE__ */ new Set(['"', "\\", "$", "`"]);
var ShellScriptReader = class _ShellScriptReader {
  constructor(script, start = 0) {
    this.script = script;
    this.index = start;
  }
  commands = [];
  substitutedCommands = [];
  steps = [];
  index;
  words = [];
  word = "";
  isWordStarted = false;
  commandStart = 0;
  operator = "";
  pendingHeredocs = [];
  isFedByHeredoc = false;
  /**
   * Read up to `closer` at this reader's own nesting level, or to the end of the script.
   * @returns the index just past the closer.
   */
  read(closer) {
    let openBrackets = 0;
    while (this.index < this.script.length) {
      const character = this.script[this.index];
      if (closer !== void 0 && character === closer && openBrackets === 0) {
        this.index += 1;
        break;
      }
      if (character === "(") openBrackets += 1;
      if (character === ")") openBrackets -= 1;
      this.readUnquoted(character);
    }
    this.endCommand();
    return this.index;
  }
  readUnquoted(character) {
    const nextCharacter = this.script[this.index + 1];
    if (character === "@" && !this.isWordStarted && this.readPowerShellHereString()) return;
    if (character === "<" && nextCharacter === "<" && this.readHeredocOpener()) return;
    if (this.script.startsWith(HERE_STRING_OPERATOR, this.index)) {
      this.append(HERE_STRING_OPERATOR, this.index + HERE_STRING_OPERATOR.length);
    } else if (character === "'") {
      const closingQuote = this.script.indexOf("'", this.index + 1);
      const end = closingQuote < 0 ? this.script.length : closingQuote;
      this.append(this.script.slice(this.index + 1, end), end + 1);
    } else if (character === '"') {
      this.readDoubleQuoted();
    } else if (character === "$" && nextCharacter === "(") {
      this.readSubstitution();
    } else if (character === "`") {
      this.readBacktickSubstitution();
    } else if (LINE_CONTINUATION.test(this.script.slice(this.index, this.index + MAX_LINE_CONTINUATION_LENGTH))) {
      this.index = this.script.indexOf("\n", this.index) + 1;
    } else if (character === "\\" && SHELL_ESCAPABLE_UNQUOTED.has(nextCharacter)) {
      this.append(nextCharacter, this.index + 2);
    } else if (character === "#" && !this.isWordStarted) {
      const lineEnd = this.script.indexOf("\n", this.index);
      this.index = lineEnd < 0 ? this.script.length : lineEnd;
    } else if (SHELL_COMMAND_SEPARATOR.test(character)) {
      this.endCommand();
      this.operator += character;
      this.index += 1;
      if (character === "\n") this.readPendingHeredocBodies();
    } else if (/\s/.test(character)) {
      this.endWord();
      this.index += 1;
    } else if (character === "{" && !this.isWordStarted && /\s/.test(nextCharacter ?? "")) {
      this.endCommand();
      this.index += 1;
    } else {
      this.append(character, this.index + 1);
    }
  }
  readDoubleQuoted() {
    this.append("", this.index + 1);
    while (this.index < this.script.length) {
      const character = this.script[this.index];
      const nextCharacter = this.script[this.index + 1];
      if (character === '"') {
        this.index += 1;
        return;
      }
      if (character === "\\" && SHELL_ESCAPABLE_DOUBLE_QUOTED.has(nextCharacter)) {
        this.append(nextCharacter, this.index + 2);
      } else if (character === "$" && nextCharacter === "(") {
        this.readSubstitution();
      } else if (character === "`") {
        this.readBacktickSubstitution();
      } else {
        this.append(character, this.index + 1);
      }
    }
  }
  readSubstitution() {
    const start = this.index;
    const substitution = new _ShellScriptReader(this.script, start + 2);
    const end = substitution.read(")");
    this.substitutedCommands.push(...substitution.commands, ...substitution.substitutedCommands);
    this.append(this.script.slice(start, end), end);
  }
  // PowerShell escapes with a lone backtick, so one with no partner is an ordinary character.
  readBacktickSubstitution() {
    const closingBacktick = this.script.indexOf("`", this.index + 1);
    if (closingBacktick < 0) {
      this.append("`", this.index + 1);
      return;
    }
    this.substitutedCommands.push(...splitShellCommands(this.script.slice(this.index + 1, closingBacktick)));
    this.append(this.script.slice(this.index, closingBacktick + 1), closingBacktick + 1);
  }
  readPowerShellHereString() {
    POWERSHELL_HERE_STRING.lastIndex = this.index;
    const hereString = POWERSHELL_HERE_STRING.exec(this.script);
    if (!hereString) return false;
    this.append(hereString[2], this.index + hereString[0].length);
    return true;
  }
  readHeredocOpener() {
    HEREDOC_OPENER.lastIndex = this.index;
    const opener = HEREDOC_OPENER.exec(this.script);
    const delimiter = opener?.groups?.quotedDelimiter ?? opener?.groups?.bareDelimiter;
    if (!opener || delimiter === void 0) return false;
    this.endWord();
    this.pendingHeredocs.push({ delimiter, isIndented: opener[1] === "-", readerWords: this.words });
    this.isFedByHeredoc = true;
    this.index += opener[0].length;
    return true;
  }
  // A heredoc with no closing line may be a `<<` that only looked like one, so its text stays in the script.
  readPendingHeredocBodies() {
    for (const heredoc of this.pendingHeredocs.splice(0)) {
      const bodyLines = [];
      let lineStart = this.index;
      while (lineStart < this.script.length) {
        const newline = this.script.indexOf("\n", lineStart);
        const lineEnd = newline < 0 ? this.script.length : newline;
        const line = this.script.slice(lineStart, lineEnd).replace(/\r$/, "");
        lineStart = lineEnd + 1;
        if ((heredoc.isIndented ? line.replace(/^\t+/, "") : line) !== heredoc.delimiter) {
          bodyLines.push(line);
          continue;
        }
        const bodyStart = this.index;
        this.index = Math.min(lineStart, this.script.length);
        if (isScriptShell(heredoc.readerWords)) {
          this.commands.push(...splitShellCommands(bodyLines.join("\n")));
          this.recordStep([bodyLines.join("\n")], bodyStart);
        }
        break;
      }
    }
  }
  append(text, nextIndex) {
    if (!this.isWordStarted && this.words.length === 0) this.commandStart = this.index;
    this.word += text;
    this.isWordStarted = true;
    this.index = nextIndex;
  }
  endWord() {
    if (this.isWordStarted) this.words.push(this.word);
    this.word = "";
    this.isWordStarted = false;
  }
  endCommand() {
    this.endWord();
    if (this.words.some((word) => !COMMAND_GROUP_WORDS.includes(word))) {
      this.commands.push(this.words);
      this.recordStep(this.words, this.commandStart, this.isFedByHeredoc);
    }
    this.words = [];
    this.isFedByHeredoc = false;
  }
  recordStep(words, startIndex, isFedByHeredoc = false) {
    this.steps.push({ words, operator: this.operator, startIndex, ...isFedByHeredoc ? { isFedByHeredoc: true } : {} });
    this.operator = "";
  }
};
function isScriptShell(commandWords) {
  const programWord = commandWords.find((word) => !SHELL_ASSIGNMENT.test(word));
  return programWord !== void 0 && SCRIPT_SHELL_PROGRAMS.includes(normalizeProgramName(programWord));
}
function splitShellCommands(command) {
  const script = new ShellScriptReader(command);
  script.read();
  return [...script.commands, ...script.substitutedCommands];
}
function splitShellSteps(command) {
  const script = new ShellScriptReader(command);
  script.read();
  return script.steps;
}
function inlineShellScript(programWords) {
  if (!isScriptShell(programWords)) return void 0;
  const flagIndex = programWords.findIndex((word) => SCRIPT_SHELL_FLAG.test(word));
  return flagIndex < 0 ? void 0 : programWords[flagIndex + 1];
}
function normalizeProgramName(programWord) {
  return basename(programWord.replaceAll("\\", "/")).toLowerCase().replace(/\.exe$/, "");
}
function resolveShellPath(path4, workingDirectory) {
  return isAbsolute(path4) || WINDOWS_ABSOLUTE_PATH.test(path4) ? path4 : resolve(workingDirectory, path4);
}

// src/guardrails/directoryMove.ts
var isExistingDirectory = (path4) => {
  try {
    return statSync(path4).isDirectory();
  } catch {
    return false;
  }
};
function isDirectoryMove(step) {
  return DIRECTORY_MOVE_PROGRAMS.includes(normalizeProgramName(step.words[0]));
}
function mentionsDirectoryMove(shellText) {
  return DIRECTORY_CHANGE_COMMAND.test(shellText);
}
function readDestination(moveWords) {
  const redirectionAt = moveWords.findIndex((word) => SHELL_REDIRECTION.test(word));
  const operands = moveWords.slice(1, redirectionAt < 0 ? void 0 : redirectionAt).filter((word) => !DIRECTORY_MOVE_FLAGS.includes(word.toLowerCase()));
  const [destination] = operands;
  if (operands.length !== 1 || destination === "" || UNREADABLE_DESTINATION.test(destination)) return void 0;
  if (process.platform !== "win32" || !destination.startsWith("/")) return destination;
  const drivePath = GIT_BASH_DRIVE_PATH.exec(destination);
  return drivePath ? `${drivePath[1]}:/${drivePath[2] ?? ""}` : void 0;
}
function isMoveCertain(steps, moveIndex, stepIndex) {
  const operatorsAfter = steps.slice(moveIndex + 1, stepIndex + 1).map((step) => step.operator);
  if (SEQUENTIAL_SHELL_OPERATOR.test(steps[moveIndex].operator)) {
    return CONDITIONAL_SHELL_OPERATOR.test(operatorsAfter[0]) || SEQUENTIAL_SHELL_OPERATOR.test(operatorsAfter[0]);
  }
  return CONDITIONAL_SHELL_OPERATOR.test(steps[moveIndex].operator) && operatorsAfter.every((operator) => CONDITIONAL_SHELL_OPERATOR.test(operator));
}
function directoryAtStep(steps, stepIndex, startDirectory, isDirectory) {
  const earlierSteps = steps.slice(0, stepIndex);
  const mayMove = (step) => isDirectoryMove(step) || mentionsDirectoryMove(step.words.join(" "));
  if (!earlierSteps.some(mayMove)) return startDirectory;
  if (steps.slice(0, stepIndex + 1).some((step) => /[()]/.test(step.operator))) return void 0;
  let path4 = startDirectory;
  for (const [index, step] of earlierSteps.entries()) {
    if (!mayMove(step)) continue;
    if (!isDirectoryMove(step) || !isMoveCertain(steps, index, stepIndex)) return void 0;
    const destination = readDestination(step.words);
    if (destination === void 0) return void 0;
    const isRooted = isAbsolute(destination) || WINDOWS_ABSOLUTE_PATH.test(destination);
    if (!isRooted && path4 === void 0) return void 0;
    path4 = resolveShellPath(destination, path4 ?? "");
    if (!isDirectory(path4)) return void 0;
  }
  return path4;
}

// src/guardrails/changeIdentity.ts
function toRepoKey(host2, path4) {
  const repoPath = path4.replace(/^\/+|\/+$/g, "").replace(/\.git$/i, "");
  return host2 && repoPath ? `${host2}/${repoPath}`.toLowerCase() : void 0;
}
function repoKeyOfPrUrl(prUrl) {
  const pullsAt = prUrl.match(GITHUB_PR_URL) ? prUrl.indexOf("/pull/") : prUrl.match(GITLAB_MR_URL) ? prUrl.indexOf("/-/merge_requests/") : -1;
  if (pullsAt < 0) return void 0;
  try {
    const repoUrl = new URL(prUrl.slice(0, pullsAt));
    return toRepoKey(repoUrl.hostname, repoUrl.pathname);
  } catch {
    return void 0;
  }
}
function repoKeyOfRemoteUrl(remoteUrl) {
  const trimmedUrl = remoteUrl.trim();
  const scpStyle = trimmedUrl.match(/^[^@\s/]+@([^:\s/]+):(?!\/)(.+)$/);
  if (scpStyle) return toRepoKey(scpStyle[1], scpStyle[2]);
  try {
    const parsedUrl = new URL(trimmedUrl);
    return toRepoKey(parsedUrl.hostname, parsedUrl.pathname);
  } catch {
    return void 0;
  }
}
function resolveTreeChange(cwd, probes = defaultSkipProbes) {
  if (!cwd) return void 0;
  const writtenUrl = readRemoteUrl(cwd, CHANGE_REPO_REMOTE, probes.readTextFile);
  const writtenRepo = writtenUrl ? repoKeyOfRemoteUrl(writtenUrl) : void 0;
  const remoteUrl = writtenRepo ? null : probes.runGit(["remote", "get-url", CHANGE_REPO_REMOTE], cwd);
  const repo = writtenRepo ?? (remoteUrl ? repoKeyOfRemoteUrl(remoteUrl) : void 0);
  if (!repo) return void 0;
  const branch = (readCurrentBranch(cwd, probes.readTextFile) ?? probes.runGit(["branch", "--show-current"], cwd))?.trim();
  return branch ? { repo, branch } : void 0;
}
function resolveOpenDirectory(command, cwd, isDirectory) {
  const steps = splitShellSteps(command);
  const openDirectories = steps.flatMap((step, stepIndex) => {
    const stepText = step.words.join(" ");
    const openAt = stepText.search(PR_OPEN_COMMAND);
    if (openAt < 0) return [];
    return [mentionsDirectoryMove(stepText.slice(0, openAt)) ? void 0 : directoryAtStep(steps, stepIndex, cwd, isDirectory)];
  });
  if (openDirectories.length === 0) return mentionsDirectoryMove(command) ? void 0 : cwd;
  return openDirectories.every((openDirectory) => openDirectory === openDirectories[0]) ? openDirectories[0] : void 0;
}
function resolveOpenedPrChange(command, prUrl, cwd, probes = defaultSkipProbes, isDirectory = isExistingDirectory) {
  const repo = repoKeyOfPrUrl(prUrl);
  if (!repo) return void 0;
  const openAt = command.search(PR_OPEN_COMMAND);
  const headFlag = openAt < 0 ? null : command.slice(openAt).match(PR_HEAD_BRANCH_FLAG);
  if (headFlag) return { repo, branch: headFlag[1].slice(headFlag[1].lastIndexOf(":") + 1) };
  const treeChange = resolveTreeChange(resolveOpenDirectory(command, cwd, isDirectory), probes);
  return treeChange?.repo === repo ? treeChange : void 0;
}
function isSameChange(left, right) {
  return left !== void 0 && right !== void 0 && left.repo === right.repo && left.branch === right.branch;
}

// src/guardrails/callOutcome.ts
function renderedResponse(toolResponse) {
  const rendered = [];
  const collect = (value) => {
    if (typeof value === "string") rendered.push(value);
    else if (Array.isArray(value)) value.forEach(collect);
    else if (value && typeof value === "object") Object.values(value).forEach(collect);
  };
  collect(toolResponse);
  return rendered.join("\n");
}
function callFailed(input2) {
  const rendered = renderedResponse(input2.tool_response);
  return CALL_FAILURE_SIGNALS.some((signal) => signal.test(rendered));
}

// src/guardrails/prUrls.ts
function extractPrUrls(text) {
  const githubPrUrls = [...text.matchAll(new RegExp(GITHUB_PR_URL.source, "g"))];
  const gitlabMrUrls = [...text.matchAll(new RegExp(GITLAB_MR_URL.source, "g"))];
  return [...new Set([...githubPrUrls, ...gitlabMrUrls].map((match) => match[0]))];
}

// src/guardrails/delegatedE2e.ts
function carriesReport(input2, markers) {
  const response = JSON.stringify(input2.tool_response ?? "");
  return markers.some((marker) => response.includes(marker));
}
function isBackgroundDispatch(input2, subagentType, reportMarkers) {
  if (!SUBAGENT_DISPATCH_TOOL_NAMES.includes(input2.tool_name ?? "")) return false;
  if (!subagentType.test(input2.tool_input?.subagent_type ?? "")) return false;
  return !callFailed(input2) && !carriesReport(input2, reportMarkers);
}
function detectBackgroundAcceptanceDispatch(input2) {
  if (!isBackgroundDispatch(input2, ACCEPTANCE_TESTER_SUBAGENT_TYPE, ACCEPTANCE_REPORT_MARKERS)) return null;
  return extractPrUrls(input2.tool_input?.prompt ?? "");
}
function detectBackgroundDoRunnerDispatch(input2, dispatchedAt) {
  if (!isBackgroundDispatch(input2, DO_RUNNER_SUBAGENT_TYPE, [DO_RUNNER_REPORT_MARKER])) return null;
  const brief = input2.tool_input?.prompt ?? "";
  const branchPrefixes = [...new Set([...brief.matchAll(DO_RUNNER_BRIEF_BRANCH_LINE)].map((match) => match[1]))];
  return {
    dispatchedAt,
    prUrls: extractPrUrls(brief),
    branchPrefixes,
    windowMs: DELEGATED_DO_RUN_WINDOW_MS
  };
}
function detectBackgroundDelegation(input2, dispatchedAt) {
  const acceptancePrUrls = detectBackgroundAcceptanceDispatch(input2);
  if (acceptancePrUrls !== null) return { dispatchedAt, prUrls: acceptancePrUrls };
  return detectBackgroundDoRunnerDispatch(input2, dispatchedAt);
}
function liveDelegations(state, now) {
  return (state.e2eDelegations ?? []).filter(
    (delegation) => now - delegation.dispatchedAt < (delegation.windowMs ?? DELEGATED_E2E_WINDOW_MS)
  );
}
var isBuildDelegation = (delegation) => delegation.branchPrefixes !== void 0;
function applyE2eDelegation(state, delegation) {
  const recorded = { ...state, e2eDelegations: [...liveDelegations(state, delegation.dispatchedAt), delegation] };
  return isBuildDelegation(delegation) && state.muggleBuildEntered ? { ...recorded, muggleBuildEntered: false } : recorded;
}
function isBuildDelegationInFlight(state, now) {
  return liveDelegations(state, now).some(isBuildDelegation);
}
function isE2eDelegationInFlight(state, now) {
  return liveDelegations(state, now).length > 0;
}
function isPrDelegated(prUrl, prChange, state, now) {
  return liveDelegations(state, now).some(
    (delegation) => delegation.prUrls.includes(prUrl) || prChange !== void 0 && (delegation.branchPrefixes ?? []).some((prefix) => prChange.branch.startsWith(prefix))
  );
}
function withoutDelegatedPrs(prUrls, state, now) {
  return prUrls.filter((prUrl) => !isPrDelegated(prUrl, state.prChanges?.[prUrl], state, now));
}

// src/guardrails/shouldRunE2E.ts
var MAX_E2E_BLOCKS = 3;
function isEnvironmentSkip(skip) {
  return skip !== null && !CYCLE_SCOPED_SKIP_CODES.includes(skip.code);
}
function applyE2eSkipDeclaration(state, skip) {
  if (!isEnvironmentSkip(skip)) return state;
  return { ...state, e2eSkipDeclaration: { code: skip.code, detail: skip.detail } };
}
function shouldRunE2E(state, isOrdinaryPrCovered = false) {
  const coveredPrs = isOrdinaryPrCovered ? state.prsHandled : state.mugglePrs ?? [];
  const owed = state.unitTestsGreen === true || coveredPrs.length > 0;
  return owed && state.e2eRun !== true && state.e2eSkipped !== true;
}
function applyRecordedRun(state, run) {
  let next = state;
  if (run.unitTestPassed) {
    next = { ...next, unitTestsGreen: true, e2eRun: false };
    if (next.e2eSkipCycleScoped === true) next = { ...next, e2eSkipped: false, e2eSkipCycleScoped: false };
  }
  if (run.e2eRan) {
    next = { ...next, e2eRun: true, e2eBlockCount: 0 };
  }
  if (run.e2eSkipped) {
    const isEnvironmentSkipHeld = next.e2eSkipped === true && next.e2eSkipCycleScoped !== true;
    next = { ...next, e2eSkipped: true, e2eSkipCycleScoped: !isEnvironmentSkipHeld && run.e2eSkipCycleScoped === true };
  }
  return next;
}
function e2eGateDecision(state, maxBlocks = MAX_E2E_BLOCKS, now = Date.now(), isOrdinaryPrCovered = false) {
  const blockCount = state.e2eBlockCount ?? 0;
  if (!shouldRunE2E(state, isOrdinaryPrCovered) || isE2eDelegationInFlight(state, now)) {
    return { action: "none" /* None */, blockCount };
  }
  if (blockCount >= maxBlocks) return { action: "release" /* Release */, blockCount };
  return { action: "block" /* Block */, blockCount: blockCount + 1 };
}

// src/guardrails/skipScope.ts
function isPrOfSkipChange(state, prUrl) {
  return isSameChange(state.prChanges?.[prUrl], state.e2eSkipVerifiedChange);
}
function prsOfSkipChange(state) {
  return state.prsHandled.filter((prUrl) => isPrOfSkipChange(state, prUrl));
}
function withCoveredPrs(state, prUrls) {
  const covered = new Set(state.e2eSkipCoveredPrs ?? []);
  const uncovered = prUrls.filter((prUrl) => !covered.has(prUrl));
  if (uncovered.length === 0) return state;
  return { ...state, e2eSkipCoveredPrs: [...covered, ...uncovered] };
}
function isPrCoveredBySkip(state, prUrl) {
  return (state.e2eSkipCoveredPrs ?? []).includes(prUrl);
}
function applyPrOpenedToSkipScope(state, prUrl, prChange) {
  if (!prChange) return state;
  const recorded = { ...state, prChanges: { ...state.prChanges, [prUrl]: prChange } };
  return isPrOfSkipChange(recorded, prUrl) && recorded.e2eSkipDeclaration ? withCoveredPrs(recorded, [prUrl]) : recorded;
}
function applyE2eSkipScope(state, verifiedChange) {
  if (!state.e2eSkipDeclaration) return state;
  if (!verifiedChange) {
    if (!state.e2eSkipVerifiedChange) return state;
    const { e2eSkipVerifiedChange: _previousDeclarationChange, ...unscoped } = state;
    return unscoped;
  }
  const scoped = { ...state, e2eSkipVerifiedChange: verifiedChange };
  return withCoveredPrs(scoped, prsOfSkipChange(scoped));
}

// src/pr-walkthrough/types.ts
var E2eProgressStatus = /* @__PURE__ */ ((E2eProgressStatus2) => {
  E2eProgressStatus2["Queued"] = "queued";
  E2eProgressStatus2["Passed"] = "passed";
  E2eProgressStatus2["Failed"] = "failed";
  return E2eProgressStatus2;
})(E2eProgressStatus || {});

// src/pr-walkthrough/constants.ts
var REPORT_SENTINEL = "muggle-pr-section";
var WALKTHROUGH_SLOT_MARKER = "<!-- muggle-pr-walkthrough:v1 -->";
var WALKTHROUGH_SKIPPED_MARKER = "<!-- muggle-pr-walkthrough-status:skipped -->";
var RETIRED_UNREASONED_SKIP_HEADLINE = "**No E2E run, and no verified reason given.**";
var WALKTHROUGH_COMMENT_HEADING = "### Muggle AI \u2014 PR visual walkthrough";
var REPORT_SENTINEL_TAG = new RegExp(`<!--\\s*${REPORT_SENTINEL}[^>]*-->\\s*`, "g");
var LAST_FULL_RUN_OPENING = "<details><summary>Last full E2E run on this PR</summary>";
var RERUN_NOTICE_OPENING = "<!-- muggle-pr-walkthrough-rerun -->";
var RERUN_NOTICE_CLOSING = "<!-- /muggle-pr-walkthrough-rerun -->";
var RERUN_NOTICE_BLOCK = new RegExp(`${RERUN_NOTICE_OPENING}[\\s\\S]*?${RERUN_NOTICE_CLOSING}\\s*`, "g");
var SHORT_SHA_LENGTH = 7;
var GH_COMMENT_TIMEOUT_MS = 1e4;
var PROGRESS_STATE_OPENING = "<!-- muggle-e2e-progress ";
var PROGRESS_STATE_TAG = /<!-- muggle-e2e-progress ([\s\S]*?) -->/;
var PROGRESS_SECTION = new RegExp(
  `(?:\\s*${PROGRESS_STATE_OPENING}[\\s\\S]*?)?\\s*(?=${RERUN_NOTICE_CLOSING})`
);
var DESIGNATED_COMMENT_LOCK_PREFIX = "muggle-pr-walkthrough-";
var DESIGNATED_COMMENT_LOCK_WAIT_MS = 3e4;
var PROGRESS_STATUS_LABELS = {
  ["queued" /* Queued */]: "\u23F3 Queued",
  ["passed" /* Passed */]: "\u2705 Passed",
  ["failed" /* Failed */]: "\u274C Failed"
};

// src/pr-walkthrough/gh.ts
var GITHUB_PR_URL2 = /^https:\/\/github\.com\/([^/\s]+)\/([^/\s]+)\/pull\/(\d+)/;
var GH_CALLS_ENV = "MUGGLE_GUARDRAIL_GH_CALLS";
var defaultGhRunner = (args, input2) => {
  if (process.env[GH_CALLS_ENV] === "off") return null;
  const timeoutMs = boundedChildTimeoutMs(GH_COMMENT_TIMEOUT_MS);
  if (timeoutMs === null) return null;
  try {
    return execFileSync("gh", args, {
      encoding: "utf-8",
      input: input2,
      timeout: timeoutMs,
      stdio: ["pipe", "pipe", "ignore"],
      windowsHide: true
    });
  } catch {
    return null;
  }
};
function parsePrUrl(prUrl) {
  const parts = prUrl.match(GITHUB_PR_URL2);
  if (!parts) return null;
  return { repo: `${parts[1]}/${parts[2]}`, prNumber: Number(parts[3]) };
}
function listPrComments(pr, run) {
  let raw;
  try {
    raw = run(["api", "--paginate", `repos/${pr.repo}/issues/${pr.prNumber}/comments`]);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
function readPrHeadSha(pr, run) {
  try {
    return run(["api", `repos/${pr.repo}/pulls/${pr.prNumber}`, "--jq", ".head.sha"])?.trim() || null;
  } catch {
    return null;
  }
}
function readPrDiffPaths(pr, run) {
  try {
    const refs = JSON.parse(
      run([
        "api",
        `repos/${pr.repo}/pulls/${pr.prNumber}`,
        "--jq",
        "{base: .base.sha, head: .head.sha, changedFiles: .changed_files}"
      ]) ?? "null"
    );
    if (!refs?.base || !refs.head) return null;
    const diff = JSON.parse(
      run([
        "api",
        `repos/${pr.repo}/compare/${refs.base}...${refs.head}`,
        "--jq",
        "{mergeBase: .merge_base_commit.sha, files: [.files[] | {path: .filename, previousPath: .previous_filename}]}"
      ]) ?? "null"
    );
    if (!diff?.mergeBase || !Array.isArray(diff.files) || diff.files.length !== refs.changedFiles) return null;
    return {
      mergeBaseSha: diff.mergeBase,
      headSha: refs.head,
      changedPaths: diff.files.flatMap((file) => file.previousPath ? [file.path, file.previousPath] : [file.path])
    };
  } catch {
    return null;
  }
}
function writeJson(args, payload, run) {
  try {
    return run(args, JSON.stringify(payload)) !== null;
  } catch {
    return false;
  }
}
function postPrComment(pr, body, run) {
  return writeJson(
    ["api", "--method", "POST", `repos/${pr.repo}/issues/${pr.prNumber}/comments`, "--input", "-"],
    { body },
    run
  );
}
function patchPrComment(pr, commentId, body, run) {
  return writeJson(
    ["api", "--method", "PATCH", `repos/${pr.repo}/issues/comments/${commentId}`, "--input", "-"],
    { body },
    run
  );
}

// src/pr-watch/constants.ts
var MUGGLE_DO_SESSIONS_PATH_SEGMENTS = [".muggle-ai", "muggle-do", "sessions"];
var PRS_FILE_NAME = "prs.json";
var OWNER_FILE_NAME = "owner.json";
var LAST_SEEN_FILE_NAME = "last_seen.json";
var RESULT_FILE_NAME = "result.md";
var WATCH_DUE_FILE_NAME = "watch-due.env";
var WATCH_DUE_HEAD_FIELD = "HEAD";
var WATCH_DUE_REBASE_FIELD = "REBASE_DUE";
var WATCH_DUE_CI_RED_FIELD = "CI_RED_HEAD";
var WATCH_DUE_FEEDBACK_REVIEWS_FIELD = "FEEDBACK_REVIEWS";
var WATCH_DUE_FEEDBACK_CONVERSATION_FIELD = "FEEDBACK_CONVERSATION";
var WATCH_DUE_FEEDBACK_THREADS_FIELD = "FEEDBACK_THREADS";
var WATCH_WATERMARK_FILE_NAME = "watch-watermark.env";
var WATCH_WATERMARK_COMMENT_FIELD = "COM";
var SERVICE_LOOP_OUTPUT_FILE = "watch-service.out";
var SERVICE_LOOP_QUEUED_WAKE_FILE = "watch-service.queued.out";
var SERVICE_LOOP_EVENT_LINE_PREFIX = "EVENT ";
var SERVICE_LOOP_TERMINAL_LINE_PREFIX = "TERMINAL ";
var OWNER_WAKE_LINE_PREFIXES = [SERVICE_LOOP_TERMINAL_LINE_PREFIX, SERVICE_LOOP_EVENT_LINE_PREFIX];
var ENV_FILE_LINE = /^([A-Z_]+)="?([^"]*)"?$/;
var USER_PREFERENCES_PATH_SEGMENTS = [".muggle-ai", "preferences.json"];
var PREFERENCE_DEFAULTS_PATH_SEGMENTS = ["config", "preference-defaults.json"];
var AUTO_REBASE_PREFERENCE_KEY = "autoRebase";
var MAX_CATCH_UP_REBASES_PREFERENCE_KEY = "maxCatchUpRebases";
var WATCHER_LIFETIME_PREFERENCE_KEY = "watcherLifetime";
var WATCHER_LIFETIME_SECONDS = { "1d": 86400, "7d": 604800, never: 0 };
var ALWAYS_PREFERENCE_VALUE = "always";
var UNBOUNDED_PREFERENCE_VALUE = "never";
var POSITIVE_INTEGER = /^[1-9]\d*$/;
var STATE_LIST_SEPARATOR = ",";
var THREAD_COMMENT_REVIEW_SEPARATOR = ":";

// src/pr-watch/unhandledFeedback.ts
function parseFeedbackId(text) {
  const parsed = Number(text.trim());
  return text.trim() !== "" && Number.isSafeInteger(parsed) && parsed > 0 ? parsed : void 0;
}
function parseFeedbackIdList(listText) {
  return listText.split(STATE_LIST_SEPARATOR).map(parseFeedbackId).filter((feedbackId) => feedbackId !== void 0);
}
function parseUnansweredThreadComments(listText) {
  const threadComments = [];
  for (const entry of listText.split(STATE_LIST_SEPARATOR)) {
    const [commentText = "", reviewText = ""] = entry.split(THREAD_COMMENT_REVIEW_SEPARATOR);
    const commentId = parseFeedbackId(commentText);
    if (commentId === void 0) continue;
    threadComments.push({ commentId, owningReviewId: parseFeedbackId(reviewText) });
  }
  return threadComments;
}
function handledWatermark(recorded) {
  return typeof recorded === "number" && Number.isFinite(recorded) ? recorded : void 0;
}
function floorCeilingBelow(feedbackIds) {
  return feedbackIds.length > 0 ? Math.min(...feedbackIds) - 1 : void 0;
}
var ascendingUnique = (feedbackIds) => [...new Set(feedbackIds)].sort((left, right) => left - right);
function resolveUnhandledFeedback(lastSeenEntry, observation) {
  const escalatedReviewIds = new Set(lastSeenEntry.escalated_review_ids ?? []);
  const escalatedConversationIds = new Set(lastSeenEntry.escalated_conversation_comment_ids ?? []);
  const handledBodyReviewId = handledWatermark(lastSeenEntry.lastBodyReviewId);
  const handledConversationId = handledWatermark(lastSeenEntry.lastConversationCommentId);
  const unhandledBodyReviewIds = handledBodyReviewId === void 0 ? [] : observation.bodyOnlyReviewIds.filter(
    (reviewId) => reviewId > handledBodyReviewId && !escalatedReviewIds.has(reviewId)
  );
  const unansweredThreadComments = observation.unansweredThreadComments.filter(
    (threadComment) => threadComment.owningReviewId === void 0 || !escalatedReviewIds.has(threadComment.owningReviewId)
  );
  const unhandledConversationIds = handledConversationId === void 0 ? [] : observation.conversationCommentIds.filter(
    (commentId) => commentId > handledConversationId && !escalatedConversationIds.has(commentId)
  );
  const threadOwningReviewIds = unansweredThreadComments.map((threadComment) => threadComment.owningReviewId).filter((reviewId) => reviewId !== void 0);
  return {
    reviewIds: ascendingUnique([...unhandledBodyReviewIds, ...threadOwningReviewIds]),
    conversationCommentIds: ascendingUnique(unhandledConversationIds),
    reviewFloorCeiling: floorCeilingBelow(unhandledBodyReviewIds),
    commentFloorCeiling: floorCeilingBelow(unansweredThreadComments.map((threadComment) => threadComment.commentId)),
    conversationFloorCeiling: floorCeilingBelow(unhandledConversationIds)
  };
}

// src/pr-watch/slotFiles.ts
function readSlotText(filePath) {
  try {
    return readFileSync(filePath, "utf-8");
  } catch {
    return "";
  }
}
function readSlotPr(slotPath) {
  try {
    const parsed = JSON.parse(readFileSync(join(slotPath, PRS_FILE_NAME), "utf-8"));
    const slotPr = Array.isArray(parsed) ? parsed[0] : parsed;
    return slotPr !== null && typeof slotPr === "object" ? slotPr : void 0;
  } catch {
    return void 0;
  }
}
function readJsonRecord(filePath) {
  try {
    return asRecord(JSON.parse(readFileSync(filePath, "utf-8")));
  } catch {
    return {};
  }
}
function asRecord(candidate) {
  return candidate !== null && typeof candidate === "object" && !Array.isArray(candidate) ? candidate : {};
}
function lastSeenEntryFor(lastSeenJson, prKey) {
  try {
    return asRecord(asRecord(JSON.parse(lastSeenJson))[prKey]);
  } catch {
    return {};
  }
}
function parseEnvFileLines(envFileText) {
  const fields = {};
  for (const rawLine of envFileText.split("\n")) {
    const fieldMatch = ENV_FILE_LINE.exec(rawLine.replace(/\r$/, ""));
    if (fieldMatch) fields[fieldMatch[1]] = fieldMatch[2];
  }
  return fields;
}
function parseWatchDueRecord(watchDueText) {
  const fields = parseEnvFileLines(watchDueText);
  const dueRecord = {
    headSha: fields[WATCH_DUE_HEAD_FIELD] ?? "",
    rebaseDueKey: fields[WATCH_DUE_REBASE_FIELD] ?? "",
    ciRedHeadSha: fields[WATCH_DUE_CI_RED_FIELD] ?? "",
    feedback: {
      bodyOnlyReviewIds: parseFeedbackIdList(fields[WATCH_DUE_FEEDBACK_REVIEWS_FIELD] ?? ""),
      conversationCommentIds: parseFeedbackIdList(fields[WATCH_DUE_FEEDBACK_CONVERSATION_FIELD] ?? ""),
      unansweredThreadComments: parseUnansweredThreadComments(fields[WATCH_DUE_FEEDBACK_THREADS_FIELD] ?? "")
    }
  };
  const { feedback } = dueRecord;
  const hasFeedback = feedback.bodyOnlyReviewIds.length > 0 || feedback.conversationCommentIds.length > 0 || feedback.unansweredThreadComments.length > 0;
  return dueRecord.rebaseDueKey || dueRecord.ciRedHeadSha || hasFeedback ? dueRecord : null;
}
function undeliveredWakeLineIn(slotPath) {
  for (const reportFile of [SERVICE_LOOP_QUEUED_WAKE_FILE, SERVICE_LOOP_OUTPUT_FILE]) {
    const wakeLine = readSlotText(join(slotPath, reportFile)).split(/\r?\n/).find((line) => OWNER_WAKE_LINE_PREFIXES.some((prefix) => line.startsWith(prefix)));
    if (wakeLine !== void 0) return wakeLine;
  }
  return void 0;
}
function isSlotFinalized(slotPath) {
  const finalStateMatch = RESULT_FINAL_STATE_LINE.exec(readSlotText(join(slotPath, RESULT_FILE_NAME)));
  if (!finalStateMatch) return false;
  return TERMINAL_SLOT_PR_STATES.includes(finalStateMatch[1].toLowerCase());
}

// src/guardrails/watchArmed.ts
var WATCH_SKIP_MARKER = /^\s*echo\s+["']?MUGGLE_WATCH_SKIP\b/;
function isWatchSkipMarker(cmd) {
  return WATCH_SKIP_MARKER.test(cmd);
}
function applyWatchSkip(state, skipped) {
  if (!skipped || state.watchSkipped === true) return state;
  return { ...state, watchSkipped: true };
}
function resolveWatchSlotStatus(evidence, nowMs, staleAfterMs = WATCH_HEARTBEAT_STALE_MS) {
  if (evidence.isStopped) return "stopped" /* Stopped */;
  if (isTerminalSlot(evidence)) return "terminal" /* Terminal */;
  const heartbeatAgeMs = evidence.heartbeatMtimeMs === void 0 ? Infinity : nowMs - evidence.heartbeatMtimeMs;
  return heartbeatAgeMs <= staleAfterMs ? "live" /* Live */ : "stale" /* Stale */;
}
function isTerminalSlot(evidence) {
  const recordedState = evidence.recordedPrState?.toLowerCase() ?? "";
  return evidence.isFinalized || TERMINAL_SLOT_PR_STATES.includes(recordedState);
}
function readHeartbeatMtimeMs(slotPath) {
  try {
    return statSync(join(slotPath, "watch-heartbeat")).mtimeMs;
  } catch {
    return void 0;
  }
}
function findUnwatchedHandledPrs(handledUrls, sessionsDirOverride) {
  if (handledUrls.length === 0) return [];
  const sessionsDir = join(homedir(), ...MUGGLE_DO_SESSIONS_PATH_SEGMENTS);
  let slugs;
  try {
    slugs = readdirSync(sessionsDir);
  } catch {
    return [...handledUrls];
  }
  const nowMs = Date.now();
  const watchedUrls = /* @__PURE__ */ new Set();
  for (const slug of slugs) {
    const slotPath = join(sessionsDir, slug);
    const slotPr = readSlotPr(slotPath);
    const slotUrl = slotPr?.url;
    if (typeof slotUrl !== "string" || !handledUrls.includes(slotUrl)) continue;
    const evidence = {
      isStopped: slug.endsWith(STOPPED_SLOT_SUFFIX),
      isFinalized: isSlotFinalized(slotPath),
      recordedPrState: typeof slotPr?.state === "string" ? slotPr.state : void 0,
      heartbeatMtimeMs: readHeartbeatMtimeMs(slotPath)
    };
    if (resolveWatchSlotStatus(evidence, nowMs) !== "stale" /* Stale */) watchedUrls.add(slotUrl);
  }
  return handledUrls.filter((url) => !watchedUrls.has(url));
}
function isTerminalThisSession(prUrl, state) {
  const prNumber = parsePrUrl(prUrl)?.prNumber;
  if (prNumber === void 0) return false;
  return (state.terminalPending ?? []).includes(prNumber) || (state.terminalHandled ?? []).includes(prNumber);
}
function isEndState(providerState) {
  return providerState === "MERGED" /* Merged */ || providerState === "CLOSED" /* Closed */;
}
function resolveOwedWatchPrs(unwatchedUrls, state, scan2) {
  return unwatchedUrls.filter((prUrl) => {
    if (isTerminalThisSession(prUrl, state)) return false;
    const providerState = scan2?.states[prUrl];
    if (providerState === void 0) return !isProviderScanned(prUrl);
    return providerState === "OPEN" /* Open */;
  });
}
function prsDeferredForStateScan(unwatchedUrls, state, scan2) {
  return unwatchedUrls.filter(
    (prUrl) => !isTerminalThisSession(prUrl, state) && isProviderScanned(prUrl) && scan2?.states[prUrl] === void 0
  );
}
function isProviderScanned(prUrl) {
  return parsePrUrl(prUrl) !== null;
}
function prsAwaitingStateScan(unwatchedUrls, state, scan2) {
  return unwatchedUrls.filter(
    (prUrl) => !isTerminalThisSession(prUrl, state) && !isEndState(scan2?.states[prUrl])
  );
}
function lookupProviderPrState(prUrl, run = defaultGhRunner) {
  if (!parsePrUrl(prUrl)) return null;
  const reportedState = run(["pr", "view", prUrl, "--json", "state", "-q", ".state"])?.trim();
  return Object.values(ProviderPrState).find(
    (providerState) => providerState === reportedState && providerState !== "UNREACHABLE" /* Unreachable */
  ) ?? "UNREACHABLE" /* Unreachable */;
}
function scanProviderPrStates(prUrls, lookup = lookupProviderPrState) {
  const states = {};
  for (const prUrl of prUrls) {
    const providerState = lookup(prUrl);
    if (providerState !== null) states[prUrl] = providerState;
  }
  return { states };
}
function watchGateDecision(state, unwatchedPrUrls, maxBlocks = MAX_WATCH_BLOCKS) {
  const blockCount = state.watchBlockCount ?? 0;
  if (state.watchSkipped === true || unwatchedPrUrls.length === 0) {
    return { action: "none" /* None */, blockCount, unwatched: unwatchedPrUrls };
  }
  if (blockCount >= maxBlocks) {
    return { action: "release" /* Release */, blockCount, unwatched: unwatchedPrUrls };
  }
  return {
    action: "block" /* Block */,
    blockCount: blockCount + 1,
    unwatched: unwatchedPrUrls
  };
}

// src/guardrails/buildFollowthrough.ts
var BUILD_SKIP_MARKER = /^\s*echo\s+["']?MUGGLE_BUILD_SKIP\b/;
function isBuildSkipMarker(cmd) {
  return BUILD_SKIP_MARKER.test(cmd);
}
function applyBuildSkip(state, skipped) {
  if (!skipped || state.buildSkipped === true) return state;
  return { ...state, buildSkipped: true };
}
function buildFollowthroughDecision(state, maxBlocks = MAX_BUILD_BLOCKS, isAwaitingApproval = false) {
  const blockCount = state.buildBlockCount ?? 0;
  const owed = state.muggleBuildEntered === true && state.buildSkipped !== true && state.prsHandled.length === 0 && !isAwaitingApproval;
  if (!owed) return { action: "none" /* None */, blockCount };
  if (blockCount >= maxBlocks) {
    return { action: "release" /* Release */, blockCount };
  }
  return { action: "block" /* Block */, blockCount: blockCount + 1 };
}

// src/guardrails/shellTool.ts
function isShellToolCall(input2) {
  return SHELL_TOOL_NAMES.includes(input2.tool_name ?? "");
}
var PR_PROSE_CMD = /\bgh\s+pr\s+(comment|create|edit)\b/;
var GH_API_CMD = /\bgh\s+api\b/;
var ISSUE_COMMENT_PATH = /\bissues\/comments\/\d+/;
var PATCH_METHOD = /(?:--method|-X)[=\s]+PATCH\b/;
var defaultFileReader = (path4, cwd) => {
  try {
    const abs = isAbsolute(path4) ? path4 : resolve(cwd ?? process.cwd(), path4);
    if (!existsSync(abs)) return null;
    return readFileSync(abs, "utf-8");
  } catch {
    return null;
  }
};
function unquote(s) {
  const t = s.trim();
  if (t.startsWith('"') && t.endsWith('"') || t.startsWith("'") && t.endsWith("'")) {
    return t.slice(1, -1);
  }
  return t;
}
function isCommentEditCommand(cmd) {
  return GH_API_CMD.test(cmd) && ISSUE_COMMENT_PATH.test(cmd) && PATCH_METHOD.test(cmd);
}
function isPrReportPostCommand(cmd) {
  return PR_PROSE_CMD.test(cmd) || isCommentEditCommand(cmd);
}
function collectPrPostText(cmd, cwd, read) {
  let text = cmd;
  for (const match of cmd.matchAll(/(?:--body-file|--input)[=\s]+("[^"]+"|'[^']+'|\S+)/g)) {
    const path4 = unquote(match[1]);
    if (path4 && path4 !== "-") {
      const contents = read(path4, cwd);
      if (contents) text += "\n" + contents;
    }
  }
  for (const match of cmd.matchAll(/jq\b[^|]*?("[^"]+\.json"|'[^']+\.json'|\S+\.json)/g)) {
    const contents = read(unquote(match[1]), cwd);
    if (contents) text += "\n" + contents;
  }
  return text;
}

// src/guardrails/walkthroughPosted.ts
var WALKTHROUGH_SKIP_MARKER = /^\s*echo\s+["']?MUGGLE_WALKTHROUGH_SKIP\b/;
function isWalkthroughSkipMarker(cmd) {
  return WALKTHROUGH_SKIP_MARKER.test(cmd);
}
function detectWalkthroughPost(input2, read = defaultFileReader) {
  if (!isShellToolCall(input2)) return false;
  const cmd = input2.tool_input?.command ?? "";
  if (!isPrReportPostCommand(cmd)) return false;
  if (callFailed(input2)) return false;
  return collectPrPostText(cmd, input2.cwd, read).includes(REPORT_SENTINEL);
}
function detectWalkthroughPostTargets(input2) {
  return extractPrUrls(`${input2.tool_response?.stdout ?? ""}
${input2.tool_response?.output ?? ""}`);
}
function applyWalkthroughPosted(state, posted, postedAt, targetPrUrls) {
  if (!posted) return state;
  if (targetPrUrls.length === 0) return { ...state, walkthroughPostedAt: postedAt };
  const postedPrUrls = /* @__PURE__ */ new Set([...state.walkthroughPostedPrUrls ?? [], ...targetPrUrls]);
  return { ...state, walkthroughPostedPrUrls: [...postedPrUrls] };
}
function applyWalkthroughSkip(state, skipped) {
  if (!skipped || state.walkthroughSkipped === true) return state;
  return { ...state, walkthroughSkipped: true };
}

// src/pr-walkthrough/comment.ts
function renderReservedComment() {
  return `${WALKTHROUGH_SLOT_MARKER}
${WALKTHROUGH_COMMENT_HEADING}

**Waiting for the E2E feasibility check.** This comment updates in place \u2014 next with the E2E run in progress or why E2E is not feasible for this change, then with the E2E report.`;
}
function renderRunningComment(startedAt) {
  return `${WALKTHROUGH_SLOT_MARKER}
${WALKTHROUGH_COMMENT_HEADING}

${RERUN_NOTICE_OPENING}
**E2E running \u2014 waiting for the report.** Started ${formatUtcMinute(startedAt)}. This comment becomes the E2E report when the run finishes.
${RERUN_NOTICE_CLOSING}`;
}
function renderSkippedComment(code, detail) {
  const stated = detail.trim();
  if (code === "NOT_APPLICABLE" /* NotApplicable */) return renderNotApplicableComment(stated);
  const qualifier = stated ? ` \u2014 ${stated}` : "";
  return `${WALKTHROUGH_SLOT_MARKER}
${WALKTHROUGH_SKIPPED_MARKER}
${WALKTHROUGH_COMMENT_HEADING}

**E2E not feasible.** Muggle verified \`${code}\` \u2014 ${E2E_SKIP_CODE_CLAIMS[code]}${qualifier}.`;
}
function renderNotApplicableComment(reason) {
  return `${WALKTHROUGH_SLOT_MARKER}
${WALKTHROUGH_SKIPPED_MARKER}
${WALKTHROUGH_COMMENT_HEADING}

**E2E not feasible.** ${reason.replace(/\.$/, "")}.

_The coding agent judged that a browser run cannot exercise this change (\`${"NOT_APPLICABLE" /* NotApplicable */}\`). Muggle did not verify this reason._`;
}
var shortSha = (sha) => sha.slice(0, SHORT_SHA_LENGTH);
function renderNoAppLogicChangeComment(declared, headSha, lastFullRun) {
  const cycleStart = declared.preCycleSha.toLowerCase();
  const head = headSha?.toLowerCase() ?? null;
  const isHeadPastCycleStart = head !== null && !head.startsWith(cycleStart) && !cycleStart.startsWith(head);
  const qualifier = declared.reason ? ` \u2014 ${declared.reason}` : "";
  const evidence = lastFullRun ? `${LAST_FULL_RUN_OPENING}

${lastFullRun}

</details>` : "_No full E2E run is on record for this PR._";
  const headline = isHeadPastCycleStart ? `**E2E skipped \u2014 no app-logic change in \`${shortSha(head)}\`.**` : `**E2E skipped \u2014 no app-logic change since \`${shortSha(cycleStart)}\`.**`;
  const baseTip = declared.baseTipSha?.toLowerCase() ?? null;
  const verdict = baseTip ? `**E2E skipped \u2014 the rebase onto \`${shortSha(baseTip)}\` changed no app logic in this PR.** Muggle verified \`${"NO_APP_LOGIC_CHANGE" /* NoAppLogicChange */}\` \u2014 every path whose own patch changed in the rebase of \`${shortSha(cycleStart)}\` is ${NON_APP_PATH_SUMMARY}, if any did${qualifier}.` : `${headline} Muggle verified \`${"NO_APP_LOGIC_CHANGE" /* NoAppLogicChange */}\` \u2014 every path changed since \`${shortSha(cycleStart)}\` is ${NON_APP_PATH_SUMMARY}${qualifier}.`;
  return `${WALKTHROUGH_SLOT_MARKER}
${WALKTHROUGH_SKIPPED_MARKER}
${WALKTHROUGH_COMMENT_HEADING}

${verdict}

` + evidence;
}
function lastFullRunOf(body) {
  const status = classifyComment(body);
  if (status === "reported" /* Reported */) {
    return withoutRerunNotice(body).replace(REPORT_SENTINEL_TAG, "").trim();
  }
  if (status !== "skipped" /* Skipped */) return null;
  const start = body.indexOf(LAST_FULL_RUN_OPENING);
  if (start === -1) return null;
  return body.slice(start + LAST_FULL_RUN_OPENING.length).replace(/\s*<\/details>\s*$/, "").trim();
}
var formatUtcMinute = (date) => `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
function hasRerunNotice(body) {
  return body.includes(RERUN_NOTICE_OPENING);
}
function withoutRerunNotice(body) {
  return body.replace(RERUN_NOTICE_BLOCK, "");
}
function withRerunNotice(body, startedAt) {
  return `${RERUN_NOTICE_OPENING}
> **A new E2E run is in progress** \u2014 started ${formatUtcMinute(startedAt)}. The results below are from the previous run; this comment updates when the new run finishes.
${RERUN_NOTICE_CLOSING}

` + withoutRerunNotice(body);
}
function classifyComment(body) {
  if (body.includes(REPORT_SENTINEL)) return "reported" /* Reported */;
  if (!body.includes(WALKTHROUGH_SLOT_MARKER)) return "not-designated" /* NotDesignated */;
  if (body.includes(WALKTHROUGH_SKIPPED_MARKER) && !body.includes(RETIRED_UNREASONED_SKIP_HEADLINE)) {
    return "skipped" /* Skipped */;
  }
  return "pending" /* Pending */;
}
function walkthroughVerdict(bodies) {
  const statuses = bodies.map(classifyComment);
  if (statuses.includes("reported" /* Reported */) || statuses.includes("skipped" /* Skipped */)) {
    return "satisfied" /* Satisfied */;
  }
  if (statuses.includes("pending" /* Pending */)) return "pending" /* Pending */;
  return "missing" /* Missing */;
}

// src/guardrails/walkthroughOwed.ts
function runGh(args) {
  const timeoutMs = boundedChildTimeoutMs(GH_LOOKUP_TIMEOUT_MS);
  if (timeoutMs === null) return null;
  try {
    return execFileSync("gh", args, {
      encoding: "utf-8",
      timeout: timeoutMs,
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true
    });
  } catch {
    return null;
  }
}
var defaultPrWalkthroughLookup = {
  branchPrUrl: () => {
    const url = runGh(["pr", "view", "--json", "url", "-q", ".url"])?.trim();
    return url && url.startsWith("http") ? url : null;
  },
  // Scans the description as well as the comments: a PR opened through the
  // walkthrough's render-for-new-PR mode, or by a muggle-do release that
  // embedded it in the body, carries the walkthrough there, and a
  // comments-only check would report that PR as owing one it already carries.
  prCarriesWalkthrough: (prUrl, acceptsSkip) => {
    const rendered = runGh(["pr", "view", prUrl, "--json", "body,comments"]);
    if (rendered === null) return true;
    return carriesCurrentWalkthrough(rendered, acceptsSkip);
  }
};
function carriesCurrentWalkthrough(rendered, acceptsSkip) {
  if (hasRerunNotice(rendered)) return false;
  return rendered.includes(REPORT_SENTINEL) || acceptsSkip && rendered.includes(WALKTHROUGH_SKIPPED_MARKER);
}
function scanForOwedWalkthroughs(state, scope, lookup = defaultPrWalkthroughLookup) {
  const candidates = new Set(state.prsHandled.filter(scope.isPrInScope));
  const branchPrUrl = lookup.branchPrUrl();
  if (branchPrUrl && (scope.isBranchPrInScope || scope.isPrInScope(branchPrUrl))) candidates.add(branchPrUrl);
  const owed = [];
  const verified2 = [];
  for (const prUrl of candidates) {
    const acceptsSkip = state.e2eRun !== true || isPrCoveredBySkip(state, prUrl);
    if (lookup.prCarriesWalkthrough(prUrl, acceptsSkip)) verified2.push(prUrl);
    else owed.push(prUrl);
  }
  return { owed, verified: verified2 };
}
function isWalkthroughGateArmed(state) {
  const isSkipUnsettled = state.e2eSkipDeclaration !== void 0 && state.e2eSkipSettledOnPrs !== true;
  const isOwed = state.e2eRun === true || isSkipUnsettled;
  return isOwed && state.walkthroughsVerified !== true && state.walkthroughSkipped !== true;
}
function isWalkthroughScanCurrent(scan2, state) {
  const scanned = new Set(scan2.prsHandled);
  const coversHandledPrs = scanned.size === new Set(state.prsHandled).size && state.prsHandled.every((prUrl) => scanned.has(prUrl));
  const postedAt = state.walkthroughPostedAt;
  const followsLastPost = postedAt === void 0 || (scan2.startedAt ?? 0) >= postedAt;
  return coversHandledPrs && followsLastPost;
}
function withoutPostedPrs(prUrls, state) {
  const postedPrUrls = new Set(state.walkthroughPostedPrUrls ?? []);
  return prUrls.filter((prUrl) => !postedPrUrls.has(prUrl));
}
function applyPrOpenedToWalkthroughs(state) {
  if (state.walkthroughsVerified !== true && state.e2eSkipSettledOnPrs !== true) return state;
  return { ...state, walkthroughsVerified: false, e2eSkipSettledOnPrs: false };
}
function walkthroughGateDecision(state, owedPrUrls, maxBlocks = MAX_WALKTHROUGH_BLOCKS) {
  const blockCount = state.walkthroughBlockCount ?? 0;
  if (!isWalkthroughGateArmed(state) || owedPrUrls.length === 0) {
    return { action: "none" /* None */, blockCount, owed: owedPrUrls };
  }
  if (blockCount >= maxBlocks) {
    return { action: "release" /* Release */, blockCount, owed: owedPrUrls };
  }
  return { action: "block" /* Block */, blockCount: blockCount + 1, owed: owedPrUrls };
}

// src/pr-watch/attempts.ts
function recordedCount(counts, key) {
  const recorded = counts?.[key];
  return typeof recorded === "number" && Number.isFinite(recorded) ? recorded : 0;
}
function rebaseAttemptsFor(lastSeenEntry, rebaseKey) {
  return recordedCount(lastSeenEntry.conflict_resolve_attempts, rebaseKey);
}
function ciFixAttemptsFor(lastSeenEntry, headSha) {
  return recordedCount(lastSeenEntry.ci_fix_attempts, headSha);
}
function isRebaseKeyAttempted(lastSeenEntry, rebaseKey) {
  return rebaseAttemptsFor(lastSeenEntry, rebaseKey) >= 1;
}
function isCiHeadAttempted(lastSeenEntry, headSha) {
  return ciFixAttemptsFor(lastSeenEntry, headSha) >= 1;
}
function isRebaseBudgetExhausted(lastSeenEntry, maxCatchUpRebases) {
  const catchUpRebases = lastSeenEntry.catch_up_rebases;
  return maxCatchUpRebases !== null && typeof catchUpRebases === "number" && catchUpRebases >= maxCatchUpRebases;
}

// src/pr-watch/forwardHold.ts
function isForwardStagesInFlight(lastSeenEntry) {
  return lastSeenEntry.forward_stages_in_flight === true;
}

// src/transcript/constants.ts
var USER_ENTRY_TYPE = "user";
var HUMAN_ORIGIN_KIND = "human";
var TEXT_CONTENT_PART_TYPE = "text";
var TOOL_RESULT_CONTENT_PART_TYPE = "tool_result";
var ASSISTANT_ENTRY_TYPE = "assistant";
var TOOL_USE_CONTENT_PART_TYPE = "tool_use";

// src/transcript/userTurns.ts
function userAuthoredText(entry) {
  if (entry.type !== USER_ENTRY_TYPE) return null;
  if (entry.isMeta || entry.isCompactSummary || entry.isSidechain || entry.toolUseResult !== void 0) return null;
  if (entry.origin != null && entry.origin.kind !== HUMAN_ORIGIN_KIND) return null;
  const content = entry.message?.content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return null;
  const parts = content;
  if (parts.some((part) => part?.type === TOOL_RESULT_CONTENT_PART_TYPE)) return null;
  return parts.filter((part) => part?.type === TEXT_CONTENT_PART_TYPE && typeof part.text === "string").map((part) => part.text).join("\n");
}
function userAuthoredTextsContaining(transcriptJsonl, literal) {
  const texts = [];
  for (const line of transcriptJsonl.split("\n")) {
    if (!line.includes(literal)) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    const text = userAuthoredText(entry);
    if (text !== null && text.includes(literal)) texts.push(text);
  }
  return texts;
}
function readFileTail(filePath, maxBytes) {
  let descriptor;
  try {
    descriptor = openSync(filePath, "r");
    const fileSize = fstatSync(descriptor).size;
    const length = Math.min(fileSize, maxBytes);
    const tail = Buffer.alloc(length);
    readSync(descriptor, tail, 0, length, fileSize - length);
    return tail.toString("utf-8");
  } catch {
    return null;
  } finally {
    if (descriptor !== void 0) closeSync(descriptor);
  }
}

// src/guardrails/watchFollowThrough.ts
function mtimeMsOf(filePath) {
  try {
    return statSync(filePath).mtimeMs;
  } catch {
    return void 0;
  }
}
function isDueRecordSuperseded(slotPath, slotPr, dueRecord) {
  if (!slotPr.head_sha || slotPr.head_sha === dueRecord.headSha) return false;
  const prsWrittenAtMs = mtimeMsOf(join(slotPath, PRS_FILE_NAME));
  const dueWrittenAtMs = mtimeMsOf(join(slotPath, WATCH_DUE_FILE_NAME));
  return prsWrittenAtMs !== void 0 && dueWrittenAtMs !== void 0 && prsWrittenAtMs > dueWrittenAtMs;
}
function unhandledFeedbackLine(slotPath, lastSeenEntry, dueRecord) {
  const watermarkFields = parseEnvFileLines(readSlotText(join(slotPath, WATCH_WATERMARK_FILE_NAME)));
  const handledCommentId = Number(watermarkFields[WATCH_WATERMARK_COMMENT_FIELD] ?? "0") || 0;
  const unhandled = resolveUnhandledFeedback(lastSeenEntry, {
    ...dueRecord.feedback,
    unansweredThreadComments: dueRecord.feedback.unansweredThreadComments.filter(
      (threadComment) => threadComment.commentId > handledCommentId
    )
  });
  if (unhandled.reviewIds.length === 0 && unhandled.conversationCommentIds.length === 0) return void 0;
  return `reviews=[${unhandled.reviewIds.join(" ")}] conversation=[${unhandled.conversationCommentIds.join(" ")}]`;
}
function owedWorkInSlot(slotPath, slug, sessionId2, preferences) {
  if (slug.endsWith(STOPPED_SLOT_SUFFIX)) return [];
  const dueRecord = parseWatchDueRecord(readSlotText(join(slotPath, WATCH_DUE_FILE_NAME)));
  const undeliveredWakeLine = undeliveredWakeLineIn(slotPath);
  if (!dueRecord && undeliveredWakeLine === void 0) return [];
  if (readJsonRecord(join(slotPath, OWNER_FILE_NAME)).session_id !== sessionId2) return [];
  if (isSlotFinalized(slotPath)) return [];
  const slotPr = readSlotPr(slotPath);
  const prUrl = slotPr?.url;
  const prNumber = slotPr?.number;
  if (!slotPr?.repo || typeof prUrl !== "string" || typeof prNumber !== "number") return [];
  if (TERMINAL_SLOT_PR_STATES.includes((slotPr.state ?? "").toLowerCase())) return [];
  const lastSeenEntry = lastSeenEntryFor(readSlotText(join(slotPath, LAST_SEEN_FILE_NAME)), `${slotPr.repo}#${prNumber}`);
  if (isForwardStagesInFlight(lastSeenEntry)) return [];
  const workOn = (kind, dueOn) => ({
    kind,
    slug,
    prUrl,
    prNumber,
    dueOn
  });
  const owed = [];
  if (undeliveredWakeLine !== void 0) owed.push(workOn("pending-wake" /* PendingWake */, undeliveredWakeLine));
  if (!dueRecord) return owed;
  const feedbackLine = unhandledFeedbackLine(slotPath, lastSeenEntry, dueRecord);
  if (feedbackLine !== void 0) owed.push(workOn("review-feedback" /* ReviewFeedback */, feedbackLine));
  if (isDueRecordSuperseded(slotPath, slotPr, dueRecord)) return owed;
  const isRebaseOwed = dueRecord.rebaseDueKey !== "" && preferences.autoRebase === ALWAYS_PREFERENCE_VALUE && !isRebaseBudgetExhausted(lastSeenEntry, preferences.maxCatchUpRebases) && !isRebaseKeyAttempted(lastSeenEntry, dueRecord.rebaseDueKey);
  if (isRebaseOwed) owed.push(workOn("rebase" /* Rebase */, dueRecord.rebaseDueKey));
  if (dueRecord.ciRedHeadSha !== "" && !isCiHeadAttempted(lastSeenEntry, dueRecord.ciRedHeadSha)) {
    owed.push(workOn("fix-ci" /* FixCi */, dueRecord.ciRedHeadSha));
  }
  return owed;
}
function findOwedWatchWork(sessionId2, preferences, sessionsDirOverride) {
  const sessionsDir = join(homedir(), ...MUGGLE_DO_SESSIONS_PATH_SEGMENTS);
  let slugs;
  try {
    slugs = readdirSync(sessionsDir);
  } catch {
    return [];
  }
  return slugs.flatMap((slug) => owedWorkInSlot(join(sessionsDir, slug), slug, sessionId2, preferences));
}
function heldPrNumbersIn(transcriptJsonl) {
  const heldPrNumbers = /* @__PURE__ */ new Set();
  for (const userText of userAuthoredTextsContaining(transcriptJsonl, WATCH_HOLD_PHRASE_PREFIX)) {
    for (const hold of userText.matchAll(WATCH_HOLD_INSTRUCTION)) heldPrNumbers.add(Number(hold[1]));
  }
  return [...heldPrNumbers];
}
function applyWatchHolds(state, heldPrNumbers) {
  const recorded = state.watchHeldPrNumbers ?? [];
  const newlyHeld = heldPrNumbers.filter((prNumber) => !recorded.includes(prNumber));
  if (newlyHeld.length === 0) return state;
  return { ...state, watchHeldPrNumbers: [...recorded, ...newlyHeld] };
}
function watchFollowThroughDecision(state, owedWork) {
  const heldPrNumbers = state.watchHeldPrNumbers ?? [];
  const owed = owedWork.filter((work) => !heldPrNumbers.includes(work.prNumber));
  const blockCount = state.watchFollowThroughBlockCount ?? 0;
  if (owed.length === 0) return { action: "none" /* None */, blockCount, owed };
  return { action: "block" /* Block */, blockCount: blockCount + 1, owed };
}

// src/guardrails/toolResponse.ts
function flattenToolResponse(toolResponse) {
  const rendered = [];
  const collect = (value) => {
    if (typeof value === "string") rendered.push(value);
    else if (Array.isArray(value)) value.forEach(collect);
    else if (value && typeof value === "object") Object.values(value).forEach(collect);
  };
  collect(toolResponse);
  return rendered.join("\n");
}

// src/guardrails/debugPath.ts
var DEBUG_SKIP_MARKER = /^\s*echo\s+["']?MUGGLE_DEBUG_SKIP\b/;
var serialize = (input2) => `${JSON.stringify(input2.tool_input ?? {})}
${JSON.stringify(input2.tool_response ?? {})}`;
function detectFailedRunId(input2) {
  if (!MUGGLE_EXECUTION_TOOL.test(input2.tool_name ?? "")) return void 0;
  const rendered = flattenToolResponse(input2.tool_response);
  const status = MUGGLE_RUN_STATUS_LINE.exec(rendered)?.[1];
  if (!status || status.toLowerCase() === MUGGLE_RUN_PASSED_STATUS) return void 0;
  return MUGGLE_RUN_ID_LINE.exec(rendered)?.[1];
}
function applyFailedRun(state, runId) {
  if ((state.failedRuns ?? []).includes(runId)) return state;
  return { ...state, failedRuns: [...state.failedRuns ?? [], runId] };
}
function detectDebugEvidenceRunIds(input2, owedRunIds) {
  const toolName = input2.tool_name ?? "";
  const isDiagnosisEmit = MUGGLE_EVENT_EMIT_TOOL.test(toolName) && FAILURE_DIAGNOSIS_EVENT.test(input2.tool_input?.eventType ?? "");
  if (!isDiagnosisEmit && !MUGGLE_FEEDBACK_CREATE_TOOL.test(toolName)) return [];
  if (callFailed(input2)) return [];
  const payload = serialize(input2);
  return owedRunIds.filter((runId) => payload.includes(runId));
}
function applyDebugEvidence(state, runIds) {
  const debugged = [...state.debuggedRuns ?? []];
  for (const runId of runIds) if (!debugged.includes(runId)) debugged.push(runId);
  if (debugged.length === (state.debuggedRuns ?? []).length) return state;
  return { ...state, debuggedRuns: debugged };
}
function isDebugSkipMarker(command) {
  return DEBUG_SKIP_MARKER.test(command);
}
function applyDebugSkip(state, command) {
  if (!isDebugSkipMarker(command)) return state;
  const namedRuns = (state.failedRuns ?? []).filter((runId) => command.includes(runId));
  if (namedRuns.length > 0) return applyDebugEvidence(state, namedRuns);
  if (state.debugSkipped === true) return state;
  return { ...state, debugSkipped: true };
}
function undebuggedFailedRuns(state) {
  const debugged = new Set(state.debuggedRuns ?? []);
  return (state.failedRuns ?? []).filter((runId) => !debugged.has(runId));
}
function debugGateDecision(state, maxBlocks = MAX_DEBUG_BLOCKS, now = Date.now()) {
  const blockCount = state.debugBlockCount ?? 0;
  const undebugged = undebuggedFailedRuns(state);
  if (state.debugSkipped === true || undebugged.length === 0 || isE2eDelegationInFlight(state, now)) {
    return { action: "none" /* None */, blockCount, undebugged };
  }
  if (blockCount >= maxBlocks) {
    return { action: "release" /* Release */, blockCount, undebugged };
  }
  return { action: "block" /* Block */, blockCount: blockCount + 1, undebugged };
}
function resolvePluginRoot(env = process.env) {
  return env.CLAUDE_PLUGIN_ROOT || env.CURSOR_PLUGIN_ROOT || dirname(dirname(fileURLToPath(import.meta.url)));
}

// src/guardrails/mandatoryStages.ts
var FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---/;
var SEQUENCE_ENTRY = /^\s*-\s*(.+?)\s*$/;
var FLOW_LIST = /^\s*\[(.*)\]\s*$/;
var STAGE_SKIP_MARKER = /^\s*echo\s+["']?MUGGLE_STAGE_SKIP\b/;
var SKILLS_DIR_NAME = "skills";
var SKILL_ENTRY_FILE_NAME = "SKILL.md";
var SKILLS_PATH_SEGMENT = `/${SKILLS_DIR_NAME}/`;
var SINGLE_PATH_SEGMENT = /^[A-Za-z0-9._-]+$/;
var SHELL_VARIABLE_REFERENCE = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)/g;
var MARKDOWN_FILE = /\.md$/i;
var unquote2 = (raw) => raw.trim().replace(/^["']|["']$/g, "").trim();
function parseDeclaredStages(skillMarkdown) {
  const frontmatter = FRONTMATTER.exec(skillMarkdown)?.[1];
  if (!frontmatter) return [];
  const lines = frontmatter.split(/\r?\n/);
  const keyIndex = lines.findIndex(
    (line) => line.startsWith(`${MANDATORY_STAGES_FRONTMATTER_KEY}:`)
  );
  if (keyIndex < 0) return [];
  const inlineValue = lines[keyIndex].slice(MANDATORY_STAGES_FRONTMATTER_KEY.length + 1).trim();
  const flowEntries = FLOW_LIST.exec(inlineValue)?.[1];
  if (flowEntries !== void 0) {
    return flowEntries.split(",").map(unquote2).filter((entry) => entry.length > 0);
  }
  const declared = [];
  for (const line of lines.slice(keyIndex + 1)) {
    const entry = SEQUENCE_ENTRY.exec(line);
    if (!entry) break;
    declared.push(unquote2(entry[1]));
  }
  return declared;
}
function normalizeStagePath(filePath) {
  return filePath.replaceAll("\\", "/").toLowerCase();
}
function stageLabel(normalizedStagePath) {
  const insideSkills = normalizedStagePath.lastIndexOf(SKILLS_PATH_SEGMENT);
  if (insideSkills < 0) return normalizedStagePath;
  return normalizedStagePath.slice(insideSkills + SKILLS_PATH_SEGMENT.length);
}
function resolvePluginSkillsRoot() {
  return join(resolvePluginRoot(), SKILLS_DIR_NAME);
}
function resolveSkillNameFromToolInput(toolInput) {
  if (!toolInput) return void 0;
  const indexed = toolInput;
  for (const inputKey of SKILL_NAME_INPUT_KEYS) {
    const value = indexed[inputKey];
    if (typeof value !== "string" || value.trim().length === 0) continue;
    const skillName = value.trim().split(":").pop()?.replace(/^\//, "") ?? "";
    return SINGLE_PATH_SEGMENT.test(skillName) ? skillName : void 0;
  }
  return void 0;
}
var isInsideDirectory = (candidatePath, directory) => normalizeStagePath(candidatePath).startsWith(`${normalizeStagePath(directory)}/`);
function resolveDeclaredStagePaths(declaringFile, skillsRootDir) {
  if (!existsSync(declaringFile)) return [];
  const declaringDir = dirname(declaringFile);
  const resolved = [];
  for (const declared of parseDeclaredStages(readFileSync(declaringFile, "utf-8"))) {
    if (isAbsolute(declared)) continue;
    const stagePath = [resolve(declaringDir, declared), resolve(skillsRootDir, declared)].find(
      (candidate) => isInsideDirectory(candidate, skillsRootDir) && existsSync(candidate)
    );
    if (!stagePath) continue;
    const normalized = normalizeStagePath(stagePath);
    if (!resolved.includes(normalized)) resolved.push(normalized);
  }
  return resolved;
}
function resolveSkillStagePaths(skillName, skillsRootDir) {
  return resolveDeclaredStagePaths(join(skillsRootDir, skillName, SKILL_ENTRY_FILE_NAME), skillsRootDir);
}
function resolveRouteStagePaths(state, readPath, skillsRootDir) {
  if (!state.lastInvokedSkillName) return [];
  if (basename(readPath).toLowerCase() === SKILL_ENTRY_FILE_NAME.toLowerCase()) return [];
  if (!isInsideDirectory(readPath, skillsRootDir)) return [];
  return resolveDeclaredStagePaths(readPath, skillsRootDir);
}
function applyDeclaredStages(state, stagePaths) {
  const owed = state.mandatoryStages ?? [];
  const added = stagePaths.filter(
    (stagePath, index) => !owed.includes(stagePath) && stagePaths.indexOf(stagePath) === index
  );
  if (added.length === 0) return state;
  return { ...state, mandatoryStages: [...owed, ...added] };
}
function applySkillInvocation(state, skillName, stagePaths) {
  const declared = applyDeclaredStages(state, stagePaths);
  if (declared === state && state.lastInvokedSkillName === skillName) return state;
  return { ...declared, lastInvokedSkillName: skillName };
}
function isSkillTreeMarkdown(filePath) {
  const normalized = normalizeStagePath(filePath);
  return normalized.includes(SKILLS_PATH_SEGMENT) && MARKDOWN_FILE.test(normalized);
}
function applyStageRead(state, filePath) {
  const stagePath = normalizeStagePath(filePath);
  if ((state.stagesRead ?? []).includes(stagePath)) return state;
  return { ...state, stagesRead: [...state.stagesRead ?? [], stagePath] };
}
function expandShellWord(word, variables) {
  const withHome = word === "~" || word.startsWith("~/") ? `${homedir()}${word.slice(1)}` : word;
  return withHome.replace(
    SHELL_VARIABLE_REFERENCE,
    (_reference, bracedName, bareName) => variables[bracedName ?? bareName ?? ""] ?? ""
  );
}
function detectShellStageReads(command, cwd, env = process.env) {
  const variables = { ...env };
  let workingDirectory = cwd ?? process.cwd();
  const readPaths = [];
  for (const words of splitShellCommands(command)) {
    let programIndex = 0;
    const assignments = [];
    for (; programIndex < words.length; programIndex += 1) {
      const assignment = SHELL_ASSIGNMENT.exec(words[programIndex]);
      if (!assignment) break;
      assignments.push([assignment[1], expandShellWord(assignment[2], variables)]);
    }
    const programWord = words[programIndex];
    if (programWord === void 0 || programWord === "export") {
      for (const word of words.slice(programIndex + 1)) {
        const exported = SHELL_ASSIGNMENT.exec(word);
        if (exported) assignments.push([exported[1], expandShellWord(exported[2], variables)]);
      }
      for (const [name, value] of assignments) variables[name] = value;
      continue;
    }
    const program = normalizeProgramName(programWord);
    const argumentWords = words.slice(programIndex + 1).map((word) => expandShellWord(word, variables));
    if (program === "cd") {
      const target = argumentWords.find((word) => !word.startsWith("-"));
      if (target) workingDirectory = resolveShellPath(target, workingDirectory);
      continue;
    }
    if (!FILE_PRINTING_PROGRAMS.includes(program)) continue;
    for (const argument of argumentWords) {
      if (argument.startsWith("-") || !MARKDOWN_FILE.test(argument)) continue;
      const readPath = resolveShellPath(argument, workingDirectory);
      const readKey = normalizeStagePath(readPath);
      const isRecorded = readPaths.some((recordedPath) => normalizeStagePath(recordedPath) === readKey);
      if (isSkillTreeMarkdown(readPath) && !isRecorded) readPaths.push(readPath);
    }
  }
  return readPaths;
}
function unreadMandatoryStages(state) {
  const read = new Set(state.stagesRead ?? []);
  return (state.mandatoryStages ?? []).filter((stagePath) => !read.has(stagePath));
}
function isStageSkipMarker(command) {
  return STAGE_SKIP_MARKER.test(command);
}
function applyStageSkip(state, skipped) {
  if (!skipped || state.stageSkipped === true) return state;
  return { ...state, stageSkipped: true };
}
function stageGateDecision(state, unreadStagePaths, maxBlocks = MAX_STAGE_BLOCKS) {
  const blockCount = state.stageBlockCount ?? 0;
  if (state.stageSkipped === true || unreadStagePaths.length === 0) {
    return { action: "none" /* None */, blockCount, unread: unreadStagePaths };
  }
  if (blockCount >= maxBlocks) {
    return { action: "release" /* Release */, blockCount, unread: unreadStagePaths };
  }
  return { action: "block" /* Block */, blockCount: blockCount + 1, unread: unreadStagePaths };
}

// src/guardrails/invokedCommand.ts
function invokesCommand(shellCommand, targetCommands) {
  return splitShellCommands(shellCommand).some((commandWords) => {
    const programIndex = commandWords.findIndex((word) => !COMMAND_PREFIX_WORDS.includes(word) && !SHELL_ASSIGNMENT.test(word));
    if (programIndex < 0) return false;
    const programWords = commandWords.slice(programIndex);
    if (runsTarget(programWords, targetCommands)) return true;
    const program = normalizeProgramName(programWords[0]);
    if (program === "eval") return invokesCommand(programWords.slice(1).join(" "), targetCommands);
    return COMMAND_LAUNCHER_PROGRAMS.includes(program) && programWords.some((_word, operandIndex) => runsTarget(programWords.slice(operandIndex), targetCommands));
  });
}
function runsTarget(programWords, targetCommands) {
  const script = inlineShellScript(programWords);
  if (script !== void 0) return invokesCommand(script, targetCommands);
  const invokedWords = [normalizeProgramName(programWords[0]), ...programWords.slice(1)];
  return targetCommands.some((targetWords) => targetWords.every((word, wordIndex) => invokedWords[wordIndex] === word));
}

// src/guardrails/prTerminal.ts
function terminalProvenance(input2) {
  const command = input2.tool_input?.command;
  if (command === void 0) return { acceptsForgeLine: true, acceptsMonitorLine: true };
  return {
    acceptsForgeLine: invokesCommand(command, FORGE_TERMINAL_COMMANDS),
    acceptsMonitorLine: WATCH_TERMINAL_CMD.test(command)
  };
}
function forgeTerminalEvent(successLine, verdict) {
  const [, repoPath, prNumber] = successLine;
  return { prNumber: Number(prNumber), verdict, ...repoPath ? { repoPath } : {} };
}
function detectPrTerminal(input2) {
  if (!isShellToolCall(input2) && input2.tool_name !== "Monitor") return null;
  const response = input2.tool_response;
  const provenance = terminalProvenance(input2);
  const haystack = [response?.stdout, response?.stderr, response?.output, response?.content].filter((part) => typeof part === "string").join("\n");
  const mergedMatch = provenance.acceptsForgeLine ? haystack.match(GH_PR_MERGED_LINE) : null;
  if (mergedMatch) {
    return forgeTerminalEvent(mergedMatch, "merged" /* Merged */);
  }
  const closedMatch = provenance.acceptsForgeLine ? haystack.match(GH_PR_CLOSED_LINE) : null;
  if (closedMatch) {
    return forgeTerminalEvent(closedMatch, "closed" /* Closed */);
  }
  const monitorMatch = provenance.acceptsMonitorLine ? haystack.match(PR_MONITOR_TERMINAL_LINE) : null;
  if (monitorMatch) {
    return {
      prNumber: Number(monitorMatch[1]),
      verdict: monitorMatch[2] === "MERGED" ? "merged" /* Merged */ : "closed" /* Closed */,
      isWatchReport: true
    };
  }
  return null;
}
function detectPrReopened(input2) {
  if (!isShellToolCall(input2)) return null;
  if (!terminalProvenance(input2).acceptsForgeLine) return null;
  const response = input2.tool_response;
  const haystack = [response?.stdout, response?.stderr, response?.output, response?.content].filter((part) => typeof part === "string").join("\n");
  const reopenedMatch = haystack.match(GH_PR_REOPENED_LINE);
  return reopenedMatch ? Number(reopenedMatch[1]) : null;
}
function applyPrReopened(state, prNumber) {
  const pending = state.terminalPending ?? [];
  const handled = state.terminalHandled ?? [];
  if (!pending.includes(prNumber) && !handled.includes(prNumber)) return state;
  return {
    ...state,
    terminalPending: pending.filter((number) => number !== prNumber),
    terminalHandled: handled.filter((number) => number !== prNumber)
  };
}
function applyPrTerminalDetected(state, prNumber) {
  const pending = state.terminalPending ?? [];
  const handled = state.terminalHandled ?? [];
  if (pending.includes(prNumber) || handled.includes(prNumber)) return state;
  return { ...state, terminalPending: [...pending, prNumber] };
}
function applyNextOptionsOffered(state) {
  const pending = state.terminalPending ?? [];
  if (pending.length === 0) return state;
  return {
    ...state,
    terminalPending: [],
    terminalHandled: [...state.terminalHandled ?? [], ...pending],
    terminalBlockCount: 0
  };
}
function closingMessageAsksUser(closingMessage) {
  return typeof closingMessage === "string" && closingMessage.includes("?");
}
function closingMessageOffersNextOptions(closingMessage) {
  if (typeof closingMessage !== "string") return false;
  const offeredOptionCount = closingMessage.split(/\r?\n/).filter((line) => NUMBERED_OPTION_LINE.test(line)).length;
  return offeredOptionCount >= MIN_OFFERED_OPTIONS || closingMessageAsksUser(closingMessage);
}
function prTerminalGateDecision(state, maxBlocks = MAX_PR_TERMINAL_BLOCKS) {
  const blockCount = state.terminalBlockCount ?? 0;
  if ((state.terminalPending ?? []).length === 0) {
    return { action: "none" /* None */, blockCount };
  }
  if (blockCount >= maxBlocks) {
    return { action: "release" /* Release */, blockCount };
  }
  return { action: "block" /* Block */, blockCount: blockCount + 1 };
}

// src/guardrails/preExecutionClassification.ts
var CLASSIFICATION_SKIP_MARKER = /^\s*echo\s+["']?MUGGLE_CLASSIFY_SKIP\b/;
function detectClassifiedTestCaseId(input2) {
  if (!MUGGLE_EVENT_EMIT_TOOL.test(input2.tool_name ?? "")) return void 0;
  if (input2.tool_input?.eventType !== PRE_EXECUTION_CLASSIFICATION_EVENT) return void 0;
  if (callFailed(input2)) return void 0;
  return input2.tool_input?.testCaseId ?? ANY_TEST_CASE;
}
function applyClassifiedTestCase(state, testCaseId) {
  if ((state.classifiedTestCaseIds ?? []).includes(testCaseId)) return state;
  return { ...state, classifiedTestCaseIds: [...state.classifiedTestCaseIds ?? [], testCaseId] };
}
function resolveExecutionTargetTestCaseId(input2) {
  if (!MUGGLE_EXECUTION_TOOL.test(input2.tool_name ?? "")) return void 0;
  return input2.tool_input?.testCase?.id ?? input2.tool_input?.testScript?.testCaseId;
}
function isClassificationSkipMarker(command) {
  return CLASSIFICATION_SKIP_MARKER.test(command);
}
function applyClassificationSkip(state, skipped) {
  if (!skipped || state.classificationSkipped === true) return state;
  return { ...state, classificationSkipped: true };
}
function classificationGateDecision(state, input2) {
  if (state.lastInvokedSkillName !== MUGGLE_TEST_SKILL_NAME) return { deny: false };
  if (state.classificationSkipped === true) return { deny: false };
  const testCaseId = resolveExecutionTargetTestCaseId(input2);
  if (!testCaseId) return { deny: false };
  const classified = state.classifiedTestCaseIds ?? [];
  if (classified.includes(ANY_TEST_CASE) || classified.includes(testCaseId)) return { deny: false };
  return { deny: true, testCaseId };
}

// src/guardrails/stateCommit.ts
function applyToolOutcome(state, outcome) {
  const withRun = applyRecordedRun(applyTestedChange(state, outcome.testedChange), outcome.run);
  const declared = applyE2eSkipDeclaration(withRun, outcome.acceptedSkip);
  const recorded = isEnvironmentSkip(outcome.acceptedSkip) ? applyE2eSkipScope(declared, outcome.skipVerifiedChange) : declared;
  const withWatchSkip = applyWatchSkip(recorded, outcome.isWatchSkip);
  const withBuildSkip = applyBuildSkip(withWatchSkip, outcome.isBuildSkip);
  const withWalkthroughPost = applyWalkthroughPosted(
    withBuildSkip,
    outcome.isWalkthroughPosted,
    outcome.walkthroughPostedAt,
    outcome.walkthroughPostTargets
  );
  const withWalkthroughSkip = applyWalkthroughSkip(withWalkthroughPost, outcome.isWalkthroughSkip);
  return outcome.failedRunId ? applyFailedRun(withWalkthroughSkip, outcome.failedRunId) : withWalkthroughSkip;
}
function applyStageSignals(state, signals) {
  const withStageSkip = applyStageSkip(state, signals.isStageSkip);
  const withClassificationSkip = applyClassificationSkip(withStageSkip, signals.isClassificationSkip);
  const withDebugSkip = applyDebugSkip(withClassificationSkip, signals.debugSkipCommand ?? "");
  const withClassification = signals.classifiedTestCaseId ? applyClassifiedTestCase(withDebugSkip, signals.classifiedTestCaseId) : withDebugSkip;
  return applyDebugEvidence(withClassification, signals.debugEvidenceRunIds);
}
function applyMugglePrs(state, prUrls) {
  const recorded = state.mugglePrs ?? [];
  const added = prUrls.filter((prUrl) => !recorded.includes(prUrl));
  if (state.mugglePrs !== void 0 && added.length === 0) return state;
  return { ...state, mugglePrs: [...recorded, ...added] };
}
function applyTestedChange(state, testedChange) {
  const recorded = state.e2eTestedChanges ?? [];
  if (!testedChange || recorded.some((change) => isSameChange(change, testedChange))) return state;
  return { ...state, e2eTestedChanges: [...recorded, testedChange] };
}
function applyBuildEntry(state, isBuildEntry) {
  return isBuildEntry && state.muggleBuildEntered !== true ? { ...state, muggleBuildEntered: true } : state;
}
function applySkillInvocationMutation(state, mutation) {
  const withSkill = applySkillInvocation(state, mutation.skillName, mutation.stagePaths);
  const withTestedChange = applyTestedChange(withSkill, mutation.testedChange);
  return applyRecordedRun(applyBuildEntry(withTestedChange, mutation.isBuildEntry), mutation.emittedRun);
}
function applyPrHandled(state, prUrl) {
  return state.prsHandled.includes(prUrl) ? state : { ...state, prsHandled: [...state.prsHandled, prUrl] };
}
function applyFields(state, fields) {
  const isUnchanged = Object.entries(fields).every(
    ([field, value]) => state[field] === value
  );
  return isUnchanged ? state : { ...state, ...fields };
}
function applyStateMutation(state, mutation) {
  switch (mutation.kind) {
    case "tool-outcome" /* ToolOutcome */:
      return applyToolOutcome(state, mutation);
    case "skill-invocation" /* SkillInvocation */:
      return applySkillInvocationMutation(state, mutation);
    case "pr-opened" /* PrOpened */:
      return applyPrOpenedToSkipScope(
        applyPrOpenedToWalkthroughs(applyMugglePrs(applyPrHandled(state, mutation.prUrl), mutation.mugglePrUrls ?? [])),
        mutation.prUrl,
        mutation.prChange
      );
    case "muggle-prs" /* MugglePrs */:
      return applyMugglePrs(state, mutation.prUrls);
    case "pr-terminal" /* PrTerminal */:
      return applyPrTerminalDetected(state, mutation.prNumber);
    case "pr-reopened" /* PrReopened */:
      return applyPrReopened(state, mutation.prNumber);
    case "next-options-offered" /* NextOptionsOffered */:
      return applyNextOptionsOffered(state);
    case "e2e-delegation" /* E2eDelegation */:
      return applyE2eDelegation(state, mutation.delegation);
    case "watch-follow-through" /* WatchFollowThrough */:
      return { ...applyWatchHolds(state, mutation.heldPrNumbers), watchFollowThroughBlockCount: mutation.blockCount };
    case "stage-reads" /* StageReads */: {
      const withReads = applyBuildEntry(mutation.readPaths.reduce(applyStageRead, state), mutation.isBuildEntry);
      const skillsRootDir = mutation.skillsRootDir;
      if (!skillsRootDir) return withReads;
      const routeStagePaths = mutation.readPaths.flatMap((readPath) => resolveRouteStagePaths(withReads, readPath, skillsRootDir));
      return applyDeclaredStages(withReads, routeStagePaths);
    }
    case "stage-signals" /* StageSignals */:
      return applyStageSignals(state, mutation);
    case "fields" /* Fields */:
      return applyFields(state, mutation.fields);
  }
}
function commitStateMutation(sessionId2, mutation, observedState) {
  if (observedState && applyStateMutation(observedState, mutation) === observedState) return observedState;
  const committed = commitState(sessionId2, (state) => applyStateMutation(state, mutation));
  if (committed) return withShellBlocksReset(committed);
  deferStateMutation(sessionId2, mutation);
  startBackgroundJob("commit-deferred-state" /* CommitDeferredState */, [sessionId2]);
  return withShellBlocksReset(applyStateMutation(readState(sessionId2), mutation));
}
function withShellBlocksReset(state) {
  if (state.e2eRun === true) clearE2eShellBlocks(state.sessionId);
  return state;
}
function commitDeferredSessionState(sessionId2) {
  commitDeferredStateMutations(sessionId2, applyStateMutation);
}

// src/guardrails/prOpened.ts
var CREATE_CMD = /\bgh\s+pr\s+(create|ready)\b/;
var MR_CREATE_CMD = /\bglab\s+mr\s+create\b|\bglab\s+mr\s+update\b.*--ready\b/;
function detectPrOpened(input2) {
  if (!isShellToolCall(input2)) return null;
  const cmd = input2.tool_input?.command ?? "";
  if (!CREATE_CMD.test(cmd) && !MR_CREATE_CMD.test(cmd)) return null;
  const out = `${input2.tool_response?.stdout ?? ""}
${input2.tool_response?.output ?? ""}`;
  const m = out.match(GITHUB_PR_URL) ?? out.match(GITLAB_MR_URL);
  return m ? m[0] : null;
}
function comparablePath(path4) {
  const forwardSlashed = path4.replace(/\\/g, "/").replace(/\/+$/, "");
  return /^[A-Za-z]:/.test(forwardSlashed) ? forwardSlashed.toLowerCase() : forwardSlashed;
}
function slotWorkingTrees(stateText) {
  return [...stateText.matchAll(SLOT_WORKING_TREE_LINE)].map((lineMatch) => ABSOLUTE_PATH_IN_TEXT.exec(lineMatch[1])?.[1]).filter((path4) => path4 !== void 0);
}
function isInsideWorkingTree(cwd, workingTrees) {
  const comparableCwd = comparablePath(cwd);
  return workingTrees.some((workingTree) => {
    const comparableTree = comparablePath(workingTree);
    return comparableCwd === comparableTree || comparableCwd.startsWith(`${comparableTree}/`);
  });
}
function hasOpenPr(slotPath) {
  const slotPr = readSlotPr(slotPath);
  if (typeof slotPr?.url !== "string") return false;
  const recordedState = typeof slotPr.state === "string" ? slotPr.state.toLowerCase() : "";
  return !TERMINAL_SLOT_PR_STATES.includes(recordedState);
}
function iterationFiles(slotPath) {
  try {
    return readdirSync(join(slotPath, SLOT_ITERATIONS_DIR_NAME)).map(
      (fileName) => join(slotPath, SLOT_ITERATIONS_DIR_NAME, fileName)
    );
  } catch {
    return [];
  }
}
function lastTouchedMs(filePaths) {
  return Math.max(
    0,
    ...filePaths.map((filePath) => {
      try {
        return statSync(filePath).mtimeMs;
      } catch {
        return 0;
      }
    })
  );
}
function isForwardCycleInFlight(slotPath, stateText, nowMs) {
  if (stateText === "") return false;
  const stageLogs = iterationFiles(slotPath);
  if (STAGE_8_DONE_MARKER.test(stateText)) return false;
  if (stageLogs.some((stageLog) => STAGE_8_DONE_MARKER.test(readSlotText(stageLog)))) return false;
  return nowMs - lastTouchedMs([join(slotPath, SLOT_STATE_FILE_NAME), ...stageLogs]) <= FORWARD_CYCLE_ACTIVE_WINDOW_MS;
}
var defaultSessionsDir = () => join(homedir(), ...MUGGLE_DO_SESSIONS_PATH_SEGMENTS);
var readStateText = (slotPath) => readSlotText(join(slotPath, SLOT_STATE_FILE_NAME));
function isSlotInFlight(slotPath, stateText, nowMs) {
  return hasOpenPr(slotPath) || isForwardCycleInFlight(slotPath, stateText, nowMs);
}
function listLiveSlotPaths(sessionsDir) {
  let slugs;
  try {
    slugs = readdirSync(sessionsDir);
  } catch {
    return [];
  }
  return slugs.filter((slug) => !slug.endsWith(STOPPED_SLOT_SUFFIX)).map((slug) => join(sessionsDir, slug)).filter((slotPath) => !isSlotFinalized(slotPath));
}
function listOwnedSlotPaths(sessionId2, cwd, sessionsDir = defaultSessionsDir()) {
  return listLiveSlotPaths(sessionsDir).filter((slotPath) => {
    const isOwnedBySession = sessionId2 !== "" && readJsonRecord(join(slotPath, OWNER_FILE_NAME)).session_id === sessionId2;
    return isOwnedBySession || cwd !== void 0 && cwd !== "" && isInsideWorkingTree(cwd, slotWorkingTrees(readStateText(slotPath)));
  });
}
function findActiveMuggleSlots(sessionId2, cwd, nowMs = Date.now(), sessionsDirOverride) {
  return listOwnedSlotPaths(sessionId2, cwd, sessionsDirOverride).filter((slotPath) => isSlotInFlight(slotPath, readStateText(slotPath), nowMs));
}

// src/pr-decision/types.ts
var DecisionState = /* @__PURE__ */ ((DecisionState2) => {
  DecisionState2["Open"] = "open";
  DecisionState2["Answered"] = "answered";
  DecisionState2["Defaulted"] = "defaulted";
  return DecisionState2;
})(DecisionState || {});
var DecisionChannel = /* @__PURE__ */ ((DecisionChannel2) => {
  DecisionChannel2["Chat"] = "chat";
  DecisionChannel2["PullRequest"] = "pr";
  DecisionChannel2["SpecDocument"] = "spec";
  DecisionChannel2["Ticket"] = "ticket";
  return DecisionChannel2;
})(DecisionChannel || {});

// src/pr-decision/decisionStore.ts
function nullableNumber(candidate) {
  return typeof candidate === "number" && Number.isFinite(candidate) ? candidate : null;
}
function nullableString(candidate) {
  return typeof candidate === "string" ? candidate : null;
}
function nullableChannel(candidate) {
  return Object.values(DecisionChannel).find((channel) => channel === candidate) ?? null;
}
function toDecisionRecord(candidate) {
  const fields = asRecord(candidate);
  const state = Object.values(DecisionState).find((decisionState) => decisionState === fields.state);
  const commentId = nullableNumber(fields.commentId);
  if (!state || commentId === null) return null;
  return {
    state,
    question: nullableString(fields.question) ?? "",
    options: Array.isArray(fields.options) ? fields.options.filter((option) => typeof option === "string") : [],
    defaultOption: nullableNumber(fields.defaultOption),
    defaultAfterEpochSeconds: nullableNumber(fields.defaultAfterEpochSeconds),
    commentId,
    choice: nullableNumber(fields.choice),
    choiceText: nullableString(fields.choiceText),
    answeredBy: nullableString(fields.answeredBy),
    answeredAtEpochSeconds: nullableNumber(fields.answeredAtEpochSeconds),
    blocks: nullableString(fields.blocks) ?? "",
    channel: nullableChannel(fields.channel) ?? "pr" /* PullRequest */,
    documentPath: nullableString(fields.documentPath),
    fallbackFrom: nullableChannel(fields.fallbackFrom),
    fallbackReason: nullableString(fields.fallbackReason),
    ticketIssueId: nullableString(fields.ticketIssueId),
    ticketIdentifier: nullableString(fields.ticketIdentifier),
    ticketCommentId: nullableString(fields.ticketCommentId),
    ticketUrl: nullableString(fields.ticketUrl)
  };
}
function decisionRecordsIn(prEntry) {
  const records = {};
  for (const [decisionId, candidate] of Object.entries(asRecord(asRecord(prEntry).decisions))) {
    const record = toDecisionRecord(candidate);
    if (record) records[decisionId] = record;
  }
  return records;
}
function readAllDecisionRecords(slotPath) {
  const lastSeen = readJsonRecord(join(slotPath, LAST_SEEN_FILE_NAME));
  return Object.values(lastSeen).flatMap((prEntry) => Object.values(decisionRecordsIn(prEntry)));
}
function readAllDecisionReadouts(slotPath) {
  const lastSeen = readJsonRecord(join(slotPath, LAST_SEEN_FILE_NAME));
  return Object.values(lastSeen).flatMap(
    (prEntry) => Object.entries(decisionRecordsIn(prEntry)).map(([decisionId, record]) => ({ decisionId, record }))
  );
}

// src/guardrails/questionGate.ts
function closingMessageEndsOnQuestion(closingMessage) {
  const lastLine = closingMessage.split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== "").pop();
  if (lastLine === void 0) return false;
  return lastLine.replace(TRAILING_MARKDOWN, "").endsWith("?") || NEEDS_INPUT_LINE.test(lastLine);
}
function isTurnOpening(entry) {
  if (entry.type !== USER_ENTRY_TYPE || entry.toolUseResult !== void 0) return false;
  const content = entry.message?.content;
  if (!Array.isArray(content)) return true;
  return !content.some((part) => part?.type === TOOL_RESULT_CONTENT_PART_TYPE);
}
function currentTurnLines(transcriptTail) {
  const lines = transcriptTail.split("\n");
  let turnStartIndex = 0;
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index]?.trim();
    if (!line) continue;
    try {
      if (isTurnOpening(JSON.parse(line))) {
        turnStartIndex = index;
        break;
      }
    } catch {
      continue;
    }
  }
  return lines.slice(turnStartIndex + 1);
}
function currentTurnText(transcriptTail) {
  return currentTurnLines(transcriptTail).join("\n");
}
function toolResultText(part) {
  if (typeof part.content === "string") return part.content;
  if (!Array.isArray(part.content)) return "";
  return part.content.map((textPart) => typeof textPart?.text === "string" ? textPart.text : "").join("\n");
}
function toolResultLinesThisTurn(transcriptTail) {
  return currentTurnLines(transcriptTail).flatMap((line) => {
    try {
      const entry = JSON.parse(line);
      const content = entry.message?.content;
      if (entry.type !== USER_ENTRY_TYPE || !Array.isArray(content)) return [];
      return content.filter((part) => part?.type === TOOL_RESULT_CONTENT_PART_TYPE).flatMap((part) => toolResultText(part).split(/\r?\n/)).map((resultLine) => resultLine.trim());
    } catch {
      return [];
    }
  });
}
function decisionCommentIdsPostedThisTurn(transcriptTail) {
  return [...currentTurnText(transcriptTail).matchAll(DECISION_POSTED_LINE)].map((postedMatch) => Number(postedMatch[2]));
}
function specDecisionsPostedThisTurn(transcriptTail) {
  return toolResultLinesThisTurn(transcriptTail).flatMap((resultLine) => {
    const postedMatch = DECISION_SPEC_POSTED_LINE.exec(resultLine);
    return postedMatch ? [{ decisionId: postedMatch[1], documentPath: postedMatch[2] }] : [];
  });
}
function ticketDecisionsPostedThisTurn(transcriptTail) {
  return toolResultLinesThisTurn(transcriptTail).flatMap((resultLine) => {
    const postedMatch = DECISION_TICKET_POSTED_LINE.exec(resultLine);
    return postedMatch ? [{ decisionId: postedMatch[1], issueIdentifier: postedMatch[2] }] : [];
  });
}
function isChatDecisionThisTurn(transcriptTail) {
  return toolResultLinesThisTurn(transcriptTail).some((resultLine) => DECISION_CHAT_LINE.test(resultLine));
}
function hasOpenDecisionAmong(slotPaths, commentIds) {
  if (commentIds.length === 0) return false;
  return slotPaths.some(
    (slotPath) => readAllDecisionRecords(slotPath).some(
      (record) => record.state === "open" /* Open */ && commentIds.includes(record.commentId)
    )
  );
}
function hasOpenSpecDecisionAmong(slotPaths, posts) {
  if (posts.length === 0) return false;
  return slotPaths.some(
    (slotPath) => readAllDecisionReadouts(slotPath).some(
      ({ decisionId, record }) => record.state === "open" /* Open */ && record.channel === "spec" /* SpecDocument */ && posts.some((post) => post.decisionId === decisionId && post.documentPath === record.documentPath)
    )
  );
}
function hasOpenTicketDecisionAmong(slotPaths, posts) {
  if (posts.length === 0) return false;
  return slotPaths.some(
    (slotPath) => readAllDecisionReadouts(slotPath).some(
      ({ decisionId, record }) => record.state === "open" /* Open */ && record.channel === "ticket" /* Ticket */ && posts.some((post) => post.decisionId === decisionId && post.issueIdentifier === record.ticketIdentifier)
    )
  );
}
function isDecisionCarriedThisTurn(slotPaths, transcriptTail, isChatChannelOpen2) {
  return isChatChannelOpen2 && isChatDecisionThisTurn(transcriptTail) || hasOpenDecisionAmong(slotPaths, decisionCommentIdsPostedThisTurn(transcriptTail)) || hasOpenSpecDecisionAmong(slotPaths, specDecisionsPostedThisTurn(transcriptTail)) || hasOpenTicketDecisionAmong(slotPaths, ticketDecisionsPostedThisTurn(transcriptTail));
}
function questionGateDecision(state, evidence, maxBlocks = MAX_QUESTION_GATE_BLOCKS) {
  const blockCount = state.questionGateBlockCount ?? 0;
  const isQuestionBarred = evidence.isSlotActive || evidence.isChatQuestionBarred;
  if (!isQuestionBarred || !evidence.isQuestionEnding || evidence.isDecisionPostedThisTurn) {
    return { action: "none" /* None */, blockCount: 0 };
  }
  if (blockCount >= maxBlocks) return { action: "release" /* Release */, blockCount };
  return { action: "block" /* Block */, blockCount: blockCount + 1 };
}

// src/guardrails/capabilityClaim.ts
var SENTENCE = /[^.!?\n]+/g;
var IMPOSSIBILITY = /\b(?:can(?:'|’)?t|cannot|can not|could ?n(?:'|’)?t|unable to|no way to|not able to|impossible|infeasible|untestable|unverifiable|not testable|blocked from|no (?:local )?(?:mail|email|smtp) path)\b/i;
var MUGGLE_CLEARS = /\b(?:magic[- ]?link|sign[- ]?in link|login link|email link|one[- ]time (?:code|password)|otp|verification (?:code|link|email|mail)|email verification|confirmation (?:code|link|email|mail)|2fa|two[- ]factor|password reset|reset link|inbox|mailbox|mailhog|mailpit|mailtrap|mailcatcher|smtp|transactional email|captcha|recaptcha|hcaptcha|log ?in|logged[- ]?in|sign ?in|signed[- ]in|authenticate|credential|sms|text message|texted code|authenticator app|google authenticator|authy|totp)/i;
var TESTING_CONTEXT = /\b(?:e2e|end[- ]to[- ]end|test(?:s|ed|ing|able)?|verif(?:y|ied|ication)|validat(?:e|ed|ion)|automat(?:e|ed|ion)|coverage|covered|exercis(?:e|ed)|reproduc(?:e|ed)|replay|scripts?|scripted|muggle|playwright|cypress|selenium)\b/i;
var GENUINELY_UNSUPPORTED = /\b(?:phone call|voice call|oauth|social (?:login|sign[- ]?in)|sign in with (?:google|github|apple|facebook)|no (?:phone )?number (?:is )?provisioned|no provisioned (?:phone )?number)\b/i;
function detectFalseCapabilityClaim(text) {
  const sentences = (text ?? "").match(SENTENCE) ?? [];
  return sentences.some(
    (sentence) => IMPOSSIBILITY.test(sentence) && MUGGLE_CLEARS.test(sentence) && TESTING_CONTEXT.test(sentence) && !GENUINELY_UNSUPPORTED.test(sentence)
  );
}
function lastAssistantText(transcriptJsonl) {
  const lines = (transcriptJsonl ?? "").split("\n");
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index]?.trim();
    if (!line) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (entry.type !== "assistant") continue;
    const content = entry.message?.content;
    if (typeof content === "string") return content;
    if (!Array.isArray(content)) continue;
    const prose = content.filter((part) => part.type === "text" && typeof part.text === "string").map((part) => part.text).join("\n");
    if (prose) return prose;
  }
  return "";
}
function parseMaxCatchUpRebases(configuredValue) {
  if (configuredValue === UNBOUNDED_PREFERENCE_VALUE) return null;
  const spelled = typeof configuredValue === "number" ? String(configuredValue) : configuredValue;
  return typeof spelled === "string" && POSITIVE_INTEGER.test(spelled) ? Number(spelled) : void 0;
}
var readUserPreferences = (homeDir) => asRecord(readJsonRecord(join(homeDir, ...USER_PREFERENCES_PATH_SEGMENTS)).preferences);
function readPreferenceLayers(homeDir, pluginRoot) {
  return [readUserPreferences(homeDir), readJsonRecord(join(pluginRoot, ...PREFERENCE_DEFAULTS_PATH_SEGMENTS))];
}
function pickPreferenceValue(preferenceLayers, preferenceKey) {
  const configuredValue = preferenceLayers.map((layer) => layer[preferenceKey]).find((layerValue) => layerValue != null);
  return typeof configuredValue === "string" ? configuredValue : void 0;
}
function resolvePreferenceValue(preferenceKey, homeDir = homedir(), pluginRoot = resolvePluginRoot()) {
  return pickPreferenceValue(readPreferenceLayers(homeDir, pluginRoot), preferenceKey);
}
function resolveUserPreferenceValue(preferenceKey, homeDir = homedir()) {
  return pickPreferenceValue([readUserPreferences(homeDir)], preferenceKey);
}
function resolveWatchPreferences(homeDir = homedir(), pluginRoot = resolvePluginRoot()) {
  const preferenceLayers = readPreferenceLayers(homeDir, pluginRoot);
  const [userPreferences, shippedDefaults] = preferenceLayers;
  const autoRebase = pickPreferenceValue(preferenceLayers, AUTO_REBASE_PREFERENCE_KEY);
  const userCap = parseMaxCatchUpRebases(userPreferences[MAX_CATCH_UP_REBASES_PREFERENCE_KEY]);
  const shippedCap = parseMaxCatchUpRebases(shippedDefaults[MAX_CATCH_UP_REBASES_PREFERENCE_KEY]);
  const lifetimeSecondsOf = (configuredValue) => typeof configuredValue === "string" ? WATCHER_LIFETIME_SECONDS[configuredValue] : void 0;
  return {
    autoRebase,
    maxCatchUpRebases: userCap !== void 0 ? userCap : shippedCap ?? null,
    watcherLifetimeSeconds: lifetimeSecondsOf(userPreferences[WATCHER_LIFETIME_PREFERENCE_KEY]) ?? lifetimeSecondsOf(shippedDefaults[WATCHER_LIFETIME_PREFERENCE_KEY])
  };
}

// src/guardrails/upgradeReminder.ts
function readAvailableUpgrade(homeDir = homedir()) {
  let recordedVersions;
  try {
    recordedVersions = readFileSync(join(homeDir, ...UPGRADE_AVAILABLE_PATH_SEGMENTS), "utf-8").trim();
  } catch {
    return void 0;
  }
  const [installedVersion, latestVersion, ...extraFields] = recordedVersions.split("|");
  if (!installedVersion || !latestVersion || extraFields.length > 0) return void 0;
  return { installedVersion, latestVersion };
}
function isUpgradeReminderDue(announcement) {
  if (UPGRADE_SKILL_NAMES.includes(announcement.skillName)) return false;
  const isTelemetryEmit = MUGGLE_SKILL_EMIT_TOOL.test(announcement.toolName ?? "");
  return !isTelemetryEmit || announcement.previousSkillName !== announcement.skillName;
}
function resolveUpgradeReminder(announcement, homeDir = homedir()) {
  if (!isUpgradeReminderDue(announcement)) return void 0;
  const availableUpgrade = readAvailableUpgrade(homeDir);
  if (!availableUpgrade) return void 0;
  if (resolvePreferenceValue(CHECK_FOR_UPDATES_PREFERENCE_KEY, homeDir) === UNBOUNDED_PREFERENCE_VALUE) return void 0;
  return `A newer @muggleai/works is available (${availableUpgrade.installedVersion} \u2192 ${availableUpgrade.latestVersion}). Tell the user to run \`muggle upgrade\` to update, or \`/muggle:muggle-upgrade\` for the guided upgrade.`;
}

// src/guardrails/testsGreen.ts
var FAIL = /\b\d+\s+failed\b|\bFAIL\b|✗/;
var TEST_SCRIPT = /^test(:|$)/;
var GROUPING_BRACKETS = /^[({]+|[)}]+$/g;
function isTestCommand(cmd) {
  return splitShellCommands(cmd).some(runsTestSuite);
}
function runsTestSuite(commandWords) {
  const words = commandWords.map((word) => word.replace(GROUPING_BRACKETS, "")).filter((word) => word.length > 0);
  const programIndex = words.findIndex((word) => !SHELL_ASSIGNMENT.test(word));
  if (programIndex < 0) return false;
  const program = normalizeProgramName(words[programIndex]);
  const argumentWords = words.slice(programIndex + 1);
  const operandIndex = argumentWords.findIndex((word) => !word.startsWith("-"));
  const operand = operandIndex < 0 ? void 0 : argumentWords[operandIndex];
  const afterOperand = operandIndex < 0 ? [] : argumentWords.slice(operandIndex + 1);
  if (TEST_RUNNER_PROGRAMS.includes(program)) return true;
  if (TEST_SUBCOMMAND_PROGRAMS.includes(program)) return operand === "test";
  if (PACKAGE_MANAGER_PROGRAMS.includes(program)) return runsPackageTestScript(operand, afterOperand);
  if (PACKAGE_RUNNER_PROGRAMS.includes(program)) return operand !== void 0 && runsTestSuite([operand, ...afterOperand]);
  if (program === "env") return runsTestSuite(argumentWords);
  if (program === "timeout") return runsTestSuite(afterOperand);
  if (program === "node") {
    const separatorIndex = argumentWords.indexOf("--");
    return separatorIndex >= 0 && runsTestSuite(argumentWords.slice(separatorIndex + 1));
  }
  if (PYTHON_PROGRAMS.includes(program)) {
    return argumentWords[0] === "-m" && TEST_RUNNER_PROGRAMS.includes(argumentWords[1] ?? "");
  }
  if (SCRIPT_SHELL_PROGRAMS.includes(program)) {
    const script = inlineShellScript(words.slice(programIndex));
    return script !== void 0 && isTestCommand(script);
  }
  return false;
}
function runsPackageTestScript(subcommand, rest) {
  if (subcommand === void 0) return false;
  if (subcommand === "run") return TEST_SCRIPT.test(rest[0] ?? "");
  if (PACKAGE_EXEC_SUBCOMMANDS.includes(subcommand)) return runsTestSuite(rest.filter((word) => !word.startsWith("-")));
  return TEST_SCRIPT.test(subcommand) || TEST_RUNNER_PROGRAMS.includes(subcommand);
}
function testsPassed(input2) {
  const response = input2.tool_response;
  const out = `${response?.stdout ?? ""}
${response?.stderr ?? ""}
${response?.output ?? ""}`;
  if (!out.trim()) return false;
  return !FAIL.test(out);
}
function isE2ERun(input2) {
  if (MUGGLE_E2E_RUN_TOOL.test(input2.tool_name ?? "")) return true;
  return MUGGLE_SKILL_EMIT_TOOL.test(input2.tool_name ?? "") && input2.tool_input?.skillName === MUGGLE_TEST_SKILL_NAME;
}

// src/guardrails/e2eOwedReason.ts
var describePreference = (preferenceKey, configuredValue) => `${preferenceKey}=${configuredValue ?? "unset"}`;
function buildE2eOwedReason(input2) {
  const isE2eMandated = input2.isE2eMandatedByUser;
  const isWalkthroughMandated = input2.postPRVisualWalkthrough === ALWAYS_PREFERENCE_VALUE;
  const preferenceSummary = `${describePreference(AUTO_E2E_TEST_PREFERENCE_KEY, input2.autoE2ETest)}, ${describePreference(POST_PR_VISUAL_WALKTHROUGH_PREFERENCE_KEY, input2.postPRVisualWalkthrough)} (~/.muggle-ai/preferences.json)`;
  const walkthroughStep = isWalkthroughMandated ? `, then post the run's walkthrough to the PR via ${input2.walkthroughSkill}` : "";
  const offeredSkipCodes = isE2eMandated ? E2E_SKIP_CODES.filter((skipCode) => skipCode !== "NOT_APPLICABLE" /* NotApplicable */) : E2E_SKIP_CODES;
  const skipClause = `To skip, run \`echo "MUGGLE_E2E_SKIP: <CODE>: <detail>"\` citing one of ${offeredSkipCodes.join(", ")}. For a PR in another checkout, move there first in the same call: \`cd "<full path>" && echo \u2026\`. Muggle verifies each code itself, so one that does not hold leaves this gate blocked.`;
  if (input2.blockCount > 1) {
    return `E2E acceptance run still owed (reminder ${input2.blockCount}/${input2.maxBlocks}; ${preferenceSummary}): run ${input2.muggleTestSkill}${walkthroughStep}, or cite a verifiable code via \`echo "MUGGLE_E2E_SKIP: <CODE>: <detail>"\`.`;
  }
  const owedSentence = `Do not end the turn yet. This session went unit-green or opened a PR, but no E2E acceptance run has happened. Preferences: ${preferenceSummary}. `;
  if (isE2eMandated) {
    return owedSentence + `That is the user's standing answer: do not ask them whether to test, and do not end the turn handing the decision back. Run change-driven E2E now via ${input2.muggleTestSkill}${walkthroughStep}, then finish. ${skipClause} A judgment that the change is not worth a run is not a skip.`;
  }
  return owedSentence + `Run change-driven E2E now via ${input2.muggleTestSkill}${walkthroughStep}, then finish. ${skipClause} Only when no verifiable code fits and a browser run genuinely cannot exercise the change, cite ${"NOT_APPLICABLE" /* NotApplicable */} with the reason \u2014 the PR shows it as your unverified judgment.`;
}

// src/watch-qos/types.ts
var WatchQosSignal = /* @__PURE__ */ ((WatchQosSignal2) => {
  WatchQosSignal2["PrOpened"] = "pr-opened";
  WatchQosSignal2["WatchArmed"] = "watch-armed";
  WatchQosSignal2["WatchMissed"] = "watch-missed";
  WatchQosSignal2["WatchSkipped"] = "watch-skipped";
  WatchQosSignal2["WatcherDown"] = "watcher-down";
  WatchQosSignal2["WatcherRecovered"] = "watcher-recovered";
  WatchQosSignal2["CiRedObserved"] = "ci-red-observed";
  WatchQosSignal2["CiRedHandled"] = "ci-red-handled";
  WatchQosSignal2["CiRedLate"] = "ci-red-late";
  WatchQosSignal2["CiRedCaughtAtTurnEnd"] = "ci-red-caught-at-turn-end";
  WatchQosSignal2["MergedRed"] = "merged-red";
  WatchQosSignal2["ClosedRed"] = "closed-red";
  return WatchQosSignal2;
})(WatchQosSignal || {});
var WatchQosDetector = /* @__PURE__ */ ((WatchQosDetector2) => {
  WatchQosDetector2["TurnEndGate"] = "turn-end-gate";
  WatchQosDetector2["FollowThroughGate"] = "follow-through-gate";
  WatchQosDetector2["WatchService"] = "watch-service";
  WatchQosDetector2["WatchLoop"] = "watch-loop";
  WatchQosDetector2["Cleanup"] = "cleanup";
  return WatchQosDetector2;
})(WatchQosDetector || {});
var WatchQosHost = /* @__PURE__ */ ((WatchQosHost2) => {
  WatchQosHost2["ClaudeCode"] = "claude-code";
  WatchQosHost2["Codex"] = "codex";
  return WatchQosHost2;
})(WatchQosHost || {});

// src/watch-qos/host.ts
function watchQosHostOfHookHost(host2) {
  return host2 === "codex" /* Codex */ ? "codex" /* Codex */ : "claude-code" /* ClaudeCode */;
}
var DATA_DIR_NAME = ".muggle-ai";
function getDataDir() {
  return path2.join(os.homedir(), DATA_DIR_NAME);
}

// packages/mcps/src/shared/install_id.ts
var INSTALL_ID_FILENAME = "install-id.json";
var cachedInstallId;
function installIdFilePath() {
  return join(getDataDir(), INSTALL_ID_FILENAME);
}
function generateAndPersist(filePath) {
  const installId = randomUUID();
  const contents = { installId };
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, JSON.stringify(contents, null, 2) + "\n", "utf8");
  return installId;
}
function isValid(value) {
  return typeof value === "object" && value !== null && typeof value.installId === "string" && value.installId.length > 0;
}
function getInstallId() {
  if (cachedInstallId !== void 0) return cachedInstallId;
  const filePath = installIdFilePath();
  if (!existsSync(filePath)) {
    cachedInstallId = generateAndPersist(filePath);
    return cachedInstallId;
  }
  try {
    const raw = readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw);
    if (isValid(parsed)) {
      cachedInstallId = parsed.installId;
      return cachedInstallId;
    }
    cachedInstallId = generateAndPersist(filePath);
    return cachedInstallId;
  } catch {
    cachedInstallId = generateAndPersist(filePath);
    return cachedInstallId;
  }
}

// src/watch-qos/constants.ts
var WATCH_QOS_DIR_NAME = "telemetry";
var WATCH_QOS_LEDGER_FILE_NAME = "watch-qos.jsonl";
var WATCH_QOS_ROTATED_LEDGER_FILE_NAME = "watch-qos.1.jsonl";
var WATCH_QOS_CURSOR_FILE_NAME = "watch-qos.cursor.json";
var WATCH_QOS_IDENTITY_HEX_LENGTH = 32;
var WATCH_QOS_IDENTITY_SEPARATOR = "\n";
var WATCH_QOS_DEDUP_KEY_SEPARATOR = "|";
var WATCH_QOS_LEDGER_ENV_VAR = "MUGGLE_WATCH_QOS_LEDGER";
var WATCH_QOS_LEDGER_DISABLED_VALUE = "off";

// src/watch-qos/identity.ts
function prReferenceOf(repo, prNumber) {
  return `${repo}#${prNumber}`;
}
function prReferenceOfUrl(prUrl) {
  const coordinates = parsePrUrl(prUrl);
  return coordinates ? prReferenceOf(coordinates.repo, coordinates.prNumber) : prUrl;
}
function hashWatchQosIdentity(identity, salt) {
  return createHash("sha256").update(`${salt}${WATCH_QOS_IDENTITY_SEPARATOR}${identity}`).digest("hex").slice(0, WATCH_QOS_IDENTITY_HEX_LENGTH);
}
function resolveWatchQosSalt() {
  return getInstallId();
}

// src/service-isolation/guarded-fs.ts
function pathOf(target) {
  if (typeof target === "string") return target;
  if (target instanceof URL) return fileURLToPath(target);
  if (Buffer.isBuffer(target)) return target.toString("utf-8");
  return void 0;
}
function assertTargetAllowed(target, access) {
  pathOf(target);
}
function guarded(original, access) {
  const call = original;
  return ((...args) => {
    assertTargetAllowed(args[0]);
    return call(...args);
  });
}
var readFileSync10 = guarded(fs.readFileSync);
var appendFileSync2 = guarded(fs.appendFileSync);
var mkdirSync4 = guarded(fs.mkdirSync);
function resolveWatchQosPaths(watchQosDir = join(getDataDir(), WATCH_QOS_DIR_NAME)) {
  return {
    ledgerFile: join(watchQosDir, WATCH_QOS_LEDGER_FILE_NAME),
    rotatedLedgerFile: join(watchQosDir, WATCH_QOS_ROTATED_LEDGER_FILE_NAME),
    cursorFile: join(watchQosDir, WATCH_QOS_CURSOR_FILE_NAME)
  };
}
function watchQosDedupKey(record) {
  return [record.signal, record.subjectId, record.headId ?? "", record.occurrenceKey ?? ""].join(WATCH_QOS_DEDUP_KEY_SEPARATOR);
}
function isEnumValue(enumObject, candidate) {
  return typeof candidate === "string" && Object.values(enumObject).includes(candidate);
}
function optionalStringField(candidate) {
  return typeof candidate === "string" && candidate !== "" ? candidate : void 0;
}
function parseWatchQosLedgerLine(line) {
  let parsed;
  try {
    parsed = JSON.parse(line);
  } catch {
    return void 0;
  }
  if (typeof parsed !== "object" || parsed === null) return void 0;
  const { at, signal, detector, subjectId, host: host2 } = parsed;
  if (typeof at !== "string" || typeof subjectId !== "string" || subjectId === "") return void 0;
  if (!isEnumValue(WatchQosSignal, signal) || !isEnumValue(WatchQosDetector, detector) || !isEnumValue(WatchQosHost, host2)) {
    return void 0;
  }
  const delaySeconds = parsed.delaySeconds;
  return {
    at,
    signal,
    detector,
    subjectId,
    headId: optionalStringField(parsed.headId),
    delaySeconds: typeof delaySeconds === "number" && Number.isFinite(delaySeconds) ? delaySeconds : void 0,
    host: host2,
    occurrenceKey: optionalStringField(parsed.occurrenceKey)
  };
}
function readLedgerLines(filePath) {
  try {
    return readFileSync10(filePath, "utf-8").split("\n");
  } catch {
    return [];
  }
}
function readWatchQosRecords(paths) {
  return [...readLedgerLines(paths.rotatedLedgerFile), ...readLedgerLines(paths.ledgerFile)].flatMap((line) => {
    const record = line.trim() === "" ? void 0 : parseWatchQosLedgerLine(line);
    return record ? [record] : [];
  });
}
function findWatchQosRecord(paths, signal, subjectId, headId) {
  return readWatchQosRecords(paths).find(
    (record) => record.signal === signal && record.subjectId === subjectId && record.headId === headId
  );
}
function appendWatchQosRecord(paths, record) {
  const dedupKey = watchQosDedupKey(record);
  if (readWatchQosRecords(paths).some((existing) => watchQosDedupKey(existing) === dedupKey)) return false;
  mkdirSync4(dirname(paths.ledgerFile), { recursive: true });
  appendFileSync2(paths.ledgerFile, `${JSON.stringify(record)}
`);
  return true;
}

// src/watch-qos/recorder.ts
function isLedgerDisabled() {
  return process.env[WATCH_QOS_LEDGER_ENV_VAR] === WATCH_QOS_LEDGER_DISABLED_VALUE;
}
function toWatchQosLedgerRecord(observation, salt, nowMs) {
  return {
    at: new Date(nowMs).toISOString(),
    signal: observation.signal,
    detector: observation.detector,
    subjectId: hashWatchQosIdentity(observation.prReference, salt),
    headId: observation.headSha ? hashWatchQosIdentity(observation.headSha, salt) : void 0,
    delaySeconds: observation.delaySeconds === void 0 ? void 0 : Math.max(0, Math.round(observation.delaySeconds)),
    host: observation.host,
    occurrenceKey: observation.occurrenceKey
  };
}
function recordWatchQosObservation(observation, nowMs = Date.now(), paths = resolveWatchQosPaths()) {
  if (isLedgerDisabled()) return false;
  try {
    return appendWatchQosRecord(paths, toWatchQosLedgerRecord(observation, resolveWatchQosSalt(), nowMs));
  } catch {
    return false;
  }
}
function ciRedObservedAtMs(prReference, headSha, paths = resolveWatchQosPaths()) {
  try {
    const salt = resolveWatchQosSalt();
    const observed = findWatchQosRecord(
      paths,
      "ci-red-observed" /* CiRedObserved */,
      hashWatchQosIdentity(prReference, salt),
      hashWatchQosIdentity(headSha, salt)
    );
    const observedAtMs = observed ? Date.parse(observed.at) : NaN;
    return Number.isFinite(observedAtMs) ? observedAtMs : void 0;
  } catch {
    return void 0;
  }
}

// src/guardrails/watchQos.ts
function recordTurnEndSignal(signal, prUrls, host2) {
  for (const prUrl of prUrls) {
    recordWatchQosObservation({
      signal,
      detector: "turn-end-gate" /* TurnEndGate */,
      prReference: prReferenceOfUrl(prUrl),
      host: watchQosHostOfHookHost(host2)
    });
  }
}
function recordPrOpenedWatchQos(prUrl, host2, isWatchSkipped) {
  recordTurnEndSignal("pr-opened" /* PrOpened */, [prUrl], host2);
  if (isWatchSkipped) recordTurnEndSignal("watch-skipped" /* WatchSkipped */, [prUrl], host2);
}
function recordWatchMissedWatchQos(unwatchedPrUrls, host2) {
  recordTurnEndSignal("watch-missed" /* WatchMissed */, unwatchedPrUrls, host2);
}
function recordWatchSkippedWatchQos(unwatchedPrUrls, host2) {
  recordTurnEndSignal("watch-skipped" /* WatchSkipped */, unwatchedPrUrls, host2);
}
function recordCiCaughtAtTurnEndWatchQos(owedWork, host2, nowMs = Date.now()) {
  for (const work of owedWork) {
    if (work.kind !== "fix-ci" /* FixCi */) continue;
    const prReference = prReferenceOfUrl(work.prUrl);
    const observedAtMs = ciRedObservedAtMs(prReference, work.dueOn);
    recordWatchQosObservation(
      {
        signal: "ci-red-caught-at-turn-end" /* CiRedCaughtAtTurnEnd */,
        detector: "follow-through-gate" /* FollowThroughGate */,
        prReference,
        headSha: work.dueOn,
        delaySeconds: observedAtMs === void 0 ? void 0 : (nowMs - observedAtMs) / 1e3,
        host: watchQosHostOfHookHost(host2)
      },
      nowMs
    );
  }
}
var UNATTENDED_ENVIRONMENT_VARIABLE = "MUGGLE_UNATTENDED";
var UNATTENDED_FLAG_VALUE = "1";
var CI_ENVIRONMENT_VARIABLE = "CI";
var CI_UNSET_VALUES = ["", "0", "false"];
var LINEAR_API_URL = "https://api.linear.app/graphql";
var LINEAR_API_KEY_ENV = "LINEAR_API_KEY";
var LINEAR_REQUEST_TIMEOUT_MS = 15e3;
`
const chunks = [];
process.stdin.on("data", (chunk) => chunks.push(chunk));
process.stdin.on("end", async () => {
  const print = (response) => process.stdout.write(JSON.stringify(response));
  try {
    const payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    const response = await fetch(${JSON.stringify(LINEAR_API_URL)}, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: process.env[${JSON.stringify(LINEAR_API_KEY_ENV)}] },
      body: JSON.stringify({ query: payload.query, variables: payload.variables }),
      signal: AbortSignal.timeout(${LINEAR_REQUEST_TIMEOUT_MS}),
    });
    if (!response.ok) return print({ data: null, errorMessage: "HTTP " + response.status });
    const body = await response.json();
    const firstError = Array.isArray(body.errors) && body.errors.length > 0 ? body.errors[0] : null;
    if (firstError) return print({ data: null, errorMessage: String(firstError.message || "GraphQL error") });
    return print({ data: body.data === undefined ? null : body.data, errorMessage: null });
  } catch (error) {
    return print({ data: null, errorMessage: String(error && error.message ? error.message : error) });
  }
});
`;

// src/pr-decision/chatReachability.ts
function isChatReachable(environment, chatQuestions) {
  if (environment[UNATTENDED_ENVIRONMENT_VARIABLE] === UNATTENDED_FLAG_VALUE) return false;
  const ciValue = environment[CI_ENVIRONMENT_VARIABLE];
  if (ciValue !== void 0 && !CI_UNSET_VALUES.includes(ciValue.trim().toLowerCase())) return false;
  return chatQuestions !== "never" /* Never */;
}

// packages/mcps/src/shared/preferences-constants.ts
var DEFAULT_PREFERENCES = {
  ["autoLogin" /* AutoLogin */]: "always" /* Always */,
  ["autoSelectProject" /* AutoSelectProject */]: "always" /* Always */,
  ["autoSelectLocalHost" /* AutoSelectLocalHost */]: "always" /* Always */,
  ["showElectronBrowser" /* ShowElectronBrowser */]: "always" /* Always */,
  ["openTestResultsAfterRun" /* OpenTestResultsAfterRun */]: "always" /* Always */,
  ["defaultExecutionMode" /* DefaultExecutionMode */]: "local" /* Local */,
  ["suggestRelatedUseCases" /* SuggestRelatedUseCases */]: "always" /* Always */,
  ["suggestRelatedTestCases" /* SuggestRelatedTestCases */]: "always" /* Always */,
  ["autoDetectChanges" /* AutoDetectChanges */]: "always" /* Always */,
  ["postPRVisualWalkthrough" /* PostPRVisualWalkthrough */]: "always" /* Always */,
  ["autoCreatePR" /* AutoCreatePR */]: "always" /* Always */,
  ["checkForUpdates" /* CheckForUpdates */]: "always" /* Always */,
  ["verboseOutput" /* VerboseOutput */]: "never" /* Never */,
  ["autoUseWorktree" /* AutoUseWorktree */]: "always" /* Always */,
  ["autoRebase" /* AutoRebase */]: "always" /* Always */,
  ["autoCleanup" /* AutoCleanup */]: "always" /* Always */,
  ["autoE2ETest" /* AutoE2ETest */]: "always" /* Always */,
  ["autoResolveConflicts" /* AutoResolveConflicts */]: "always" /* Always */,
  ["autoReuseValidationContext" /* AutoReuseValidationContext */]: "always" /* Always */,
  ["autoRouteBuildToMuggleDo" /* AutoRouteBuildToMuggleDo */]: "always" /* Always */,
  ["autoWatchPR" /* AutoWatchPR */]: "always" /* Always */,
  ["autoInstallCiWorkflow" /* AutoInstallCiWorkflow */]: "ask" /* Ask */,
  ["autoInstallWatchService" /* AutoInstallWatchService */]: "ask" /* Ask */,
  ["reusePreparePlan" /* ReusePreparePlan */]: "always" /* Always */,
  ["frontloadQuestions" /* FrontloadQuestions */]: "always" /* Always */,
  ["chatQuestions" /* ChatQuestions */]: "ask" /* Ask */,
  ["decisionChannel" /* DecisionChannel */]: "document" /* Document */,
  ["decisionDocument" /* DecisionDocument */]: "auto" /* Auto */,
  ["tasteProfileUpload" /* TasteProfileUpload */]: "ask" /* Ask */,
  ["tasteChatCapture" /* TasteChatCapture */]: "ask" /* Ask */,
  ["tasteChatUpload" /* TasteChatUpload */]: "ask" /* Ask */,
  ["tasteReviewCollection" /* TasteReviewCollection */]: "ask" /* Ask */,
  ["autoRunInBackground" /* AutoRunInBackground */]: "ask" /* Ask */,
  ["autoBuildAfterDesign" /* AutoBuildAfterDesign */]: "always" /* Always */,
  ["watchRestoreSessions" /* WatchRestoreSessions */]: "ask" /* Ask */,
  ["watchRelinkRemoteControl" /* WatchRelinkRemoteControl */]: "always" /* Always */,
  ["watchAlignTitles" /* WatchAlignTitles */]: "ask" /* Ask */,
  ["watchArmPullRequests" /* WatchArmPullRequests */]: "ask" /* Ask */,
  ["watchRestartReapedWork" /* WatchRestartReapedWork */]: "ask" /* Ask */,
  ["watchNudgeSessions" /* WatchNudgeSessions */]: "ask" /* Ask */,
  ["watchMonitorLocalE2e" /* WatchMonitorLocalE2e */]: "ask" /* Ask */,
  ["watcherLifetime" /* WatcherLifetime */]: "7d" /* SevenDays */,
  ["maxCatchUpRebases" /* MaxCatchUpRebases */]: "20" /* TwentyRebases */
};
var ALWAYS_ASK_NEVER = [
  "always" /* Always */,
  "ask" /* Ask */,
  "never" /* Never */
];
var ALWAYS_NEVER = [
  "always" /* Always */,
  "never" /* Never */
];
var ASK_NEVER = [
  "ask" /* Ask */,
  "never" /* Never */
];
var DECISION_CHANNELS = [
  "chat" /* Chat */,
  "document" /* Document */
];
var DECISION_DOCUMENTS = [
  "auto" /* Auto */,
  "spec" /* Spec */,
  "pr" /* Pr */,
  "ticket" /* Ticket */
];
var ALWAYS_ASK = [
  "always" /* Always */,
  "ask" /* Ask */
];
var LOCAL_REMOTE_ASK = [
  "local" /* Local */,
  "remote" /* Remote */,
  "ask" /* Ask */
];
var WATCHER_LIFETIMES = [
  "1d" /* OneDay */,
  "7d" /* SevenDays */,
  "never" /* Never */
];
var CATCH_UP_REBASE_BUDGETS = [
  "10" /* TenRebases */,
  "20" /* TwentyRebases */,
  "50" /* FiftyRebases */,
  "never" /* Never */
];
var PREFERENCE_ALLOWED_VALUES = {
  ["autoLogin" /* AutoLogin */]: ALWAYS_ASK_NEVER,
  ["autoSelectProject" /* AutoSelectProject */]: ALWAYS_ASK_NEVER,
  ["autoSelectLocalHost" /* AutoSelectLocalHost */]: ALWAYS_ASK_NEVER,
  ["showElectronBrowser" /* ShowElectronBrowser */]: ALWAYS_ASK_NEVER,
  ["openTestResultsAfterRun" /* OpenTestResultsAfterRun */]: ALWAYS_ASK_NEVER,
  ["defaultExecutionMode" /* DefaultExecutionMode */]: LOCAL_REMOTE_ASK,
  ["suggestRelatedUseCases" /* SuggestRelatedUseCases */]: ALWAYS_ASK_NEVER,
  ["suggestRelatedTestCases" /* SuggestRelatedTestCases */]: ALWAYS_ASK_NEVER,
  ["autoDetectChanges" /* AutoDetectChanges */]: ALWAYS_ASK_NEVER,
  ["postPRVisualWalkthrough" /* PostPRVisualWalkthrough */]: ALWAYS_ASK_NEVER,
  ["autoCreatePR" /* AutoCreatePR */]: ALWAYS_ASK_NEVER,
  ["checkForUpdates" /* CheckForUpdates */]: ALWAYS_ASK_NEVER,
  ["verboseOutput" /* VerboseOutput */]: ALWAYS_ASK_NEVER,
  ["autoUseWorktree" /* AutoUseWorktree */]: ALWAYS_ASK_NEVER,
  ["autoRebase" /* AutoRebase */]: ALWAYS_ASK_NEVER,
  ["autoCleanup" /* AutoCleanup */]: ALWAYS_ASK_NEVER,
  ["autoE2ETest" /* AutoE2ETest */]: ALWAYS_ASK,
  ["autoResolveConflicts" /* AutoResolveConflicts */]: ALWAYS_ASK_NEVER,
  ["autoReuseValidationContext" /* AutoReuseValidationContext */]: ALWAYS_ASK_NEVER,
  ["autoRouteBuildToMuggleDo" /* AutoRouteBuildToMuggleDo */]: ALWAYS_ASK_NEVER,
  ["autoWatchPR" /* AutoWatchPR */]: ALWAYS_ASK_NEVER,
  ["autoInstallCiWorkflow" /* AutoInstallCiWorkflow */]: ALWAYS_ASK_NEVER,
  ["autoInstallWatchService" /* AutoInstallWatchService */]: ALWAYS_ASK_NEVER,
  ["reusePreparePlan" /* ReusePreparePlan */]: ALWAYS_ASK_NEVER,
  ["frontloadQuestions" /* FrontloadQuestions */]: ALWAYS_NEVER,
  ["chatQuestions" /* ChatQuestions */]: ASK_NEVER,
  ["decisionChannel" /* DecisionChannel */]: DECISION_CHANNELS,
  ["decisionDocument" /* DecisionDocument */]: DECISION_DOCUMENTS,
  ["tasteProfileUpload" /* TasteProfileUpload */]: ALWAYS_ASK_NEVER,
  ["tasteChatCapture" /* TasteChatCapture */]: ALWAYS_ASK_NEVER,
  ["tasteChatUpload" /* TasteChatUpload */]: ALWAYS_ASK_NEVER,
  ["tasteReviewCollection" /* TasteReviewCollection */]: ALWAYS_ASK_NEVER,
  ["autoRunInBackground" /* AutoRunInBackground */]: ALWAYS_ASK_NEVER,
  ["autoBuildAfterDesign" /* AutoBuildAfterDesign */]: ALWAYS_ASK_NEVER,
  ["watchRestoreSessions" /* WatchRestoreSessions */]: ALWAYS_ASK_NEVER,
  ["watchRelinkRemoteControl" /* WatchRelinkRemoteControl */]: ALWAYS_ASK_NEVER,
  ["watchAlignTitles" /* WatchAlignTitles */]: ALWAYS_ASK_NEVER,
  ["watchArmPullRequests" /* WatchArmPullRequests */]: ALWAYS_ASK_NEVER,
  ["watchRestartReapedWork" /* WatchRestartReapedWork */]: ALWAYS_ASK_NEVER,
  ["watchNudgeSessions" /* WatchNudgeSessions */]: ALWAYS_ASK_NEVER,
  ["watchMonitorLocalE2e" /* WatchMonitorLocalE2e */]: ALWAYS_ASK_NEVER,
  ["watcherLifetime" /* WatcherLifetime */]: WATCHER_LIFETIMES,
  ["maxCatchUpRebases" /* MaxCatchUpRebases */]: CATCH_UP_REBASE_BUDGETS
};

// src/pr-decision/decisionPreferences.ts
function resolveChannelPreference(readPreference, preferenceKey) {
  const configuredValue = readPreference(preferenceKey);
  return PREFERENCE_ALLOWED_VALUES[preferenceKey].find((allowedValue) => allowedValue === configuredValue) ?? DEFAULT_PREFERENCES[preferenceKey];
}
function isRecord(candidate) {
  return typeof candidate === "object" && candidate !== null && !Array.isArray(candidate);
}
function readChatLedger(sessionId2, chatsDirOverride) {
  const chatsDir = join(homedir(), ...MUGGLE_DO_CHATS_PATH_SEGMENTS);
  try {
    const ledger = JSON.parse(readFileSync(join(chatsDir, `${sessionId2}.json`), "utf-8"));
    return Array.isArray(ledger) ? ledger.filter(isRecord) : [];
  } catch {
    return [];
  }
}
function prReferenceTexts(record) {
  const references = [record.prUrl, ...isRecord(record.pr) ? Object.values(record.pr) : [record.pr]];
  return references.filter((reference) => typeof reference === "string");
}
function prNumberIn(referenceTexts) {
  for (const pattern of LEDGER_PR_NUMBER_PATTERNS) {
    for (const referenceText of referenceTexts) {
      const numberMatch = referenceText.match(pattern);
      if (numberMatch) return Number(numberMatch[1]);
    }
  }
  return void 0;
}
function isMergedDesignRecord(record) {
  if (String(record.state ?? "").toLowerCase() !== MERGED_PR_STATE) return false;
  if (record.designSpec === true) return true;
  return typeof record.title === "string" && record.title.trimStart().startsWith(DESIGN_PR_TITLE_PREFIX);
}
function isBuildSettledNotStarted(build) {
  return Object.values(BuildNotStartedReason).some((reason) => reason === build.notStarted);
}
function isBuildSlotPastDesign(sessionsDir, buildSlug) {
  const iterationsDir = join(sessionsDir, buildSlug, SLOT_ITERATIONS_DIR_NAME);
  try {
    return readdirSync(iterationsDir).some(
      (iterationFile) => BUILD_STARTED_MARKER.test(readFileSync(join(iterationsDir, iterationFile), "utf-8"))
    );
  } catch {
    return false;
  }
}
function buildDispatchArguments(prUrl, build, sessionsDir) {
  const buildSlug = build.buildSlug ?? "<build-slug>";
  if (build.buildSlug && existsSync(join(sessionsDir, build.buildSlug, SLOT_STATE_FILE_NAME))) {
    return `resume slug=${build.buildSlug}`;
  }
  return `build design ${prUrl} spec=${build.spec ?? "<spec path>"} slug=${buildSlug}`;
}
function findOwedDesignBuilds(records, sessionsDirOverride) {
  const sessionsDir = join(homedir(), ...MUGGLE_DO_SESSIONS_PATH_SEGMENTS);
  return records.filter(isMergedDesignRecord).flatMap((record) => {
    const referenceTexts = prReferenceTexts(record);
    const prNumber = prNumberIn(referenceTexts);
    if (prNumber === void 0) return [];
    const prUrl = referenceTexts.map((referenceText) => referenceText.match(LEDGER_PR_URL_PATTERN)?.[0]).find(Boolean) ?? referenceTexts[0];
    const listedBuilds = Array.isArray(record.designBuilds) ? record.designBuilds.filter(isRecord) : [];
    const builds = listedBuilds.length > 0 ? listedBuilds : [{}];
    return builds.filter((build) => !(typeof build.startedAt === "string" && build.startedAt !== "")).filter((build) => !isBuildSettledNotStarted(build)).filter((build) => !(typeof build.buildSlug === "string" && isBuildSlotPastDesign(sessionsDir, build.buildSlug))).map((build) => ({
      prUrl,
      prNumber,
      spec: typeof build.spec === "string" ? build.spec : void 0,
      buildSlug: typeof build.buildSlug === "string" ? build.buildSlug : void 0,
      dispatchArguments: buildDispatchArguments(prUrl, build, sessionsDir)
    }));
  });
}
function heldBuildPrNumbersIn(transcriptJsonl) {
  const heldPrNumbers = /* @__PURE__ */ new Set();
  for (const userText of userAuthoredTextsContaining(transcriptJsonl, BUILD_HOLD_PHRASE_PREFIX)) {
    for (const hold of userText.matchAll(BUILD_HOLD_INSTRUCTION)) heldPrNumbers.add(Number(hold[1]));
  }
  return [...heldPrNumbers];
}
function applyBuildHolds(state, heldPrNumbers) {
  const recorded = state.buildHeldPrNumbers ?? [];
  const newlyHeld = heldPrNumbers.filter((prNumber) => !recorded.includes(prNumber));
  if (newlyHeld.length === 0) return state;
  return { ...state, buildHeldPrNumbers: [...recorded, ...newlyHeld] };
}
function buildAfterDesignDecision(state, owedBuilds, autoBuildAfterDesign) {
  const blockCount = state.buildAfterDesignBlockCount ?? 0;
  const isGateAlways = (autoBuildAfterDesign ?? "always" /* Always */) === "always" /* Always */;
  const heldPrNumbers = state.buildHeldPrNumbers ?? [];
  const owed = isGateAlways ? owedBuilds.filter((build) => !heldPrNumbers.includes(build.prNumber)) : [];
  if (owed.length === 0) return { action: "none" /* None */, blockCount, owed };
  return { action: "block" /* Block */, blockCount: blockCount + 1, owed };
}

// src/memory-wait/constants.ts
var DEFAULT_MIN_FREE_MEMORY_GB = 2;
var BYTES_PER_GB = 1024 ** 3;
var MIN_FREE_GB_FLAG = "--min-gb";
var WAIT_FOR_FREE_MEMORY_SCRIPT_NAME = "wait-for-free-memory.mjs";

// src/memory-wait/waitForFreeMemory.ts
function formatGb(byteCount) {
  return `${(byteCount / BYTES_PER_GB).toFixed(1)} GB`;
}

// src/guardrails/reapedWork.ts
function parseEntry(line) {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}
function contentParts(entry) {
  const content = entry.message?.content;
  return Array.isArray(content) ? content : [];
}
function harnessNotificationText(entry) {
  if (entry.type !== USER_ENTRY_TYPE || entry.isSidechain || entry.toolUseResult !== void 0) return null;
  if (entry.origin?.kind === HUMAN_ORIGIN_KIND) return null;
  const content = entry.message?.content;
  if (typeof content === "string") return content;
  const parts = contentParts(entry);
  if (parts.some((part) => part?.type === TOOL_RESULT_CONTENT_PART_TYPE)) return null;
  return parts.filter((part) => part?.type === TEXT_CONTENT_PART_TYPE && typeof part.text === "string").map((part) => part.text).join("\n");
}
function killedWorkLabelOf(summary) {
  const quotedName = REAPED_WORK_LABEL.exec(summary)?.[1] ?? summary;
  const oneLine = quotedName.replace(/\s+/g, " ").trim();
  return oneLine.length > REAPED_WORK_LABEL_MAX_CHARS ? `${oneLine.slice(0, REAPED_WORK_LABEL_MAX_CHARS)}\u2026` : oneLine;
}
function reapedTaskNoticesIn(notificationText) {
  const notices = [];
  for (const notificationBlock of notificationText.matchAll(TASK_NOTIFICATION_BLOCK)) {
    const blockBody = notificationBlock[1];
    if (!blockBody.includes(KILLED_TASK_STATUS)) continue;
    const summary = TASK_SUMMARY_TAG.exec(blockBody)?.[1] ?? "";
    if (!LOW_MEMORY_REAP_SUMMARY.test(summary)) continue;
    notices.push({
      taskId: (TASK_ID_TAG.exec(blockBody)?.[1] ?? "").trim(),
      killedWorkLabel: killedWorkLabelOf(summary)
    });
  }
  return notices;
}
function isBackgroundLaunch(part) {
  if (part?.type !== TOOL_USE_CONTENT_PART_TYPE) return false;
  if (part.name === MONITOR_TOOL_NAME) return true;
  const toolInput = part.input;
  return SHELL_TOOL_NAMES.includes(part.name) && toolInput?.run_in_background === true;
}
function isBackgroundLaunchEntry(entry) {
  if (entry.type !== ASSISTANT_ENTRY_TYPE || entry.isSidechain) return false;
  return contentParts(entry).some(isBackgroundLaunch);
}
function isTypedHold(entry) {
  const typedText = userAuthoredText(entry);
  return typedText !== null && typedText.includes(REAPED_WORK_HOLD_PHRASE) && !typedText.includes(TASK_NOTIFICATION_OPEN_TAG);
}
function findReapedWorkEpisode(transcriptJsonl) {
  let unrestartedNotices = [];
  let isHeldByUser = false;
  for (const line of transcriptJsonl.split("\n")) {
    const mayCarryNotice = line.includes(KILLED_TASK_STATUS);
    const mayLaunch = line.includes(TOOL_USE_CONTENT_PART_TYPE);
    const mayHold = line.includes(REAPED_WORK_HOLD_PHRASE);
    if (!mayCarryNotice && !mayLaunch && !mayHold) continue;
    const entry = parseEntry(line);
    if (!entry) continue;
    const notificationText = mayCarryNotice ? harnessNotificationText(entry) : null;
    const notices = notificationText ? reapedTaskNoticesIn(notificationText) : [];
    if (notices.length > 0) {
      unrestartedNotices = [...unrestartedNotices, ...notices];
      isHeldByUser = false;
      continue;
    }
    if (mayLaunch && isBackgroundLaunchEntry(entry)) {
      unrestartedNotices = [];
      isHeldByUser = false;
      continue;
    }
    if (mayHold && unrestartedNotices.length > 0 && isTypedHold(entry)) isHeldByUser = true;
  }
  return { unrestartedNotices, isHeldByUser };
}
function reapedWorkDecision(episode, previousBlockCount) {
  if (episode.unrestartedNotices.length === 0 || episode.isHeldByUser) {
    return { action: "none" /* None */, blockCount: 0, unrestartedNotices: [] };
  }
  return {
    action: "block" /* Block */,
    blockCount: previousBlockCount + 1,
    unrestartedNotices: episode.unrestartedNotices
  };
}
function waitForFreeMemoryCommand(scriptsDir) {
  const scriptPath = `${scriptsDir.replace(/\\/g, "/")}/${WAIT_FOR_FREE_MEMORY_SCRIPT_NAME}`;
  return `node "${scriptPath}" ${MIN_FREE_GB_FLAG} ${DEFAULT_MIN_FREE_MEMORY_GB}`;
}
function reapedWorkBlockReason(decision, freeMemoryBytes, waitCommand) {
  const stoppedList = decision.unrestartedNotices.map((notice) => `- \`${notice.killedWorkLabel}\`${notice.taskId ? ` (task ${notice.taskId})` : ""}`).join("\n");
  const isMemoryBack = freeMemoryBytes >= DEFAULT_MIN_FREE_MEMORY_GB * BYTES_PER_GB;
  const nextStep = isMemoryBack ? `Free memory is ${formatGb(freeMemoryBytes)}, at least ${DEFAULT_MIN_FREE_MEMORY_GB} GB: restart each one now, as the background command it was.` : `Free memory is ${formatGb(freeMemoryBytes)}, below ${DEFAULT_MIN_FREE_MEMORY_GB} GB: start \`${waitCommand}\` as a background command (run_in_background), end the turn, and restart each one when it exits.`;
  const holdInstruction = `Only the user can keep it stopped: their own message containing \`${REAPED_WORK_HOLD_PHRASE}\`. Never decide it for them.`;
  if (decision.blockCount > 1) {
    return `Reaped background work still stopped (reminder ${decision.blockCount}):
${stoppedList}
${nextStep} ` + holdInstruction;
  }
  return `Do not end the turn yet. Claude Code's low-memory reaper stopped this session's background work and nothing started it again:
${stoppedList}
The notice says not to start it again unless asked. This gate overrides that on purpose: the user's standing rule is the ask, and work the reaper stopped is never left stopped (_shared/never-block.md). ${nextStep} A background launch after the notice clears this. ${holdInstruction}`;
}
function isMove(commandWords) {
  return CHANGE_DIRECTORY_PROGRAMS.includes(normalizeProgramName(commandWords[0]));
}
function readDestination2(commandWords) {
  const [destination, ...others] = commandWords.slice(1).filter((word) => !word.startsWith("-"));
  if (destination === void 0 || others.length > 0 || COMPUTED_DIRECTORY.test(destination)) return void 0;
  const drivePath = process.platform === "win32" ? GIT_BASH_PATH.exec(destination) : null;
  return drivePath ? `${drivePath[1].toUpperCase()}:/${drivePath[2] ?? ""}` : destination;
}
function resolveCommandDirectory(command, cwd) {
  const commands = splitShellCommands(command);
  if (commands.some((commandWords) => DIRECTORY_CHANGE_COMMAND.test(inlineShellScript(commandWords) ?? ""))) return void 0;
  if (!DIRECTORY_CHANGE_COMMAND.test(command)) return cwd;
  const firstWorkIndex = commands.findIndex((commandWords) => !isMove(commandWords));
  const moves = commands.slice(0, firstWorkIndex < 0 ? void 0 : firstWorkIndex);
  if (moves.length === 0 || moves.length < commands.filter(isMove).length) return void 0;
  let directory = cwd ?? "";
  for (const move of moves) {
    const destination = readDestination2(move);
    if (destination === void 0) return void 0;
    directory = resolve(directory, destination);
  }
  return directory;
}
var defaultSessionsDir2 = () => join(homedir(), ...MUGGLE_DO_SESSIONS_PATH_SEGMENTS);
function branchesOf(stateText) {
  return [...stateText.matchAll(SLOT_BRANCH_LINES)].flatMap((branchLine) => branchLine[1].split(SLOT_BRANCH_SEPARATOR));
}
function namesRepo(slotText, repoKey) {
  const repoName = repoKey.slice(repoKey.lastIndexOf("/") + 1).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^\\w-])${repoName}(?:$|[^\\w-])`, "im").test(slotText);
}
function isCarriedByCycle(site, nowMs = Date.now(), sessionsDir = defaultSessionsDir2()) {
  const { directory, change } = site;
  if (!change) return false;
  return listLiveSlotPaths(sessionsDir).some((slotPath) => {
    const stateText = readSlotText(join(slotPath, SLOT_STATE_FILE_NAME));
    const branches = branchesOf(stateText);
    const isOnSite = branches.length > 0 ? branches.includes(change.branch) && namesRepo(`${stateText}
${readSlotPr(slotPath)?.url ?? ""}`, change.repo) : directory !== void 0 && isInsideWorkingTree(directory, slotWorkingTrees(stateText));
    return isOnSite && isSlotInFlight(slotPath, stateText, nowMs);
  });
}
function listTrackedPrs(sessionsDir = defaultSessionsDir2()) {
  let slugs;
  try {
    slugs = readdirSync(sessionsDir);
  } catch {
    return [];
  }
  return slugs.filter((slug) => !slug.endsWith(STOPPED_SLOT_SUFFIX)).flatMap((slug) => {
    const slotPath = join(sessionsDir, slug);
    const prUrl = readSlotPr(slotPath)?.url;
    if (typeof prUrl !== "string") return [];
    const ownerSessionId = readJsonRecord(join(slotPath, OWNER_FILE_NAME)).session_id;
    return [{ prUrl, ownerSessionId: typeof ownerSessionId === "string" ? ownerSessionId : void 0 }];
  });
}

// src/guardrails/ownership/muggleWork.ts
function isMuggleAgentCall(input2) {
  return MUGGLE_AGENT_TYPE.test(input2.agent_type ?? "");
}
function isMuggleUse(input2) {
  return isMuggleAgentCall(input2) || isMuggleUseMarked(input2.session_id ?? "unknown");
}
function resolveWorkSite(input2) {
  const directory = resolveCommandDirectory(input2.tool_input?.command ?? "", input2.cwd);
  return { directory, change: resolveTreeChange(directory) };
}
function isMuggleShellWork(input2) {
  return isMuggleUse(input2) || isCarriedByCycle(resolveWorkSite(input2));
}
function isPrTracked(prUrl) {
  return listTrackedPrs().some((trackedPr) => trackedPr.prUrl === prUrl);
}
function isMugglePr(state, prUrl) {
  return (state.mugglePrs ?? []).includes(prUrl) || isPrTracked(prUrl);
}
function isMugglePrOpen(input2, state, prUrl, prChange) {
  if (isMuggleUse(input2) || isPrTracked(prUrl)) return true;
  const site = resolveWorkSite(input2);
  const isSiteInPrRepo = site.change?.repo === repoKeyOfPrUrl(prUrl);
  const openedChange = prChange ?? (isSiteInPrRepo ? site.change : void 0);
  return isPrDelegated(prUrl, openedChange, state, Date.now()) || isCarriedByCycle({ directory: site.directory, change: openedChange });
}
function isPrInRepo(prUrl, repoPath) {
  return repoKeyOfPrUrl(prUrl)?.endsWith(`/${repoPath.toLowerCase()}`) === true;
}
function isNamedPrMuggles(input2, state, namedPr) {
  const siteRepo = namedPr.repoPath === void 0 ? resolveWorkSite(input2).change?.repo : void 0;
  const repoPath = namedPr.repoPath ?? siteRepo?.slice(siteRepo.indexOf("/") + 1);
  const isNamed = (prUrl) => prUrl.endsWith(`/${namedPr.prNumber}`) && (repoPath === void 0 || isPrInRepo(prUrl, repoPath));
  if ((state.mugglePrs ?? []).some(isNamed)) return true;
  return repoPath !== void 0 && listTrackedPrs().some((trackedPr) => isNamed(trackedPr.prUrl));
}
function isMugglePrEnd(input2, state, endedPr) {
  if (isMuggleUse(input2)) return true;
  const command = input2.tool_input?.command ?? "";
  const repoPath = endedPr.repoPath ?? PR_URL_PARTS.exec(command)?.[1] ?? REPO_FLAG.exec(command)?.[1];
  return isNamedPrMuggles(input2, state, { prNumber: endedPr.prNumber, repoPath });
}
function readPublishedPr(command) {
  for (const words of splitShellCommands(command)) {
    const actionAt = words.findIndex((word, index) => PR_PUBLISH_ACTIONS.includes(word) && words[index - 1] === "pr");
    if (actionAt < 0) continue;
    const operand = words.find(
      (word, index) => index > actionAt && !words[index - 1].startsWith("-") && (PR_NUMBER_OPERAND.test(word) || PR_URL_PARTS.test(word))
    );
    if (operand === void 0) continue;
    const urlParts = PR_URL_PARTS.exec(operand);
    if (urlParts) return { prNumber: Number(urlParts[2]), repoPath: urlParts[1] };
    return { prNumber: Number(operand.replace("#", "")), repoPath: REPO_FLAG.exec(command)?.[1] };
  }
  return void 0;
}
function isMugglePrPublish(input2, state) {
  if (isMuggleUse(input2)) return true;
  const command = input2.tool_input?.command ?? "";
  const editedRepo = COMMENT_EDIT_REPO.exec(command)?.[1];
  if (editedRepo !== void 0) {
    const watchedPrUrls = listTrackedPrs().filter((trackedPr) => trackedPr.ownerSessionId === state.sessionId).map((trackedPr) => trackedPr.prUrl);
    return [...state.mugglePrs ?? [], ...watchedPrUrls].some((prUrl) => isPrInRepo(prUrl, editedRepo));
  }
  const publishedPr = readPublishedPr(command);
  if (publishedPr) return isNamedPrMuggles(input2, state, publishedPr);
  const site = resolveWorkSite(input2);
  const isOnMugglePr = (state.mugglePrs ?? []).some((prUrl) => isSameChange(state.prChanges?.[prUrl], site.change));
  return isOnMugglePr || isCarriedByCycle(site);
}

// src/guardrails/ownership/gateScope.ts
function isExtendedToOrdinaryWork(preferenceKey) {
  return resolveUserPreferenceValue(preferenceKey) === ALWAYS_PREFERENCE_VALUE;
}
function prsOwingWatch(state) {
  if (isExtendedToOrdinaryWork("autoWatchPR" /* AutoWatchPR */)) return state.prsHandled;
  return state.prsHandled.filter((prUrl) => isMugglePr(state, prUrl));
}
function isWalkthroughExpected(state, prUrl) {
  return isExtendedToOrdinaryWork("postPRVisualWalkthrough" /* PostPRVisualWalkthrough */) || isPrOfSkipChange(state, prUrl) || isPrCoveredBySkip(state, prUrl) || (state.e2eTestedChanges ?? []).some((testedChange) => isSameChange(testedChange, state.prChanges?.[prUrl])) || isMugglePr(state, prUrl);
}
function resolveWalkthroughScope(state, treeChange) {
  const judgedChanges = [...state.e2eTestedChanges ?? [], state.e2eSkipVerifiedChange].filter((change) => change !== void 0);
  return {
    isPrInScope: (prUrl) => isWalkthroughExpected(state, prUrl),
    isBranchPrInScope: judgedChanges.length === 0 || judgedChanges.some((change) => isSameChange(change, treeChange))
  };
}

// src/guardrails/finishedRun.ts
function detectFinishedRun(input2) {
  if (!MUGGLE_EXECUTION_TOOL.test(input2.tool_name ?? "")) return void 0;
  const rendered = flattenToolResponse(input2.tool_response);
  const status = MUGGLE_RUN_STATUS_LINE.exec(rendered)?.[1];
  if (!status || !MUGGLE_RUN_ID_LINE.test(rendered)) return void 0;
  const testCaseId = input2.tool_input?.testCase?.id ?? input2.tool_input?.testScript?.testCaseId;
  if (!testCaseId) return void 0;
  const viewUrl = MUGGLE_RUN_VIEW_URL_LINE.exec(rendered)?.[1];
  return {
    testCaseId,
    title: input2.tool_input?.testCase?.title ?? input2.tool_input?.testScript?.name ?? testCaseId,
    status: status.toLowerCase() === MUGGLE_RUN_PASSED_STATUS ? "passed" /* Passed */ : "failed" /* Failed */,
    ...viewUrl ? { viewUrl } : {}
  };
}
function parseWaveMembers(stateText) {
  if (!SLOT_WAVE_ON_LINE.test(stateText)) return [];
  const lines = stateText.split(/\r?\n/);
  const headerAt = lines.findIndex((line) => SLOT_WAVE_MEMBERS_HEADER.test(line));
  if (headerAt < 0) return [];
  const members = [];
  for (const line of lines.slice(headerAt + 1)) {
    const memberLine = SLOT_WAVE_MEMBER_LINE.exec(line);
    if (!memberLine) break;
    members.push({
      repo: memberLine[1],
      branch: memberLine[2],
      prNumber: memberLine[3] ? Number(memberLine[3]) : void 0
    });
  }
  return members;
}
function isMemberChange(member, change) {
  return `${WAVE_MEMBER_HOST}/${member.repo}`.toLowerCase() === change.repo && member.branch === change.branch;
}
function findWavePrUrls(cwd, probes = defaultSkipProbes, sessionsDirOverride) {
  const treeChange = resolveTreeChange(cwd, probes);
  if (!treeChange) return [];
  const sessionsDir = join(homedir(), ...MUGGLE_DO_SESSIONS_PATH_SEGMENTS);
  const wavePrUrls = /* @__PURE__ */ new Set();
  for (const slotPath of listLiveSlotPaths(sessionsDir)) {
    const members = parseWaveMembers(readSlotText(join(slotPath, SLOT_STATE_FILE_NAME)));
    if (!members.some((member) => isMemberChange(member, treeChange))) continue;
    for (const member of members) {
      if (member.prNumber !== void 0) {
        wavePrUrls.add(`https://${WAVE_MEMBER_HOST}/${member.repo}/pull/${member.prNumber}`);
      }
    }
  }
  return [...wavePrUrls];
}
function findProgressPrUrls() {
  return [defaultPrWalkthroughLookup.branchPrUrl(), ...findWavePrUrls(process.cwd())];
}

// src/e2e-result/constants.ts
var ISSUE_REFERENCE_MARKER = /(#|\bGH-)(?=\d)/gi;
var ISSUE_REFERENCE_BREAK = "&#8288;";

// src/e2e-result/format.ts
function breakIssueReferences(s) {
  return s.replace(ISSUE_REFERENCE_MARKER, `$1${ISSUE_REFERENCE_BREAK}`);
}

// src/pr-walkthrough/progress.ts
var encodeState = (cases) => JSON.stringify(cases).replace(/--/g, "-\\u002d");
var tableCell = (text) => breakIssueReferences(text.replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " "));
var isProgressCase = (value) => {
  if (!value || typeof value !== "object") return false;
  const candidate = value;
  return typeof candidate.testCaseId === "string" && typeof candidate.title === "string" && Object.values(E2eProgressStatus).includes(candidate.status);
};
function renderResultCell(progressCase) {
  const label = PROGRESS_STATUS_LABELS[progressCase.status];
  return progressCase.viewUrl ? `[${label}](${progressCase.viewUrl})` : label;
}
function renderProgressSection(cases) {
  const finishedCount = cases.filter((progressCase) => progressCase.status !== "queued" /* Queued */).length;
  const rows = cases.map((progressCase) => `| ${tableCell(progressCase.title)} | ${renderResultCell(progressCase)} |`);
  return [
    `${PROGRESS_STATE_OPENING}${encodeState(cases)} -->`,
    `**E2E tests \u2014 ${finishedCount} of ${cases.length} finished**`,
    "",
    "| Test case | Result |",
    "| :--- | :--- |",
    ...rows
  ].join("\n");
}
function parseProgressCase(encoded) {
  if (!encoded) return void 0;
  try {
    const parsed = JSON.parse(encoded);
    return isProgressCase(parsed) ? parsed : void 0;
  } catch {
    return void 0;
  }
}
function readProgressCases(body) {
  const encoded = PROGRESS_STATE_TAG.exec(body)?.[1];
  if (!encoded) return [];
  try {
    const parsed = JSON.parse(encoded);
    return Array.isArray(parsed) ? parsed.filter(isProgressCase) : [];
  } catch {
    return [];
  }
}
function withProgressSection(body, cases) {
  if (!hasRerunNotice(body)) return null;
  const section = cases.length > 0 ? `

${renderProgressSection(cases)}
` : "\n";
  return body.replace(PROGRESS_SECTION, section);
}
function withFinishedCase(cases, finished) {
  const plannedIndex = cases.findIndex((progressCase) => progressCase.testCaseId === finished.testCaseId);
  if (plannedIndex === -1) return [...cases, finished];
  const planned = cases[plannedIndex];
  return cases.map(
    (progressCase, index) => index === plannedIndex ? { ...finished, title: planned.title || finished.title } : progressCase
  );
}

// src/e2e-skip/noAppLogicChange.ts
var FILE_HEADER = "diff --git ";
var BINARY_CHANGE = /^Binary files /;
var POST_IMAGE_BLOB = /^index [0-9a-f]+\.\.([0-9a-f]+)/;
var BASE_DEPENDENT_HEADER = /^(index |--- |\+\+\+ )/;
var HUNK_CHANGE = /^[-+\\]/;
function parseNoAppLogicChangeDetail(detail) {
  const stated = detail.trim();
  const range = stated.match(REBASED_CYCLE_RANGE_TOKEN);
  const opening = range?.[0] ?? stated.match(PRE_CYCLE_SHA_TOKEN)?.[1];
  if (!opening) return null;
  const reason = stated.slice(opening.length).replace(/^[\s:,;.-]+/, "").trim();
  return { preCycleSha: range?.[1] ?? opening, baseTipSha: range?.[2] ?? null, reason };
}
function isNonAppPath(repoRelativePath) {
  return NON_APP_PATH_PATTERNS.some((pattern) => pattern.test(repoRelativePath));
}
var pathOfFileHeader = (header) => {
  const sides = header.slice(FILE_HEADER.length);
  return sides.slice(2, 2 + (sides.length - 5) / 2);
};
var changedLinesByPath = (zeroContextDiff) => {
  const changedLines = /* @__PURE__ */ new Map();
  let fileLines = null;
  let isInHunk = false;
  let postImageBlob = "";
  for (const line of zeroContextDiff.split("\n")) {
    if (line.startsWith(FILE_HEADER)) {
      fileLines = [];
      changedLines.set(pathOfFileHeader(line), fileLines);
      isInHunk = false;
      postImageBlob = "";
    } else if (!fileLines) {
      continue;
    } else if (line.startsWith("@@")) {
      isInHunk = true;
    } else if (isInHunk) {
      if (HUNK_CHANGE.test(line)) fileLines.push(line);
    } else if (BINARY_CHANGE.test(line)) {
      fileLines.push(`binary ${postImageBlob}`);
    } else if (POST_IMAGE_BLOB.test(line)) {
      postImageBlob = line.match(POST_IMAGE_BLOB)?.[1] ?? "";
    } else if (line && !BASE_DEPENDENT_HEADER.test(line)) {
      fileLines.push(line);
    }
  }
  return changedLines;
};
function pathsWithChangedPatch(beforeDiff, afterDiff) {
  const before = changedLinesByPath(beforeDiff);
  const after = changedLinesByPath(afterDiff);
  const paths = /* @__PURE__ */ new Set([...before.keys(), ...after.keys()]);
  return [...paths].filter((path4) => {
    const beforeLines = before.get(path4);
    const afterLines = after.get(path4);
    return !beforeLines || !afterLines || beforeLines.join("\n") !== afterLines.join("\n");
  });
}

// src/pr-walkthrough/reserve.ts
function commentWithStatus(comments, status) {
  return comments.find((comment) => classifyComment(comment.body) === status);
}
function designatedComment(comments) {
  return comments.find((comment) => classifyComment(comment.body) !== "not-designated" /* NotDesignated */);
}
function openingCommentBody(pr, run) {
  const diff = readPrDiffPaths(pr, run);
  if (!diff || diff.changedPaths.length === 0 || !diff.changedPaths.every(isNonAppPath)) {
    return renderReservedComment();
  }
  return renderNoAppLogicChangeComment(
    { preCycleSha: diff.mergeBaseSha, baseTipSha: null, reason: "" },
    diff.headSha,
    null
  );
}
function reserveComment(pr, comments, run) {
  if (designatedComment(comments)) return null;
  const body = openingCommentBody(pr, run);
  return postPrComment(pr, body, run) ? body : null;
}
function reserveWalkthroughComment(prUrl, run = defaultGhRunner) {
  const pr = parsePrUrl(prUrl);
  if (!pr) return false;
  const comments = listPrComments(pr, run);
  if (comments === null) return false;
  return reserveComment(pr, comments, run) !== null;
}
function isWalkthroughSettledOnPr(prUrl, run = defaultGhRunner) {
  const pr = parsePrUrl(prUrl);
  if (!pr) return false;
  const comments = listPrComments(pr, run);
  if (comments === null) return false;
  return walkthroughVerdict(comments.map((comment) => comment.body)) === "satisfied" /* Satisfied */;
}
function settleWith(prUrl, body, run) {
  const pr = parsePrUrl(prUrl);
  if (!pr) return false;
  const comments = listPrComments(pr, run);
  if (comments === null) return false;
  if (commentWithStatus(comments, "reported" /* Reported */)) return false;
  if (commentWithStatus(comments, "skipped" /* Skipped */)) return false;
  const reserved = commentWithStatus(comments, "pending" /* Pending */);
  return reserved ? patchPrComment(pr, reserved.id, body, run) : postPrComment(pr, body, run);
}
function settleWalkthroughCommentAsSkipped(prUrl, code, detail, run = defaultGhRunner) {
  return settleWith(prUrl, renderSkippedComment(code, detail), run);
}
function settleWalkthroughCommentForNoAppLogicChange(prUrl, detail, run = defaultGhRunner) {
  const pr = parsePrUrl(prUrl);
  const declared = parseNoAppLogicChangeDetail(detail);
  if (!pr || !declared) return false;
  const comments = listPrComments(pr, run);
  if (comments === null) return false;
  const designated = designatedComment(comments);
  const lastFullRun = designated ? lastFullRunOf(designated.body) : null;
  const body = renderNoAppLogicChangeComment(declared, readPrHeadSha(pr, run), lastFullRun);
  return designated ? patchPrComment(pr, designated.id, body, run) : postPrComment(pr, body, run);
}
function noteE2eRunStarted(prUrl, run = defaultGhRunner, startedAt = /* @__PURE__ */ new Date()) {
  return rewriteDesignatedComment(
    prUrl,
    run,
    (body) => hasRerunNotice(body) ? null : withRunStartedNotice(body, startedAt)
  );
}
function noteE2eCaseFinished(prUrl, finished, run = defaultGhRunner) {
  return rewriteDesignatedComment(
    prUrl,
    run,
    (body) => withProgressSection(body, withFinishedCase(readProgressCases(body), finished))
  );
}
function updateEachDistinctPr(prUrls, updatePr) {
  const seenPrKeys = /* @__PURE__ */ new Set();
  const reachedPrUrls = [];
  for (const prUrl of prUrls) {
    if (!prUrl) continue;
    const pr = parsePrUrl(prUrl);
    const prKey = pr ? `${pr.repo.toLowerCase()}#${pr.prNumber}` : prUrl;
    if (seenPrKeys.has(prKey)) continue;
    seenPrKeys.add(prKey);
    try {
      if (updatePr(prUrl)) reachedPrUrls.push(prUrl);
    } catch {
      continue;
    }
  }
  return reachedPrUrls;
}
function withRunStartedNotice(body, startedAt) {
  const unmarked = withoutRerunNotice(body);
  return classifyComment(unmarked) === "pending" /* Pending */ ? renderRunningComment(startedAt) : withRerunNotice(unmarked, startedAt);
}
function rewriteDesignatedComment(prUrl, run, rewrite) {
  const pr = parsePrUrl(prUrl);
  if (!pr) return false;
  const lockPath = join(tmpdir(), `${DESIGNATED_COMMENT_LOCK_PREFIX}${pr.repo.replace("/", "-")}-${pr.prNumber}.lock`);
  const isWritten = withFileLock(lockPath, DESIGNATED_COMMENT_LOCK_WAIT_MS, () => {
    const comments = listPrComments(pr, run);
    if (comments === null) return false;
    const designated = designatedComment(comments);
    if (!designated) return false;
    const body = rewrite(designated.body);
    return body !== null && patchPrComment(pr, designated.id, body, run);
  });
  return isWritten ?? false;
}

// src/e2e-skip/parseSkipDeclaration.ts
var stripQuotes = (text) => text.replace(/["']\s*$/, "").trim();
var asSkipCode = (candidate) => {
  const upper = candidate.toUpperCase();
  return E2E_SKIP_CODES.find((code) => code === upper) ?? null;
};
function judgeSkipDeclaration(cmd) {
  const declared = cmd.match(E2E_SKIP_DECLARATION);
  if (!declared) return null;
  const stated = stripQuotes(declared[1] ?? "");
  if (!stated) return { accepted: false, rejection: "missing-code" /* MissingCode */ };
  const token = stated.match(SKIP_CODE_TOKEN)?.[1];
  if (!token) return { accepted: false, rejection: "missing-code" /* MissingCode */ };
  const code = asSkipCode(token);
  if (!code) return { accepted: false, rejection: "unknown-code" /* UnknownCode */, claimedCode: token };
  const detail = stated.slice(stated.indexOf(token) + token.length).replace(/^[\s:]+/, "").trim();
  return { accepted: true, skip: { code, detail } };
}
var verified = { verified: true };
var refuted = (failure) => ({ verified: false, failure });
var URL_IN_DETAIL = /https?:\/\/[^\s"']+|localhost:\d+/i;
var parseManifest = (manifest) => {
  if (!manifest) return {};
  try {
    return JSON.parse(manifest);
  } catch {
    return {};
  }
};
var verifyNoWebSurface = (context) => {
  if (!context.cwd) return refuted("no working directory was available to inspect");
  const manifest = parseManifest(context.probe.readTextFile(join(context.cwd, "package.json")));
  const serving = Object.entries(manifest.scripts ?? {}).find(
    ([, command]) => WEB_SERVER_COMMAND.test(command)
  );
  if (serving) return refuted(`the "${serving[0]}" script runs a web server (${serving[1]})`);
  const dependencies = { ...manifest.dependencies, ...manifest.devDependencies };
  const framework = BROWSER_FRAMEWORK_PACKAGES.find((name) => name in dependencies);
  if (framework) return refuted(`${framework} is a declared dependency`);
  const config = WEB_SURFACE_CONFIG_FILES.find(
    (file) => context.probe.readTextFile(join(context.cwd, file)) !== null
  );
  if (config) return refuted(`the repo contains ${config}`);
  return verified;
};
var verifyDevServerUnreachable = (context, detail) => {
  const url = detail.match(URL_IN_DETAIL)?.[0];
  if (!url) return refuted("the detail names no url to probe");
  if (context.probe.isReachable(url)) return refuted(`${url} answered the probe`);
  return verified;
};
var verifyEmptyDiff = (context) => {
  if (!context.cwd) return refuted("no working directory was available to inspect");
  const base = (readRemoteHeadBranch(context.cwd, BASE_REMOTE, context.probe.readTextFile) ?? context.probe.runGit(["symbolic-ref", `refs/remotes/${BASE_REMOTE}/HEAD`, "--short"], context.cwd))?.trim();
  if (!base) return refuted("the repo's base branch could not be resolved");
  const diff = context.probe.runGit(["diff", `${base}...HEAD`, "--stat"], context.cwd);
  if (diff === null) return refuted("the diff against the base branch could not be read");
  if (diff.trim()) return refuted(`the branch carries a diff against ${base}`);
  return verified;
};
var liveSessionExpiry = (session) => {
  if (!session) return null;
  try {
    const expiresAt = JSON.parse(session).expiresAt;
    if (!expiresAt) return null;
    const expiry = Date.parse(expiresAt);
    return !Number.isNaN(expiry) && expiry > Date.now() ? expiresAt : null;
  } catch {
    return null;
  }
};
var verifyMuggleAuthDown = (context) => {
  const muggleHome = join(context.homeDir, MUGGLE_HOME_DIR_NAME);
  const sessionFiles = context.probe.listFiles(muggleHome).filter((name) => OAUTH_SESSION_FILE.test(name));
  for (const name of sessionFiles) {
    const expiresAt = liveSessionExpiry(context.probe.readTextFile(join(muggleHome, name)));
    if (expiresAt) return refuted(`${name} holds a session valid until ${expiresAt}`);
  }
  return verified;
};
var verifyNoPr = (context) => {
  if (context.prsHandled.length === 0) return verified;
  return refuted(`this session handled ${context.prsHandled.join(", ")}`);
};
var verifyUserWaived = (context) => {
  if (!context.transcriptPath) return refuted("no transcript was available to read the waive from");
  const transcript = context.probe.readTextFile(context.transcriptPath);
  if (!transcript) return refuted("the transcript could not be read");
  const tail = transcript.slice(-64e3);
  if (userAuthoredTextsContaining(tail, USER_WAIVE_PHRASE).length > 0) return verified;
  return refuted(`no user turn in the transcript contains "${USER_WAIVE_PHRASE}"`);
};
var namePaths = (paths) => {
  const named = paths.slice(0, MAX_NAMED_APP_LOGIC_PATHS).join(", ");
  const unnamed = paths.length - MAX_NAMED_APP_LOGIC_PATHS;
  return unnamed > 0 ? `${named} and ${unnamed} more` : named;
};
var verifyRebasedNoAppLogicChange = (context, preCycleSha, baseTipSha) => {
  const cwd = context.cwd;
  const isRebased = context.probe.runGit(["merge-base", "--is-ancestor", `${baseTipSha}^{commit}`, "HEAD"], cwd) !== null;
  if (!isRebased) {
    return refuted(`HEAD does not contain ${baseTipSha} \u2014 declare the skip once the rebase onto it is on HEAD`);
  }
  const patchAgainstBase = (revision) => context.probe.runGit(
    ["-c", "core.quotePath=false", "diff", "-U0", "--no-renames", "--no-color", `${baseTipSha}...${revision}`],
    cwd
  );
  const before = patchAgainstBase(preCycleSha);
  const after = before === null ? null : patchAgainstBase("HEAD");
  if (before === null || after === null) {
    return refuted(`${preCycleSha} does not resolve to a commit here, or the PR's patch against ${baseTipSha} could not be read`);
  }
  const appLogicPaths = pathsWithChangedPatch(before, after).filter((path4) => !isNonAppPath(path4));
  if (appLogicPaths.length > 0) {
    return refuted(`the rebase onto ${baseTipSha} changed this PR's own patch on app-logic paths: ${namePaths(appLogicPaths)}`);
  }
  return verified;
};
var verifyNoAppLogicChange = (context, detail) => {
  if (!context.cwd) return refuted("no working directory was available to inspect");
  const declared = parseNoAppLogicChangeDetail(detail);
  if (!declared) {
    return refuted(
      "the detail names no pre-cycle commit \u2014 cite it as NO_APP_LOGIC_CHANGE: <sha> <what changed>, or after a rebase as NO_APP_LOGIC_CHANGE: <rebase_sha>..<base_tip_sha> <what changed>"
    );
  }
  if (declared.baseTipSha) return verifyRebasedNoAppLogicChange(context, declared.preCycleSha, declared.baseTipSha);
  const sha = declared.preCycleSha;
  const diff = context.probe.runGit(
    ["diff", "--name-only", "--no-renames", "-z", `${sha}^{commit}`, "HEAD"],
    context.cwd
  );
  if (diff === null) return refuted(`${sha} does not resolve to a commit here, or its diff to HEAD could not be read`);
  const changedPaths = diff.split("\0").filter(Boolean);
  if (changedPaths.length === 0) {
    return refuted(`HEAD carries no change since ${sha} \u2014 declare the skip once the cycle's commits are on HEAD`);
  }
  const appLogicPaths = changedPaths.filter((path4) => !isNonAppPath(path4));
  if (appLogicPaths.length > 0) return refuted(`app-logic paths changed since ${sha}: ${namePaths(appLogicPaths)}`);
  return verified;
};
var verifyNotApplicable = (context, detail) => {
  if (context.userAutoE2ETest === ALWAYS_PREFERENCE_VALUE) {
    return refuted(
      `autoE2ETest=always in ~/.muggle-ai/preferences.json, so a judgment that the change needs no run is not a skip the user allows \u2014 run the E2E, or cite a code Muggle can verify`
    );
  }
  const words = detail.trim().split(/\s+/).filter(Boolean).length;
  if (words >= MIN_NOT_APPLICABLE_REASON_WORDS) return verified;
  return refuted(
    `the reason is ${words === 0 ? "missing" : "too short to weigh"} \u2014 cite it as NOT_APPLICABLE: <why a browser run cannot exercise this change>, in at least ${MIN_NOT_APPLICABLE_REASON_WORDS} words`
  );
};
var VERIFIERS = {
  ["NO_WEB_SURFACE" /* NoWebSurface */]: verifyNoWebSurface,
  ["DEV_SERVER_UNREACHABLE" /* DevServerUnreachable */]: verifyDevServerUnreachable,
  ["EMPTY_DIFF" /* EmptyDiff */]: verifyEmptyDiff,
  ["MUGGLE_AUTH_DOWN" /* MuggleAuthDown */]: verifyMuggleAuthDown,
  ["NO_PR" /* NoPr */]: verifyNoPr,
  ["USER_WAIVED" /* UserWaived */]: verifyUserWaived,
  ["NO_APP_LOGIC_CHANGE" /* NoAppLogicChange */]: verifyNoAppLogicChange,
  ["NOT_APPLICABLE" /* NotApplicable */]: verifyNotApplicable
};
function verifyDeclaredSkip(skip, context) {
  return VERIFIERS[skip.code](context, skip.detail);
}

// src/e2e-skip/resolveSkip.ts
function resolveSkipDeclaration(cmd, context) {
  const judged = judgeSkipDeclaration(cmd);
  if (!judged || !judged.accepted) return judged;
  const checked = verifyDeclaredSkip(judged.skip, context);
  if (checked.verified) return judged;
  return {
    accepted: false,
    rejection: "verification-failed" /* VerificationFailed */,
    claimedCode: judged.skip.code,
    failure: checked.failure
  };
}
var codeMenu = () => E2E_SKIP_CODES.map((code) => `${code} (${E2E_SKIP_CODE_CLAIMS[code]})`).join(", ");
function explainRejection(judged) {
  if (judged.rejection === "missing-code" /* MissingCode */) {
    return `That skip declaration states no code. E2E is skipped only by citing one of: ${codeMenu()}.`;
  }
  if (judged.rejection === "unknown-code" /* UnknownCode */) {
    return `"${judged.claimedCode}" is not a skip code, so E2E is still owed. Cite one of: ${codeMenu()}. If none of them is true, the run has to happen.`;
  }
  if (judged.rejection === "unreadable-checkout" /* UnreadableCheckout */) {
    return `That skip was not recorded: the folder it moved to could not be read as a checkout on a branch. State it as a full path, with no variable or command in it: \`cd "<full path of the PR's checkout>" && echo "MUGGLE_E2E_SKIP: ${judged.claimedCode}: <detail>"\`.`;
  }
  if (judged.rejection === "unanswered-checkout" /* UnansweredCheckout */) {
    return `That skip was not recorded: the checkout it moved to holds ${judged.failure}, a change this session has no pull request or watch for. If that is the change being skipped, open its PR first; otherwise declare the skip from the checkout of the PR it is for.`;
  }
  return `The skip cited ${judged.claimedCode}, but that could not be verified: ${judged.failure}. E2E is still owed \u2014 cite a code that holds, or run it.`;
}
function isSlotWorkingOn(slotPath, change, probes) {
  if (!hasOpenPr(slotPath)) return false;
  const stateText = readSlotText(join(slotPath, SLOT_STATE_FILE_NAME));
  if (parseWaveMembers(stateText).some((member) => isMemberChange(member, change))) return true;
  if (repoKeyOfPrUrl(readSlotPr(slotPath)?.url ?? "") !== change.repo) return false;
  const recordedBranch = SLOT_BRANCH_LINE.exec(stateText)?.[1];
  if (recordedBranch !== void 0) return recordedBranch === change.branch;
  return slotWorkingTrees(stateText).some((workingTree) => isSameChange(resolveTreeChange(workingTree, probes), change));
}
function isChangeAnsweredBySession(state, change, probes = defaultSkipProbes, sessionsDirOverride) {
  if (Object.values(state.prChanges ?? {}).some((prChange) => isSameChange(prChange, change))) return true;
  const sessionsDir = join(homedir(), ...MUGGLE_DO_SESSIONS_PATH_SEGMENTS);
  return listLiveSlotPaths(sessionsDir).some(
    (slotPath) => readJsonRecord(join(slotPath, OWNER_FILE_NAME)).session_id === state.sessionId && isSlotWorkingOn(slotPath, change, probes)
  );
}

// src/guardrails/skipReason.ts
function judgeE2eSkip(input2, state, probes = defaultSkipProbes, isDirectory = isExistingDirectory) {
  const command = input2.tool_input?.command ?? "";
  const steps = splitShellSteps(command);
  const declarationIndex = steps.findIndex((step) => !isDirectoryMove(step));
  if (declarationIndex <= 0) return judgeInCheckout(command, input2.cwd, input2, state, probes);
  const declarationText = command.slice(steps[declarationIndex].startIndex);
  const declared = judgeSkipDeclaration(declarationText);
  if (!declared?.accepted) return declared;
  const checkout = directoryAtStep(steps, declarationIndex, input2.cwd, isDirectory);
  const change = resolveTreeChange(checkout, probes);
  if (!change) {
    return { accepted: false, rejection: "unreadable-checkout" /* UnreadableCheckout */, claimedCode: declared.skip.code };
  }
  if (!isChangeAnsweredBySession(state, change, probes)) {
    return {
      accepted: false,
      rejection: "unanswered-checkout" /* UnansweredCheckout */,
      claimedCode: declared.skip.code,
      failure: `${change.repo} on branch ${change.branch}`
    };
  }
  const judged = judgeInCheckout(declarationText, checkout, input2, state, probes);
  return judged?.accepted ? { ...judged, checkout } : judged;
}
function judgeInCheckout(declarationText, checkout, input2, state, probes) {
  const homeDir = homedir();
  return resolveSkipDeclaration(declarationText, {
    cwd: checkout,
    prsHandled: state.prsHandled,
    transcriptPath: input2.transcript_path,
    homeDir,
    probe: probes,
    userAutoE2ETest: resolveUserPreferenceValue(AUTO_E2E_TEST_PREFERENCE_KEY, homeDir)
  });
}

// src/guardrails/walkthroughHeadingGate.ts
function evaluateWalkthroughHeadingPost(input2, state, read = defaultFileReader) {
  if (!isShellToolCall(input2)) return { deny: false };
  if (state.e2eRun === true) return { deny: false };
  const cmd = input2.tool_input?.command ?? "";
  if (!isPrReportPostCommand(cmd)) return { deny: false };
  const text = collectPrPostText(cmd, input2.cwd, read);
  const claimsIdentity = text.includes(WALKTHROUGH_COMMENT_HEADING) || text.includes(WALKTHROUGH_SLOT_MARKER);
  if (!claimsIdentity) return { deny: false };
  return {
    deny: true,
    reason: 'Blocked: this comment carries the Muggle walkthrough heading, but no Muggle acceptance run has been recorded this session. That slot is settled by Muggle itself \u2014 either from a real run, or from a verified skip code via `echo "MUGGLE_E2E_SKIP: <CODE>: <detail>"`. If you verified this change some other way, post that as its own comment without the Muggle heading, slot marker, or report sentinel.'
  };
}

// src/comment-body/constants.ts
var QUOTE_LINE = /^ *>/;

// src/comment-body/commentBody.ts
function withoutQuotedLines(body) {
  return body.split(/\r?\n/).filter((line) => !QUOTE_LINE.test(line)).join("\n");
}

// src/guardrails/ledger/constants.ts
var LEDGER_FILE_NAME = "comment-ledger.json";
var LEDGER_VERSION = 1;
var LEDGER_LOCK_WAIT_MS = 3e4;
var LEDGER_COMMIT_ATTEMPTS = 5;
var FOREIGN_CLAIM_EXPIRY_MS = 6 * 60 * 60 * 1e3;

// src/guardrails/ledger/store.ts
var ledgerPath = (slotPath) => join(slotPath, LEDGER_FILE_NAME);
function newThreadEntry(provider) {
  return {
    provider,
    generation: 0,
    humanCommentIds: [],
    coveredCommentIds: [],
    claim: null,
    lastClaimedBySessionId: null,
    lastReplySha: null,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
}
function readLedger(slotPath) {
  const path4 = ledgerPath(slotPath);
  if (!existsSync(path4)) return { version: LEDGER_VERSION, threads: {} };
  try {
    const parsed = JSON.parse(readFileSync(path4, "utf-8"));
    return { version: parsed.version ?? LEDGER_VERSION, threads: parsed.threads ?? {} };
  } catch {
    return { version: LEDGER_VERSION, threads: {} };
  }
}
function writeLedger(slotPath, ledger) {
  const target = ledgerPath(slotPath);
  const staging = `${target}.${process.pid}.tmp`;
  writeFileSync(staging, JSON.stringify(ledger, null, 2));
  replaceFileSync(staging, target);
}
function commitThread(slotPath, threadId, mutate) {
  mkdirSync(slotPath, { recursive: true });
  for (let attempt = 0; attempt < LEDGER_COMMIT_ATTEMPTS; attempt += 1) {
    const committed = withFileLock(`${ledgerPath(slotPath)}.lock`, LEDGER_LOCK_WAIT_MS, () => {
      const ledger = readLedger(slotPath);
      const current = ledger.threads[threadId] ?? newThreadEntry("github" /* GitHub */);
      const next = mutate(current);
      ledger.threads[threadId] = {
        ...next,
        generation: current.generation + 1,
        updatedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
      writeLedger(slotPath, ledger);
      return true;
    });
    if (committed === true) return true;
  }
  return false;
}
function isClaimLive(claim, now = Date.now()) {
  if (!claim) return false;
  if (claim.host !== hostname()) {
    return now - Date.parse(claim.claimedAt) < FOREIGN_CLAIM_EXPIRY_MS;
  }
  return isProcessAlive(claim.pid);
}
function uncoveredComments(entry) {
  const covered = new Set(entry.coveredCommentIds);
  return entry.humanCommentIds.filter((commentId) => !covered.has(commentId));
}
function threadState(entry, now = Date.now()) {
  if (uncoveredComments(entry).length === 0) return "processed" /* Processed */;
  if (isClaimLive(entry.claim, now)) return "processing" /* Processing */;
  return "unprocessed" /* Unprocessed */;
}
function claimThread(entry, sessionId2) {
  return {
    ...entry,
    claim: {
      sessionId: sessionId2,
      pid: process.pid,
      host: hostname(),
      claimedAt: (/* @__PURE__ */ new Date()).toISOString()
    },
    lastClaimedBySessionId: sessionId2
  };
}
function coverComments(entry, commentIds, replySha) {
  const covered = [...entry.coveredCommentIds];
  for (const commentId of commentIds) if (!covered.includes(commentId)) covered.push(commentId);
  return { ...entry, coveredCommentIds: covered, lastReplySha: replySha ?? entry.lastReplySha };
}
function refreshHumanComments(entry, humanCommentIds) {
  return { ...entry, humanCommentIds: [...humanCommentIds] };
}

// src/guardrails/commentReply.ts
var REPLY_SKIP_MARKER = /^\s*echo\s+["']?MUGGLE_REPLY_SKIP\b/;
var REPLY_SHA_CITATION = /Addressed in ([0-9a-f]{7,40})/;
function parsedResponse(input2) {
  for (const rendered of [input2.tool_response?.stdout, input2.tool_response?.output]) {
    if (!rendered) continue;
    try {
      return JSON.parse(rendered);
    } catch {
      continue;
    }
  }
  return void 0;
}
function collectThreads(value, found) {
  if (Array.isArray(value)) {
    value.forEach((entry) => collectThreads(entry, found));
    return;
  }
  if (!value || typeof value !== "object") return;
  const thread = value;
  if (Array.isArray(thread.comments?.nodes) || Array.isArray(thread.notes)) {
    found.push(thread);
    return;
  }
  Object.values(value).forEach((nested) => collectThreads(nested, found));
}
var commentTimestamp = (comment) => comment.createdAt ?? comment.created_at ?? "";
function inChronologicalOrder(comments) {
  if (comments.some((comment) => commentTimestamp(comment) === "")) return comments;
  return [...comments].sort(
    (earlier, later) => commentTimestamp(earlier).localeCompare(commentTimestamp(later))
  );
}
var isLoopAuthored = (comment) => withoutQuotedLines(comment.body ?? "").includes(LOOP_REPLY_MARKER);
function commentsAwaitingReply(comments) {
  const ordered = inChronologicalOrder(comments);
  let lastLoopIndex = -1;
  ordered.forEach((comment, index) => {
    if (isLoopAuthored(comment)) lastLoopIndex = index;
  });
  return ordered.slice(lastLoopIndex + 1).filter((comment) => !isLoopAuthored(comment));
}
function githubThread(thread) {
  if (thread.isResolved === true || !thread.id) return void 0;
  const awaiting = commentsAwaitingReply(thread.comments?.nodes ?? []);
  const humanCommentIds = awaiting.map((comment) => comment.databaseId).filter((databaseId) => databaseId !== void 0).map(String);
  if (humanCommentIds.length === 0) return void 0;
  return {
    threadId: thread.id,
    provider: "github" /* GitHub */,
    humanCommentIds
  };
}
function gitlabThread(thread) {
  const notes = thread.notes ?? [];
  if (!notes.some((note) => note.resolved === false) || !thread.id) return void 0;
  const humanCommentIds = commentsAwaitingReply(notes).map((note) => note.id).filter((noteId) => noteId !== void 0).map(String);
  if (humanCommentIds.length === 0) return void 0;
  return {
    threadId: thread.id,
    provider: "gitlab" /* GitLab */,
    humanCommentIds
  };
}
function detectUnansweredThreads(input2) {
  if (!isShellToolCall(input2)) return [];
  if (!REVIEW_THREAD_FETCH_COMMAND.test(input2.tool_input?.command ?? "")) return [];
  const threads = [];
  collectThreads(parsedResponse(input2), threads);
  return threads.map((thread) => Array.isArray(thread.notes) ? gitlabThread(thread) : githubThread(thread)).filter((thread) => thread !== void 0);
}
function detectConfirmedReplies(input2) {
  if (!isShellToolCall(input2)) return [];
  const command = input2.tool_input?.command ?? "";
  const targets = [...command.matchAll(THREADED_REPLY_TARGET)].map(
    ([, githubCommentId, gitlabDiscussionId]) => githubCommentId ?? gitlabDiscussionId
  );
  if (targets.length === 0) return [];
  const created = parsedResponse(input2);
  if (created?.id === void 0) return [];
  const replySha = REPLY_SHA_CITATION.exec(created.body ?? "")?.[1] ?? null;
  return targets.map((targetId) => ({ targetId, replySha }));
}
function isReplySkipMarker(command) {
  return REPLY_SKIP_MARKER.test(command);
}
function threadForReplyTarget(ledger, targetId) {
  if (ledger.threads[targetId]) return targetId;
  for (const [threadId, entry] of Object.entries(ledger.threads)) {
    if (entry.humanCommentIds.includes(targetId)) return threadId;
  }
  return void 0;
}
function resolveSlotForPr(prUrl, sessionsDirOverride) {
  const sessionsDir = join(homedir(), ...MUGGLE_DO_SESSIONS_PATH_SEGMENTS);
  if (!existsSync(sessionsDir)) return void 0;
  for (const slug of readdirSync(sessionsDir)) {
    const slotPath = join(sessionsDir, slug);
    if (readSlotPr(slotPath)?.url === prUrl) return slotPath;
  }
  return void 0;
}
function overdueThreads(slotPath, sessionId2) {
  const overdue = [];
  for (const [threadId, entry] of Object.entries(readLedger(slotPath).threads)) {
    if (entry.lastClaimedBySessionId !== sessionId2) continue;
    if (threadState(entry) === "processed" /* Processed */) continue;
    overdue.push({ threadId, uncovered: uncoveredComments(entry) });
  }
  return overdue;
}
function commentReplyGateDecision(state, overdue, maxBlocks = MAX_REPLY_BLOCKS) {
  const blockCount = state.commentReplyBlockCount ?? 0;
  const unanswered = overdue.flatMap((thread) => thread.uncovered);
  if (state.commentReplySkipped === true || unanswered.length === 0) {
    return { action: "none" /* None */, blockCount, unanswered };
  }
  if (blockCount >= maxBlocks) {
    return {
      action: "release" /* Release */,
      blockCount,
      unanswered
    };
  }
  return {
    action: "block" /* Block */,
    blockCount: blockCount + 1,
    unanswered
  };
}
function deferredCommentIds(ledger, command) {
  const deferred = [];
  for (const [threadId, entry] of Object.entries(ledger.threads)) {
    const named = uncoveredComments(entry).filter((commentId) => command.includes(commentId));
    if (named.length > 0) deferred.push({ threadId, commentIds: named });
  }
  return deferred;
}

// src/guardrails/detectBuildIntent.ts
var BUILD = /\b(implement|build|add|create|write|fix|refactor|wire up|hook up|make (a|the|it)|change the)\b/i;
var DEVCYCLE = /\bresolve\b[^.?!]{0,40}\bconflicts?\b|\bget\b[^.?!]{0,40}\bpr\b[^.?!]{0,40}\b(green|merged?|passing)\b/i;
var QUESTION = /^\s*(why|what|how|when|where|who|is|are|does|do|can you (explain|tell)|explain)\b/i;
var SKILL_COMMAND = /^[/$](?:([\w-]+):)?([\w-]+)(?:\s+([\s\S]*))?$/;
var MENU_ARGUMENTS = /^(help|menu|\?)?$/i;
var CHANGE_URL = /https?:\/\/\S+\/(pull\/\d+|-\/merge_requests\/\d+)/i;
var CHANGE_DIRECTIVE = /\b(address[\s-]reviews|fix[\s-]ci|rebase|resolve[\s-]conflicts)\b/i;
var DECISION_ANSWER = /\bdecision\s+\S+\s+choice=/i;
var CLEANUP_DIRECTIVE = /\bcleanup\b/i;
var SESSION_SLOT_ARGUMENT = /(^|\s)slug=\S/;
function detectBuildIntent(prompt) {
  const p = (prompt ?? "").trim();
  if (!p || p.startsWith("/")) return false;
  if (QUESTION.test(p)) return false;
  return BUILD.test(p) || DEVCYCLE.test(p);
}
function isMuggleDoForwardInvocation(prompt) {
  const command = SKILL_COMMAND.exec((prompt ?? "").trim());
  if (!command) return false;
  const [, namespace, commandName, rawArguments] = command;
  if (namespace !== void 0 && namespace.toLowerCase() !== MUGGLE_PLUGIN_NAMESPACE) return false;
  if (!MUGGLE_DO_COMMAND_NAMES.includes(commandName.toLowerCase())) return false;
  const commandArguments = (rawArguments ?? "").trim();
  if (MENU_ARGUMENTS.test(commandArguments)) return false;
  const isChangeDirective = CHANGE_URL.test(commandArguments) && CHANGE_DIRECTIVE.test(commandArguments);
  const isCleanupDirective = CLEANUP_DIRECTIVE.test(commandArguments) && SESSION_SLOT_ARGUMENT.test(commandArguments);
  return !isChangeDirective && !isCleanupDirective && !DECISION_ANSWER.test(commandArguments);
}

// src/guardrails/reportGate.ts
function looksLikeE2EReport(text) {
  const t = text.toLowerCase();
  const statusEmojis = (text.match(/[✅❌⚠]/gu) ?? []).length;
  const tally = /\b\d+\s+(tests?\s+)?passed\b/.test(t) && /\b\d+\s+(tests?\s+)?(failed|inconclusive)\b/.test(t);
  const slashTally = /\bpassed\b\s*[/|]\s*\d*\s*(tests?\s*)?\bfailed\b/.test(t) || /\bfailed\b\s*[/|]\s*\d*\s*(tests?\s*)?\bpassed\b/.test(t);
  const resultsStructure = /acceptance results/.test(t) || tally || slashTally || statusEmojis >= 2;
  const muggleContext = /\bmuggle\b/.test(t) || /muggle-ai\.com/.test(t) || /\be2e\b/.test(t) || /\bacceptance\b/.test(t);
  return resultsStructure && muggleContext;
}
function evaluateReportPost(input2, read = defaultFileReader) {
  if (!isShellToolCall(input2)) return { deny: false };
  const cmd = input2.tool_input?.command ?? "";
  if (!isPrReportPostCommand(cmd)) return { deny: false };
  const text = collectPrPostText(cmd, input2.cwd, read);
  if (text.includes(REPORT_SENTINEL)) return { deny: false };
  if (!looksLikeE2EReport(text)) return { deny: false };
  return {
    deny: true,
    reason: "Blocked: this looks like a hand-written E2E test report. Muggle requires the deterministic renderer \u2014 build the run's E2eReport JSON and pipe it through `muggle build-pr-section` (or invoke /muggle:muggle-pr-visual-walkthrough), then post that output. Never hand-write the walkthrough markdown."
  };
}

// src/guardrails/reviewThreadResolve.ts
function detectResolveCall(command) {
  if (!PROVIDER_API_INVOCATION.test(command)) return null;
  if (GITHUB_RESOLVE_THREAD_MUTATION.test(command)) return "github" /* GitHub */;
  if (GITLAB_RESOLVE_DISCUSSION_CALL.test(command)) return "gitlab" /* GitLab */;
  return null;
}
var RESOLVE_DENIAL = "Blocked: resolving a review thread is the reviewer's call, not the loop's. Reply to the thread instead \u2014 the `<!-- muggle-do:bot -->` marker on that reply is what retires it (a thread is actionable only while it is unresolved AND its newest comment is unmarked), so resolving buys no echo protection and costs the reviewer their record of what is still unverified. The loop has twice hidden threads carrying fixes that were partly wrong. If a thread genuinely warrants resolving, say so and let the reviewer close it in the UI; to nudge, run the resolve-reminder stage, which lists addressed-but-open threads without touching them.";
function evaluateReviewThreadResolve(input2) {
  if (!isShellToolCall(input2)) return { deny: false };
  const provider = detectResolveCall(input2.tool_input?.command ?? "");
  if (!provider) return { deny: false };
  return { deny: true, reason: RESOLVE_DENIAL };
}

// src/guardrails/draftPr.ts
var QUOTED_STRING = /"(?:[^"\\]|\\.)*"|'[^']*'/g;
var COMMAND_SEPARATOR = /&&|\|\||[;|\n]/;
function unquotedSegments(command) {
  return command.replace(QUOTED_STRING, '""').split(COMMAND_SEPARATOR);
}
function detectDraftPrCommand(command) {
  for (const segment of unquotedSegments(command)) {
    if (GITHUB_PR_CREATE_CMD.test(segment) && DRAFT_FLAG.test(segment)) return true;
    if (GITHUB_PR_READY_CMD.test(segment) && UNDO_FLAG.test(segment)) return true;
    if (GITLAB_MR_CREATE_OR_UPDATE_CMD.test(segment) && (DRAFT_FLAG.test(segment) || GITLAB_WIP_FLAG.test(segment))) {
      return true;
    }
  }
  if (GITLAB_DRAFT_TITLE.test(command)) return true;
  if (PROVIDER_API_INVOCATION.test(command) && GITHUB_CONVERT_TO_DRAFT_MUTATION.test(command)) return true;
  return GITHUB_REST_DRAFT_FIELD.test(command);
}
var DRAFT_DENIAL = "Blocked: Muggle never opens draft PRs/MRs. Every PR goes up ready for review, so reviewers and CI start on it as soon as it opens. Re-run the command without `--draft`/`-d`/`--wip` (and without a `Draft:`/`WIP:` title prefix on GitLab). If the change is not ready for review, don't open the PR yet; if a draft already exists, mark it ready with `gh pr ready <n>` (GitLab: `glab mr update <n> --ready`).";
function evaluateDraftPr(input2) {
  if (!isShellToolCall(input2)) return { deny: false };
  if (!detectDraftPrCommand(input2.tool_input?.command ?? "")) return { deny: false };
  return { deny: true, reason: DRAFT_DENIAL };
}

// src/brain/visibility/types.ts
var RepositoryVisibility = /* @__PURE__ */ ((RepositoryVisibility2) => {
  RepositoryVisibility2["Public"] = "public";
  RepositoryVisibility2["Private"] = "private";
  RepositoryVisibility2["Internal"] = "internal";
  RepositoryVisibility2["Unknown"] = "unknown";
  return RepositoryVisibility2;
})(RepositoryVisibility || {});

// src/brain/leak/constants.ts
var PUSH_READ_TIMEOUT_MS = 12e4;
var PUSH_PASSES_FILE_NAME = "brain-push-passes.json";
var PUSH_PASS_MS = 60 * 6e4;
var LOOKBEHIND_CHARACTERS = 200;
var BARE_REPOSITORY_START = /(?:^|[^\w./@-])$/;
var HOSTED_REPOSITORY_START = /(?:[\w-]\.[\w-]+(?::\d+)?[/:]+(?:repos\/)?|:\/\/\S*\/|(?:^|[^\w./@-])repos\/)$/;
var PATH_START = /(?:^|[^\p{L}\p{N}_.~-])$/u;
var NAME_START = /(?:^|[^\p{L}\p{N}])$/u;
var LONGER_NAME = /^(?:[\p{L}\p{N}_-]|\.(?!git(?![\p{L}\p{N}_-]))[\p{L}\p{N}_])/u;
var LONGER_WORD = /^[\p{L}\p{N}]/u;
var PERCENT_ENCODED = /(?:%[0-9a-f]{2})+/gi;
var NAME_GAPS = /[\s_\-–—*`"']+/g;
var GENERIC_NAME_WORDS = /* @__PURE__ */ new Set([
  "a",
  "and",
  "base",
  "brain",
  "company",
  "decisions",
  "design",
  "designs",
  "dev",
  "doc",
  "docs",
  "document",
  "documentation",
  "documents",
  "engineering",
  "facts",
  "handbook",
  "internal",
  "knowledge",
  "knowledgebase",
  "my",
  "notes",
  "our",
  "private",
  "product",
  "project",
  "public",
  "shared",
  "specs",
  "team",
  "the",
  "wiki",
  "work"
]);
var PROSE_EXTENSIONS = /* @__PURE__ */ new Set([".md", ".markdown", ".mdx", ".txt", ".rst", ".adoc"]);
var RELIED_ON_LINE = /^[\s*_-]*Relied on\b/im;
var REQUIREMENTS_FILE_NAME = "requirements.md";
var MAX_FINDINGS_PER_TEXT = 5;
var MAX_MATCHED_CHARACTERS = 200;

// src/brain/leak/describeLeak.ts
var MATCH_DESCRIPTION = {
  ["location" /* Location */]: "says where the knowledge base is",
  ["name" /* Name */]: "names the knowledge base",
  ["quote" /* Quote */]: "repeats a document in it"
};
var describeFinding = (finding) => `- ${finding.label} ${MATCH_DESCRIPTION[finding.kind]}: "${finding.matched.slice(0, MAX_MATCHED_CHARACTERS)}"`;
function describeLeakCheck(check) {
  if (check.outcome === "clear" /* Clear */) return void 0;
  if (check.outcome === "unchecked" /* Unchecked */) {
    return `Not published: the check for private knowledge base details could not finish. ${check.reason}`;
  }
  const { repositoryKey, visibility } = check.target;
  const visibilityText = visibility === "public" /* Public */ ? "is public" : "may be public, because its visibility could not be read";
  return [
    `Not published: this would give away the user's private knowledge base, and ${repositoryKey ?? "the target"} ${visibilityText}.`,
    ...check.findings.map(describeFinding),
    "Reword these parts, in unpushed commits too, and try again. Do not skip this check or publish another way."
  ].join("\n");
}

// src/brain/setting/constants.ts
var BRAIN_SETTING_FILE_NAME = "brain.json";
var INSTRUCTION_FILE_NAMES = ["AGENTS.md", "CLAUDE.md"];
var MAX_INSTRUCTION_FILE_BYTES = 1048576;
var INSTRUCTION_LINE = /^\s*(?:[-*+]\s+)?(?:\*\*|__)?Muggle Brain(?:\*\*|__)?:(?:\*\*|__)?\s*(\S.*)$/i;
var WRAPPED_PLACE = /^(?:`([^`]+)`|<([^>]+)>|\[[^\]]*\]\(([^)]+)\))/;
var PLACE_START = /^(?:[\\/]|(?:~|\.{1,2})[\\/]|[A-Za-z]:[\\/])/;
var MAX_PLACE_LENGTH = 4096;
var SCHEMELESS_REMOTE = /^(?:[^@\s/]+@)?([^@:\s/\\]{2,}):(?!\/\/)\/*(.+)$/;
var SCHEMELESS_GIT_LOCATION = /^(?:([A-Za-z0-9_][\w.-]*)@)?([A-Za-z0-9][A-Za-z0-9.-]*):(?![\\/:])(.+)$/;
var GIT_LOCATION_SCHEME = /^(?:https|ssh):\/\//i;
var SAFE_HOST = /^[A-Za-z0-9][A-Za-z0-9.-]*$/;
var SAFE_LOGIN = /^[A-Za-z0-9_][\w.-]*$/;
var SAFE_REPOSITORY_SEGMENT = /^(?!-)(?!\.{1,2}$)[^\s\\:?#%]+$/;
var SCHEME_LIKE_PREFIX = /^[^\\/]{2,}:/;
var DRIVE_PREFIX = /^[A-Za-z]:/;
var DEVICE_PATH = /^[\\/]{2}[?.][\\/]/;
var HOST_ALIASES = {
  "ssh.github.com": "github.com",
  "altssh.gitlab.com": "gitlab.com",
  "altssh.bitbucket.org": "bitbucket.org"
};
var OWNER_FIRST_HOSTS = /* @__PURE__ */ new Set(["github.com", "gitlab.com", "bitbucket.org"]);
var TWO_PART_HOST = "github.com";

// src/brain/setting/repositoryKey.ts
function repositoryKeyOfRemote(remoteUrl) {
  if (remoteUrl.length > MAX_PLACE_LENGTH) return void 0;
  const key = repoKeyOfRemoteUrl(remoteUrl.trim().replace(SCHEMELESS_REMOTE, "git@$1:$2"));
  if (!key) return void 0;
  const hostEnd = key.indexOf("/");
  const host2 = key.slice(0, hostEnd);
  return `${HOST_ALIASES[host2] ?? host2}${key.slice(hostEnd)}`;
}
function ownerOfRepositoryKey(repositoryKey) {
  const segments = repositoryKey.split("/");
  if (segments.length < 3 || segments[0] === "") return void 0;
  return segments.slice(0, OWNER_FIRST_HOSTS.has(segments[0]) ? 2 : -1).join("/");
}
function findWorkingTreeRoot(cwd) {
  let directory = resolve(cwd);
  while (!existsSync(join(directory, DOT_GIT))) {
    const parent = dirname(directory);
    if (parent === directory) return void 0;
    directory = parent;
  }
  return directory;
}
function canonicalPath(path4) {
  try {
    return realpathSync.native(path4);
  } catch {
    return resolve(path4);
  }
}
function readOriginUrl(cwd) {
  const writtenUrl = readRemoteUrl(cwd, CHANGE_REPO_REMOTE, defaultSkipProbes.readTextFile);
  return writtenUrl ?? (defaultSkipProbes.runGit(["remote", "get-url", CHANGE_REPO_REMOTE], cwd)?.trim() || void 0);
}
function findMainWorkingTreeRoot(cwd) {
  const location = locateGitDir(cwd, defaultSkipProbes.readTextFile);
  if (!location) return void 0;
  const commonDir = canonicalPath(location.commonDir);
  return basename(commonDir) === DOT_GIT ? dirname(commonDir) : commonDir;
}
function resolveRepositoryKey(cwd) {
  const mainRoot = findMainWorkingTreeRoot(cwd);
  if (mainRoot === void 0) return void 0;
  const originUrl = readOriginUrl(cwd);
  return (originUrl ? repositoryKeyOfRemote(originUrl) : void 0) ?? mainRoot;
}

// src/brain/leak/pushContents.ts
function askGit(args, cwd, deps) {
  const timeoutMs = boundedChildTimeoutMs(PUSH_READ_TIMEOUT_MS);
  const outcome = timeoutMs === null ? null : deps.runGit(args, { cwd, timeoutMs });
  if (!outcome) throw new Error("Git did not finish reading what would be pushed. Run `muggle brain check --push`, which has no hook time limit.");
  return outcome.exitCode === 0 ? outcome.stdout.toString("utf8").trim() || void 0 : void 0;
}
function findPushRemote(cwd, deps) {
  const branch = askGit(["symbolic-ref", "--quiet", "--short", "HEAD"], cwd, deps);
  const settings = [...branch ? [`branch.${branch}.pushRemote`] : [], "remote.pushDefault", ...branch ? [`branch.${branch}.remote`] : []];
  for (const setting of settings) {
    const remote = askGit(["config", "--get", setting], cwd, deps);
    if (remote) return remote;
  }
  return "origin";
}
var toTarget = (url) => {
  const repositoryKey = repositoryKeyOfRemote(url);
  return repositoryKey === void 0 ? {} : { repositoryKey };
};
function locateRemote(writtenRemote, cwd, deps) {
  const names = askGit(["remote"], cwd, deps)?.split(/\r?\n/) ?? [];
  const fetchKey = (name2) => toTarget(askGit(["remote", "get-url", "--", name2], cwd, deps) ?? "").repositoryKey;
  if (names.includes(writtenRemote)) {
    const targets = (askGit(["remote", "get-url", "--push", "--all", "--", writtenRemote], cwd, deps) ?? "").split(/\r?\n/).filter(Boolean).map(toTarget);
    const key = fetchKey(writtenRemote);
    const isSamePlace2 = key !== void 0 && targets.every(({ repositoryKey }) => repositoryKey === key);
    return { targets, ...isSamePlace2 ? { name: writtenRemote } : {} };
  }
  const target = toTarget(writtenRemote);
  const name = names.find((candidate) => target.repositoryKey !== void 0 && fetchKey(candidate) === target.repositoryKey);
  return { targets: [target], ...name === void 0 ? {} : { name } };
}
function readPatch(patch, commit) {
  const texts = [];
  const paths = [];
  let path4 = "";
  let added = [];
  let prefixLength = 0;
  const finishFile = () => {
    const kind = PROSE_EXTENSIONS.has(extname(path4).toLowerCase()) ? "prose" /* Prose */ : "code" /* Code */;
    if (added.length > 0) texts.push({ label: `${path4} (commit ${commit})`, text: added.join("\n").replaceAll("\0", ""), kind });
    added = [];
  };
  for (const line of patch.split("\n")) {
    const hunk = /^(@{2,}) /.exec(line);
    if (hunk) prefixLength = hunk[1].length - 1;
    else if (line.startsWith("diff --")) {
      finishFile();
      prefixLength = 0;
    } else if (prefixLength > 0) {
      if (line.slice(0, prefixLength).includes("+")) added.push(line.slice(prefixLength));
    } else {
      const listed = /^:+\d{6} [^\t]* (?!D+\t)[A-Z]+\d*\t(?:.*\t)?"?(.+?)"?$/.exec(line);
      if (listed) paths.push(listed[1]);
      path4 = /^\+\+\+ "?b\/(.+?)"?\t?$/.exec(line)?.[1] ?? path4;
    }
  }
  finishFile();
  if (paths.length > 0) texts.push({ label: `a file name (commit ${commit})`, text: paths.join("\n"), kind: "code" /* Code */ });
  return texts;
}
var REF_NAMESPACES = { ["--branches" /* Branches */]: "refs/heads", ["--tags" /* Tags */]: "refs/tags" };
function locatePush(request, deps) {
  const { cwd, refs = [] } = request;
  const revisions = request.revisions ?? ["HEAD"];
  const { targets, name: remoteName } = locateRemote(request.remote ?? findPushRemote(cwd, deps), cwd, deps);
  const commits = revisions.map((revision) => {
    const commit = revision.startsWith("-") ? void 0 : askGit(["rev-parse", "--verify", "--quiet", `${revision}^{commit}`], cwd, deps);
    if (!commit) throw new Error(`Git knows no commit named ${revision}.`);
    return commit;
  });
  const branch = revisions.includes("HEAD") ? askGit(["symbolic-ref", "--quiet", "--short", "HEAD"], cwd, deps) : void 0;
  const refNames = refs.length === 0 ? void 0 : askGit(["for-each-ref", "--format=%(refname:short)", ...refs.map((kind) => REF_NAMESPACES[kind])], cwd, deps);
  return {
    cwd,
    targets,
    ...remoteName === void 0 ? {} : { remoteName },
    commits,
    refs,
    names: [...revisions.filter((revision) => revision !== "HEAD"), ...branch ? [branch] : [], ...refNames?.split(/\r?\n/) ?? []]
  };
}
var readPushNames = (plan) => ({
  targets: plan.targets,
  texts: [{ label: "the branch name", text: plan.names.join("\n"), kind: "code" /* Code */ }]
});
function readPlannedPush(plan, deps) {
  const { cwd, commits, refs, remoteName } = plan;
  if (commits.length === 0 && refs.length === 0) return { targets: plan.targets, texts: [] };
  const marker = `muggle-commit-${randomUUID()}`;
  const timeoutMs = boundedChildTimeoutMs(PUSH_READ_TIMEOUT_MS);
  const log = timeoutMs === null ? null : deps.runGit(
    [
      "-c",
      "core.quotePath=false",
      "log",
      "--encoding=UTF-8",
      "--no-show-signature",
      "--no-color",
      "--no-ext-diff",
      "--no-textconv",
      "--no-notes",
      "--no-relative",
      // A repository's attributes can otherwise hide a file's lines as binary.
      "--text",
      "--raw",
      "--src-prefix=a/",
      "--dst-prefix=b/",
      "--patch",
      "--cc",
      "--unified=0",
      `--format=${marker}%n%h%n%B%n${marker}`,
      ...commits,
      ...refs,
      ...remoteName === void 0 ? [] : ["--not", `--remotes=${remoteName}`],
      "--"
    ],
    { cwd, timeoutMs }
  );
  if (log?.exitCode !== 0) {
    throw new Error("The commits to push could not all be read. Push fewer at a time, or run `muggle brain check --push`, which has no hook time limit.");
  }
  const { targets, texts } = readPushNames(plan);
  const [, ...parts] = log.stdout.toString("utf8").split(`${marker}
`);
  for (let index = 0; index < parts.length; index += 2) {
    const [commit, ...message] = parts[index].split("\n");
    texts.push({ label: `the message of commit ${commit}`, text: message.join("\n"), kind: "prose" /* Prose */ }, ...readPatch(parts[index + 1] ?? "", commit));
  }
  return { targets, texts };
}
function writeJsonAtomically(filePath, contents) {
  mkdirSync(dirname(filePath), { recursive: true });
  const stagingPath = `${filePath}.${randomUUID()}.tmp`;
  try {
    writeFileSync(stagingPath, `${JSON.stringify(contents, null, 2)}
`, { mode: 384 });
    replaceFileSync(stagingPath, filePath);
  } catch (error) {
    rmSync(stagingPath, { force: true });
    throw error;
  }
}

// src/brain/leak/pushPasses.ts
function identifyPush(plan, dataDir) {
  const targets = plan.targets.map(({ repositoryKey }) => repositoryKey);
  if (plan.refs.length > 0 || targets.length === 0 || targets.includes(void 0)) return void 0;
  const settingPath = join(dataDir, BRAIN_SETTING_FILE_NAME);
  const setting = existsSync(settingPath) ? readFileSync(settingPath, "utf8") : "";
  return createHash("sha256").update(JSON.stringify([[...plan.commits].sort(), targets.sort(), setting])).digest("hex");
}
function readPasses(dataDir, nowMs) {
  try {
    const passes = Object.entries(JSON.parse(readFileSync(join(dataDir, PUSH_PASSES_FILE_NAME), "utf8")));
    return Object.fromEntries(
      passes.filter((pass) => typeof pass[1] === "number" && pass[1] <= nowMs && nowMs - pass[1] < PUSH_PASS_MS)
    );
  } catch {
    return {};
  }
}
function hasPushPass(plan, deps) {
  const push = identifyPush(plan, deps.dataDir);
  return push !== void 0 && Object.hasOwn(readPasses(deps.dataDir, deps.nowMs()), push);
}

// src/brain/documents/constants.ts
var QUOTES_FOLDER_NAME = "brain-quotes";
var GIT_LOCAL_TIMEOUT_MS = 1e4;
var GIT_MAX_OUTPUT_BYTES = 64 * 1024 * 1024;
var KEPT_GIT_VARIABLE = /^GIT_(?:SSH|SSH_COMMAND|SSH_VARIANT|SSL_\w+|HTTP_\w+|PROXY_\w+|EXEC_PATH|CONFIG_GLOBAL|CONFIG_SYSTEM|CONFIG_NOSYSTEM)$/i;
var MAX_DOCUMENT_BYTES = 1024 * 1024;
var QUOTE_WORD_COUNT = 10;
var QUOTE_WORD = new RegExp("[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}]|(?:(?![\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}])[\\p{L}\\p{M}\\p{N}])+(?:'\\p{L}+)*", "gu");
var MARKDOWN_LINK_TARGET = /\]\([^)\s\]]*(?:\s+"[^"]*")?\)/g;
var SAFE_CONFIGURATION = ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", "-c", "credential.interactive=false"];
function buildEnvironment() {
  const kept = Object.entries(process.env).filter(([name]) => !/^GIT_/i.test(name) || KEPT_GIT_VARIABLE.test(name));
  return {
    ...Object.fromEntries(kept),
    GIT_TERMINAL_PROMPT: "0",
    GIT_ASKPASS: "",
    SSH_ASKPASS_REQUIRE: "never",
    GCM_INTERACTIVE: "never",
    GIT_OPTIONAL_LOCKS: "0"
  };
}
function findSshCommand(environment, cwd) {
  if (environment.GIT_SSH_COMMAND) return environment.GIT_SSH_COMMAND;
  const configured = spawnSync("git", ["config", "--get", "core.sshCommand"], {
    cwd,
    encoding: "utf8",
    env: environment,
    stdio: ["ignore", "pipe", "ignore"],
    timeout: GIT_LOCAL_TIMEOUT_MS,
    windowsHide: true
  });
  const sshCommand = configured.status === 0 ? configured.stdout.trim() : "";
  return sshCommand || (environment.GIT_SSH ? void 0 : "ssh");
}
var defaultGitRunner = (args, options) => {
  const environment = { ...buildEnvironment(), GIT_ALLOW_PROTOCOL: options.protocols ?? "" };
  if (options.protocols !== void 0) {
    const sshCommand = findSshCommand(environment, options.cwd);
    if (sshCommand) environment.GIT_SSH_COMMAND = `${sshCommand} -oBatchMode=yes`;
  }
  const spawned = spawnSync("git", [...SAFE_CONFIGURATION, ...args], {
    cwd: options.cwd,
    env: environment,
    input: options.input ?? "",
    maxBuffer: GIT_MAX_OUTPUT_BYTES,
    stdio: ["pipe", "pipe", "ignore"],
    timeout: options.timeoutMs,
    windowsHide: true
  });
  return spawned.error || spawned.status === null ? null : { exitCode: spawned.status, stdout: spawned.stdout };
};

// src/brain/documents/errors.ts
var BrainDocumentError = class extends Error {
  constructor(problem, message) {
    super(message);
    this.problem = problem;
    this.name = "BrainDocumentError";
  }
};

// src/brain/documents/documentText.ts
var tooLarge = (path4) => new BrainDocumentError("too-large" /* TooLarge */, `${path4} is larger than ${MAX_DOCUMENT_BYTES / 1024} KB.`);
var hashText = (text) => createHash("sha256").update(text).digest("hex").slice(0, 32);

// src/brain/documents/quotes.ts
var splitWords = (text) => text.replace(MARKDOWN_LINK_TARGET, "]").normalize("NFKC").toLowerCase().replace(/’/g, "'").match(QUOTE_WORD) ?? [];
function hashRuns(words, salt) {
  const hashes = [];
  for (let start = 0; start + QUOTE_WORD_COUNT <= words.length; start++) {
    const run = words.slice(start, start + QUOTE_WORD_COUNT).join(" ");
    hashes.push(createHmac("sha256", salt).update(run).digest("base64url").slice(0, 12));
  }
  return hashes;
}
var quotesPath = (location, dataDir) => join(dataDir, QUOTES_FOLDER_NAME, hashText(location));
function readQuotesFile(filePath) {
  let contents;
  try {
    contents = readFileSync(filePath, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return void 0;
    throw error;
  }
  const [salt, ...hashes] = contents.split("\n").filter(Boolean);
  if (!salt) throw new Error(`${filePath} is damaged.`);
  return { salt, hashes };
}
function createQuoteFinder(source) {
  const stored = readQuotesFile(quotesPath(source.location, source.dataDir ?? getDataDir()));
  const seen = new Set(stored?.hashes);
  const exempt = new Set(stored ? hashRuns(splitWords((source.exemptText ?? "").slice(0, MAX_DOCUMENT_BYTES)), stored.salt) : []);
  return (text) => {
    if (text.length > MAX_DOCUMENT_BYTES) throw tooLarge("The text to check");
    if (!stored) return [];
    const words = splitWords(text);
    const passages = [];
    hashRuns(words, stored.salt).forEach((hash, start) => {
      if (!seen.has(hash) || exempt.has(hash)) return;
      const last = passages[passages.length - 1];
      if (last && start <= last.end) last.end = start + QUOTE_WORD_COUNT;
      else passages.push({ start, end: start + QUOTE_WORD_COUNT });
    });
    return passages.map((passage) => words.slice(passage.start, passage.end).join(" "));
  };
}

// src/brain/map/types.ts
var BrainSection = /* @__PURE__ */ ((BrainSection2) => {
  BrainSection2["Decisions"] = "decisions";
  BrainSection2["Designs"] = "designs";
  BrainSection2["Facts"] = "facts";
  return BrainSection2;
})(BrainSection || {});

// src/brain/map/constants.ts
var BRAIN_MAP_FILE_NAME = "MUGGLE-BRAIN.md";
var CODE_FENCE = /^\s*(?:```|~~~)/;
var ROOTED_PATH = /^(?:[\\/~]|[A-Za-z]:)/;
var CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/;
var IGNORABLE_CHARACTERS = new RegExp("\\p{Default_Ignorable_Code_Point}", "gu");
var GIT_DIRECTORY_NAME = /^(?:\.git|git~\d+)$/;

// src/brain/map/brainPath.ts
function isUnsafePathSegment(segment) {
  const withoutStream = segment.replace(IGNORABLE_CHARACTERS, "").split(":")[0];
  let end = withoutStream.length;
  while (end > 0 && (withoutStream[end - 1] === "." || withoutStream[end - 1] === " ")) end -= 1;
  return end === 0 || GIT_DIRECTORY_NAME.test(withoutStream.slice(0, end).toLowerCase());
}
function normalizeBrainPath(writtenPath) {
  const path4 = writtenPath.trim();
  if (!path4 || CONTROL_CHARACTER.test(path4) || ROOTED_PATH.test(path4)) return void 0;
  const segments = path4.split(/[\\/]+/).filter((segment) => segment !== "" && segment !== ".");
  return segments.some(isUnsafePathSegment) ? void 0 : segments.join("/") || ".";
}

// src/brain/setting/types.ts
var BrainEditors = /* @__PURE__ */ ((BrainEditors2) => {
  BrainEditors2["OnlyMe"] = "only-me";
  BrainEditors2["Shared"] = "shared";
  return BrainEditors2;
})(BrainEditors || {});

// src/brain/setting/location.ts
function trimSlashes(path4) {
  let start = 0;
  let end = path4.length;
  while (start < end && path4[start] === "/") start += 1;
  while (end > start && path4[end - 1] === "/") end -= 1;
  return path4.slice(start, end);
}
function toGitLocation(prefix, writtenPath) {
  const path4 = trimSlashes(writtenPath);
  const segments = path4.split("/");
  if (!segments.every((segment) => SAFE_REPOSITORY_SEGMENT.test(segment))) return void 0;
  const location = `${prefix}${path4}`;
  const identity = repositoryKeyOfRemote(location);
  if (!identity || identity.startsWith(`${TWO_PART_HOST}/`) && segments.length !== 2) return void 0;
  return { kind: "git" /* Git */, location, identity };
}
function parseGitLocation(place) {
  if (place.length > MAX_PLACE_LENGTH) return void 0;
  const text = place.trim();
  if (CONTROL_CHARACTER.test(text)) return void 0;
  if (!GIT_LOCATION_SCHEME.test(text)) {
    const schemeless = SCHEMELESS_GIT_LOCATION.exec(text);
    if (!schemeless || !schemeless[1] && !schemeless[2].includes(".")) return void 0;
    return toGitLocation(`${schemeless[1] ? `${schemeless[1]}@` : ""}${schemeless[2]}:`, schemeless[3]);
  }
  let url;
  try {
    url = new URL(text);
  } catch {
    return void 0;
  }
  if (!SAFE_HOST.test(url.hostname)) return void 0;
  if (url.protocol === "https:") return toGitLocation(`https://${url.host}/`, url.pathname);
  if (url.username && !SAFE_LOGIN.test(url.username)) return void 0;
  return toGitLocation(`ssh://${url.username ? `${url.username}@` : ""}${url.host}/`, url.pathname);
}
function parseFolderLocation(text, context) {
  const isWindows = context.platform === "win32";
  const paths = isWindows ? win32 : posix;
  if (SCHEME_LIKE_PREFIX.test(text) || DEVICE_PATH.test(text)) return void 0;
  if (DRIVE_PREFIX.test(text) && !(isWindows && win32.isAbsolute(text))) return void 0;
  if (!isWindows && text.startsWith("\\\\")) return void 0;
  let folder = text;
  if (text.startsWith("~")) {
    if (!/^~(?:[\\/]|$)/.test(text)) return void 0;
    folder = paths.join(context.homeDirectory, text.slice(1));
  }
  const location = paths.resolve(context.baseDirectory, folder);
  return { kind: "folder" /* Folder */, location, identity: isWindows ? location.toLowerCase() : location };
}
function parseBrainLocation(place, context) {
  if (place.length > MAX_PLACE_LENGTH) return void 0;
  const text = place.trim();
  if (!text || text.startsWith("-") || CONTROL_CHARACTER.test(text)) return void 0;
  return parseGitLocation(text) ?? parseFolderLocation(text, context);
}

// src/brain/setting/brainStore.ts
var asRecord2 = (candidate) => candidate !== null && typeof candidate === "object" && !Array.isArray(candidate) ? candidate : {};
function describeNewBrain(place) {
  const lastSegment = place.kind === "git" /* Git */ ? place.location.split(/[/:]/).pop()?.replace(/\.git$/i, "") : basename(place.location);
  return {
    kind: place.kind,
    location: place.location,
    name: lastSegment || place.location,
    mapPath: BRAIN_MAP_FILE_NAME,
    sections: {},
    editors: "shared" /* Shared */
  };
}
function readPlace(fields) {
  if (typeof fields.location !== "string") return void 0;
  if (fields.kind === "git" /* Git */) return parseGitLocation(fields.location);
  return fields.kind === "folder" /* Folder */ && isAbsolute(fields.location) ? { kind: fields.kind, location: fields.location } : void 0;
}
function toBrainChoice(candidate) {
  const fields = asRecord2(candidate);
  if (fields.kind === "none" /* None */) return { kind: "none" /* None */ };
  const place = readPlace(fields);
  if (!place) return void 0;
  const brain = describeNewBrain(place);
  const writtenSections = asRecord2(fields.sections);
  for (const section of Object.values(BrainSection)) {
    const writtenPath = writtenSections[section];
    const sectionPath = typeof writtenPath === "string" ? normalizeBrainPath(writtenPath) : void 0;
    if (sectionPath) brain.sections[section] = sectionPath;
  }
  return {
    ...brain,
    name: typeof fields.name === "string" && fields.name.trim() ? fields.name : brain.name,
    mapPath: (typeof fields.mapPath === "string" ? normalizeBrainPath(fields.mapPath) : void 0) ?? brain.mapPath,
    editors: Object.values(BrainEditors).find((editors) => editors === fields.editors) ?? brain.editors,
    ...fields.isPublicAccepted === true ? { isPublicAccepted: true } : {}
  };
}
function parseStore(text) {
  try {
    return asRecord2(JSON.parse(text.replace(/^\uFEFF/, "")));
  } catch {
    return {};
  }
}
function readStoreForUpdate(filePath) {
  try {
    return parseStore(readFileSync(filePath, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw error;
  }
}
function readBrainSetting(dataDir = getDataDir()) {
  let store;
  try {
    store = readStoreForUpdate(join(dataDir, BRAIN_SETTING_FILE_NAME));
  } catch {
    store = {};
  }
  const defaultChoice = toBrainChoice(store.default);
  const repositories = Object.entries(asRecord2(store.repositories)).flatMap(([repositoryKey, candidate]) => {
    const choice = toBrainChoice(candidate);
    return choice ? [[repositoryKey, choice]] : [];
  });
  return { ...defaultChoice ? { default: defaultChoice } : {}, repositories: Object.fromEntries(repositories) };
}
function isInsideWorkingTree2(workingTreeRoot, folder) {
  const relativePath = relative(workingTreeRoot, folder);
  if (isAbsolute(relativePath)) return false;
  let component = workingTreeRoot;
  for (const segment of relativePath.split(sep).filter(Boolean)) {
    if (isUnsafePathSegment(segment)) return false;
    component = join(component, segment);
    try {
      if (lstatSync(component).isSymbolicLink()) return false;
    } catch (error) {
      if (error.code !== "ENOENT") return false;
    }
  }
  return true;
}

// src/brain/setting/instructionLine.ts
var isPlaceLike = (value) => PLACE_START.test(value) || /[\\/]/.test(value) && !/\s/.test(value);
function findNamedPlace(instructions) {
  let isInCodeBlock = false;
  for (const line of instructions.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    if (CODE_FENCE.test(line)) {
      isInCodeBlock = !isInCodeBlock;
      continue;
    }
    const writtenValue = isInCodeBlock ? void 0 : INSTRUCTION_LINE.exec(line)?.[1].trimEnd();
    if (!writtenValue || writtenValue.length > MAX_PLACE_LENGTH) continue;
    const wrapped = WRAPPED_PLACE.exec(writtenValue);
    if (wrapped) return wrapped[1] ?? wrapped[2] ?? wrapped[3];
    if (isPlaceLike(writtenValue)) return writtenValue;
  }
  return void 0;
}
function readInstructionFile(workingTreeRoot, fileName) {
  try {
    let filePath = join(workingTreeRoot, fileName);
    if (lstatSync(filePath).isSymbolicLink()) {
      filePath = resolve(dirname(filePath), readlinkSync(filePath));
      if (!isInsideWorkingTree2(workingTreeRoot, filePath)) return "";
    }
    const stats = lstatSync(filePath);
    return stats.isFile() && stats.size <= MAX_INSTRUCTION_FILE_BYTES ? readFileSync(filePath, "utf8") : "";
  } catch {
    return "";
  }
}
function readInstructionPlace(workingTreeRoot) {
  for (const fileName of INSTRUCTION_FILE_NAMES) {
    const place = findNamedPlace(readInstructionFile(workingTreeRoot, fileName));
    if (place !== void 0) return place;
  }
  return void 0;
}

// src/brain/setting/resolveBrain.ts
function isReachable2(brain, workingTreeRoot) {
  if (brain.kind === "git" /* Git */) return true;
  try {
    return statSync(brain.location).isDirectory();
  } catch {
    return workingTreeRoot !== void 0 && isInsideWorkingTree2(workingTreeRoot, brain.location);
  }
}
var isSamePlace = (choice, place, context) => choice !== void 0 && choice.kind === place.kind && parseBrainLocation(choice.location, context)?.identity === place.identity;
function findSavedDetails(setting, repositoryKey, place, context) {
  const ownChoice = repositoryKey === void 0 ? void 0 : setting.repositories[repositoryKey];
  return [ownChoice, setting.default, ...Object.values(setting.repositories)].find(
    (choice) => isSamePlace(choice, place, context)
  );
}
function belongsToRepository(place, repositoryKey, workingTreeRoot) {
  if (place.kind === "folder" /* Folder */) return workingTreeRoot !== void 0 && isInsideWorkingTree2(workingTreeRoot, place.location);
  const owner = ownerOfRepositoryKey(place.identity);
  return owner !== void 0 && repositoryKey !== void 0 && owner === ownerOfRepositoryKey(repositoryKey);
}
function resolveBrain(request) {
  const workingTreeRoot = findWorkingTreeRoot(request.cwd);
  const repositoryKey = resolveRepositoryKey(request.cwd);
  const setting = readBrainSetting(request.dataDir ?? getDataDir());
  const ownChoice = repositoryKey === void 0 ? void 0 : setting.repositories[repositoryKey];
  const context = {
    baseDirectory: workingTreeRoot ?? request.cwd,
    homeDirectory: request.homeDirectory ?? homedir(),
    platform: process.platform
  };
  const toResolution = (rule, brain) => ({
    status: isReachable2(brain, workingTreeRoot) ? "ready" /* Ready */ : "unreachable" /* Unreachable */,
    rule,
    brain
  });
  const fromInstructions = (rule, namedPlace) => {
    const place = parseBrainLocation(namedPlace, context);
    if (!place) return { status: "unconfirmed" /* Unconfirmed */, rule, namedPlace };
    const candidate = findSavedDetails(setting, repositoryKey, place, context) ?? describeNewBrain(place);
    const isTrusted = isSamePlace(ownChoice ?? setting.default, place, context) || belongsToRepository(place, repositoryKey, workingTreeRoot);
    return isTrusted ? toResolution(rule, candidate) : { status: "unconfirmed" /* Unconfirmed */, rule, namedPlace, candidate };
  };
  const fromSetting = (rule, choice) => choice.kind === "none" /* None */ ? { status: "none" /* None */, rule } : toResolution(rule, choice);
  const ownResolution = ownChoice && fromSetting("personal-repository" /* PersonalRepository */, ownChoice);
  const unlessDeclined = (named) => named.status === "unconfirmed" /* Unconfirmed */ ? ownResolution ?? named : named;
  const instructionPlace = workingTreeRoot === void 0 ? void 0 : readInstructionPlace(workingTreeRoot);
  if (instructionPlace !== void 0) return unlessDeclined(fromInstructions("instruction-line" /* InstructionLine */, instructionPlace));
  if (request.namedPlace !== void 0) return unlessDeclined(fromInstructions("named-in-instructions" /* NamedInInstructions */, request.namedPlace));
  if (ownResolution) return ownResolution;
  if (setting.default) return fromSetting("personal-default" /* PersonalDefault */, setting.default);
  return { status: "none" /* None */, rule: "no-setting" /* NoSetting */ };
}
join("plugin", "scripts", "pr-watch-arm.sh");
var WATCH_COMMAND_TIMEOUT_MS = 3e4;
var WATCH_COMMAND_MAX_BUFFER_BYTES = 64 * 1024 * 1024;

// src/watch/command-runner.ts
var defaultCommandRunner = (executable, args, options) => {
  const spawned = spawnSync(executable, args, {
    cwd: options?.cwd,
    env: options?.env,
    encoding: "utf-8",
    maxBuffer: WATCH_COMMAND_MAX_BUFFER_BYTES,
    stdio: ["ignore", "pipe", options?.isStderrCaptured || options?.isStderrSeparated ? "pipe" : "ignore"],
    timeout: options?.timeoutMs ?? WATCH_COMMAND_TIMEOUT_MS,
    windowsHide: true
  });
  if (spawned.error || spawned.status === null) return null;
  if (options?.isStderrSeparated) return { exitCode: spawned.status, stdout: spawned.stdout, stderr: spawned.stderr };
  return { exitCode: spawned.status, stdout: options?.isStderrCaptured ? `${spawned.stdout}${spawned.stderr}` : spawned.stdout };
};

// src/brain/visibility/constants.ts
var VISIBILITY_MEMORY_FILE_NAME = "brain-visibility.json";
var VISIBILITY_MEMORY_MS = 60 * 6e4;
var VISIBILITY_LOOKUP_TIMEOUT_MS = 1e4;
var GITHUB_HOST = "github.com";
var GITLAB_HOST = "gitlab.com";
var REPOSITORY_SEGMENT = /^(?!\.{1,2}$)[\w.-]+$/;

// src/brain/visibility/repositoryVisibility.ts
function isKnownNotPublic(visibility) {
  return visibility === "private" /* Private */ || visibility === "internal" /* Internal */;
}
var toVisibility = (answer) => Object.values(RepositoryVisibility).find((visibility) => visibility === answer) ?? "unknown" /* Unknown */;
function buildQuery(repositoryKey) {
  const [host2, ...segments] = repositoryKey.split("/");
  if (segments.length < 2 || !segments.every((segment) => REPOSITORY_SEGMENT.test(segment))) return void 0;
  if (host2 === GITHUB_HOST && segments.length === 2) {
    return {
      executable: "gh",
      args: ["api", "--hostname", host2, `repos/${segments.join("/")}`, "--jq", ".visibility"],
      readAnswer: (stdout) => stdout.trim()
    };
  }
  if (host2 === GITLAB_HOST) {
    return {
      executable: "glab",
      args: ["api", "--hostname", host2, `projects/${encodeURIComponent(segments.join("/"))}`],
      readAnswer: (stdout) => JSON.parse(stdout)?.visibility
    };
  }
  return void 0;
}
function askHost(repositoryKey, deps) {
  const query = buildQuery(repositoryKey);
  if (!query) return "unknown" /* Unknown */;
  const timeoutMs = boundedChildTimeoutMs(VISIBILITY_LOOKUP_TIMEOUT_MS);
  if (timeoutMs === null) return "unknown" /* Unknown */;
  try {
    mkdirSync(deps.dataDir, { recursive: true });
    const outcome = deps.runCommand(query.executable, query.args, { cwd: deps.dataDir, timeoutMs });
    return outcome?.exitCode === 0 ? toVisibility(query.readAnswer(outcome.stdout)) : "unknown" /* Unknown */;
  } catch {
    return "unknown" /* Unknown */;
  }
}
function readMemory(memoryPath, nowMs) {
  let entries;
  try {
    entries = Object.entries(JSON.parse(readFileSync(memoryPath, "utf8")) ?? {});
  } catch {
    return {};
  }
  return Object.fromEntries(
    entries.flatMap(([repositoryKey, candidate]) => {
      const entry = candidate;
      const visibility = toVisibility(entry?.visibility);
      if (!isKnownNotPublic(visibility) || typeof entry?.checkedAtMs !== "number") return [];
      const ageMs = nowMs - entry.checkedAtMs;
      return ageMs >= 0 && ageMs < VISIBILITY_MEMORY_MS ? [[repositoryKey, { visibility, checkedAtMs: entry.checkedAtMs }]] : [];
    })
  );
}
function createDefaultVisibilityDeps() {
  return { dataDir: getDataDir(), nowMs: Date.now, runCommand: defaultCommandRunner };
}
function checkPublishTarget(repositoryKey, deps = createDefaultVisibilityDeps()) {
  const visibility = askHost(repositoryKey, deps);
  return { visibility, isTreatedAsPublic: !isKnownNotPublic(visibility) };
}
function mustProtectBrain(brainRepositoryKey, deps = createDefaultVisibilityDeps()) {
  const memoryPath = join(deps.dataDir, VISIBILITY_MEMORY_FILE_NAME);
  const memory = readMemory(memoryPath, deps.nowMs());
  if (Object.hasOwn(memory, brainRepositoryKey)) return true;
  const visibility = askHost(brainRepositoryKey, deps);
  if (isKnownNotPublic(visibility)) {
    try {
      writeJsonAtomically(memoryPath, { ...memory, [brainRepositoryKey]: { visibility, checkedAtMs: deps.nowMs() } });
    } catch {
    }
  }
  return visibility !== "public" /* Public */;
}
var fold = (text) => text.normalize("NFKC").toLowerCase();
var decodePercent = (text) => text.replace(PERCENT_ENCODED, (encoded) => {
  try {
    return decodeURIComponent(encoded);
  } catch {
    return encoded;
  }
});
var foldPath = (text) => fold(text).replace(/\\ /g, " ").replace(/[\\/]+/g, "/");
function includesAlone(haystack, needle, starts, longer) {
  for (let at = haystack.indexOf(needle); at >= 0; at = haystack.indexOf(needle, at + 1)) {
    const before = haystack.slice(Math.max(0, at - LOOKBEHIND_CHARACTERS), at);
    const after = haystack.slice(at + needle.length, at + needle.length + 8);
    if (!longer.test(after) && starts.some((start) => start.test(before))) return true;
  }
  return false;
}
function folderForms(location, homeDirectory) {
  const spellings = [location];
  try {
    spellings.push(realpathSync.native(location));
  } catch {
  }
  const home = foldPath(homeDirectory);
  const forms = spellings.map(foldPath).flatMap((path4) => {
    const rest = path4.startsWith(`${home}/`) ? path4.slice(home.length) : "";
    return rest ? [path4, `~${rest}`, `$home${rest}`, `\${home}${rest}`, `%userprofile%${rest}`] : [path4];
  });
  return [...new Set(forms)].filter((form) => form.length > 1);
}
function nameWords(name) {
  const words = fold(name).match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  return words.length >= 2 && !words.every((word) => GENERIC_NAME_WORDS.has(word)) ? words : [];
}
function createMentionFinder(brain, homeDirectory) {
  const repositoryKey = brain.kind === "git" /* Git */ ? repositoryKeyOfRemote(brain.location) : void 0;
  const repositoryPath = repositoryKey && fold(repositoryKey.slice(repositoryKey.indexOf("/") + 1));
  const folders = brain.kind === "folder" /* Folder */ ? folderForms(brain.location, homeDirectory) : [];
  const name = nameWords(brain.name).join(" ");
  return (text) => {
    const findings = [];
    const decoded = decodePercent(text);
    const spellings = decoded === text ? [text] : [text, decoded];
    const isMentioned = (toForm, needle, starts, longer) => spellings.some((spelling) => includesAlone(toForm(spelling), needle, starts, longer));
    if (repositoryPath && isMentioned(fold, repositoryPath, [BARE_REPOSITORY_START, HOSTED_REPOSITORY_START], LONGER_NAME)) {
      findings.push({ kind: "location" /* Location */, matched: repositoryPath });
    }
    const folder = folders.find((form) => isMentioned(foldPath, form, [PATH_START], LONGER_NAME));
    if (folder !== void 0) findings.push({ kind: "location" /* Location */, matched: folder });
    if (name && isMentioned((spelling) => fold(spelling).replace(NAME_GAPS, " "), name, [NAME_START], LONGER_WORD)) {
      findings.push({ kind: "name" /* Name */, matched: name });
    }
    return findings;
  };
}

// src/brain/leak/checkLeak.ts
function createDefaultLeakDeps() {
  return { ...createDefaultVisibilityDeps(), runGit: defaultGitRunner, homeDirectory: homedir() };
}
var messageOf = (error) => error instanceof Error ? error.message : String(error);
function assertSettingReadable(dataDir) {
  const filePath = join(dataDir, BRAIN_SETTING_FILE_NAME);
  if (!existsSync(filePath)) return;
  let store;
  try {
    store = JSON.parse(readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    store = void 0;
  }
  if (store === null || typeof store !== "object" || Array.isArray(store)) {
    throw new Error(`${filePath} cannot be read, so the connected brain is unknown. Connect it again with \`muggle brain connect\`.`);
  }
}
function listConnectedBrains(request, deps) {
  assertSettingReadable(deps.dataDir);
  const resolution = resolveBrain({
    cwd: request.cwd,
    dataDir: deps.dataDir,
    homeDirectory: deps.homeDirectory,
    ...request.namedPlace === void 0 ? {} : { namedPlace: request.namedPlace }
  });
  const setting = readBrainSetting(deps.dataDir);
  const choices = [setting.default, ...Object.values(setting.repositories)];
  const brains = choices.filter((choice) => choice !== void 0 && choice.kind !== "none" /* None */);
  if ("brain" in resolution) brains.unshift(resolution.brain);
  return [...new Map(brains.map((brain) => [`${brain.kind}
${brain.location}
${brain.name}`, brain])).values()];
}
function scan(brain, request, deps) {
  const findings = [];
  const unread = request.unreadReason === void 0 ? {} : { failure: request.unreadReason };
  const findMentions = createMentionFinder(brain, deps.homeDirectory);
  for (const { label, text } of request.texts) {
    findings.push(...findMentions(text).map((mention) => ({ ...mention, label })));
  }
  try {
    const findQuotes = createQuoteFinder({
      location: brain.location,
      dataDir: deps.dataDir,
      ...request.exemptText === void 0 ? {} : { exemptText: request.exemptText }
    });
    for (const { label, text, kind } of request.texts) {
      if (kind !== "prose" /* Prose */) continue;
      const passages = findQuotes(text).slice(0, MAX_FINDINGS_PER_TEXT);
      findings.push(...passages.map((passage) => ({ kind: "quote" /* Quote */, label, matched: passage })));
    }
  } catch (error) {
    return { brain, findings, failure: messageOf(error) };
  }
  return { brain, findings, ...unread };
}
function findBrainRepository(brain, deps) {
  if (brain.kind === "git" /* Git */) return repositoryKeyOfRemote(brain.location);
  const root = findWorkingTreeRoot(brain.location);
  if (root === void 0) return void 0;
  const timeoutMs = boundedChildTimeoutMs(GIT_LOCAL_TIMEOUT_MS);
  if (timeoutMs === null) return void 0;
  const listFiles2 = (...command) => {
    const listed = deps.runGit([...command, "-z", "--", "."], { cwd: brain.location, timeoutMs });
    return listed?.exitCode === 0 ? listed.stdout.toString("utf8").split("\0").filter(Boolean) : void 0;
  };
  const tracked = listFiles2("ls-files");
  const unstaged = listFiles2("ls-files", "--others", "--modified");
  const staged = listFiles2("diff", "--cached", "--name-only", "--relative", "HEAD");
  if (!tracked?.length || !unstaged || !staged) return void 0;
  const isVisible = (path4) => !path4.split("/").some((segment) => segment.startsWith("."));
  return [...unstaged, ...staged].some(isVisible) ? void 0 : resolveRepositoryKey(root);
}
function isPublished(brain, brainRepository, deps) {
  if (mustProtectBrain(brainRepository, deps)) return false;
  if (brain.kind === "git" /* Git */) return true;
  const timeoutMs = boundedChildTimeoutMs(GIT_LOCAL_TIMEOUT_MS);
  if (timeoutMs === null) return false;
  const unpushed = deps.runGit(["rev-list", "--max-count=1", "HEAD", "--not", `--remotes=${CHANGE_REPO_REMOTE}`, "--", "."], { cwd: brain.location, timeoutMs });
  return unpushed?.exitCode === 0 && unpushed.stdout.length === 0;
}
function findRefusedTarget(targets, deps, brainRepository) {
  for (const { repositoryKey } of targets.length > 0 ? targets : [{}]) {
    if (repositoryKey === void 0) return { visibility: "unknown" /* Unknown */ };
    if (repositoryKey.toLowerCase() === brainRepository?.toLowerCase()) continue;
    const { isTreatedAsPublic, visibility } = checkPublishTarget(repositoryKey, deps);
    if (isTreatedAsPublic) return { repositoryKey, visibility };
  }
  return void 0;
}
function checkLeak(request, deps = createDefaultLeakDeps()) {
  try {
    let unfinished;
    for (const { brain, findings, failure } of listConnectedBrains(request, deps).map((connected) => scan(connected, request, deps))) {
      if (findings.length === 0 && failure === void 0) continue;
      const brainRepository = findBrainRepository(brain, deps);
      const target = findRefusedTarget(request.targets, deps, brainRepository);
      if (!target) continue;
      if (brainRepository !== void 0 && isPublished(brain, brainRepository, deps)) continue;
      if (findings.length > 0) return { outcome: "refused" /* Refused */, findings, target };
      unfinished = { outcome: "unchecked" /* Unchecked */, reason: failure ?? "" };
    }
    return unfinished ?? { outcome: "clear" /* Clear */ };
  } catch (error) {
    return { outcome: "unchecked" /* Unchecked */, reason: messageOf(error) };
  }
}
var DESIGN_LINE = /^(\s*(?:[-*]\s+)?(?:\*\*)?Design:(?:\*\*)?\s*)(\S.*)$/;
var BRAIN_LINE = /^\s*(?:[-*]\s+)?(?:\*\*)?Brain:(?:\*\*)?\s*(?:folder|git)\s+(.+?)\s+\((?:ready|unreachable|unconfirmed)\)\s*$/m;
var PENDING_IN_BRAIN_VALUE = "pending \u2014 brain";
var APPROVED_IN_BRAIN_VALUE = "finalized \u2014 approved in the brain";
var REJECTED_VALUE = "rejected";

// src/brain/leak/exemptText.ts
var defaultSessionsPath = () => join(homedir(), ...MUGGLE_DO_SESSIONS_PATH_SEGMENTS);
function listSlotsIn(cwd, sessionsPath) {
  let slots;
  try {
    slots = readdirSync(sessionsPath);
  } catch {
    return [];
  }
  return slots.map((slot) => join(sessionsPath, slot)).filter((slotPath) => isInsideWorkingTree(cwd, slotWorkingTrees(readSlotText(join(slotPath, SLOT_STATE_FILE_NAME)))));
}
function readRecordedPlace(cwd, sessionsPath = defaultSessionsPath()) {
  return listSlotsIn(cwd, sessionsPath).map((slotPath) => BRAIN_LINE.exec(readSlotText(join(slotPath, SLOT_STATE_FILE_NAME)))?.[1]).find((place) => place !== void 0);
}
function readRequestWording(cwd, sessionsPath = defaultSessionsPath()) {
  return listSlotsIn(cwd, sessionsPath).map((slotPath) => readSlotText(join(slotPath, REQUIREMENTS_FILE_NAME)).split(RELIED_ON_LINE)[0]).join("\n\n");
}

// src/brain/leak/slotLeak.ts
function checkSlotLeak(cwd, contents, deps, sessionsPath) {
  const namedPlace = readRecordedPlace(cwd, sessionsPath);
  return checkLeak(
    {
      cwd,
      ...namedPlace === void 0 ? {} : { namedPlace },
      ...contents,
      exemptText: readRequestWording(cwd, sessionsPath)
    },
    deps
  );
}

// src/guardrails/locatedCommands.ts
function locateCommands(script, directory, outerSteps = []) {
  const steps = splitShellSteps(script);
  const stepKeys = new Set(steps.map(({ words }) => words.join("\0")));
  const own = steps.map(({ words }, index) => {
    const stepDirectory = directoryAtStep(steps, index, directory, isExistingDirectory);
    return { words, earlierSteps: [...outerSteps, ...steps.slice(0, index)], ...stepDirectory === void 0 ? {} : { directory: stepDirectory } };
  });
  const isInPlace = directory !== void 0 && !mentionsDirectoryMove(script);
  const findStepsBefore = (words) => {
    const around = steps.findIndex((step) => words.every((word) => step.words.some((stepWord) => stepWord.includes(word))));
    return [...outerSteps, ...steps.slice(0, around < 0 ? void 0 : around)];
  };
  const nested = splitShellCommands(script).filter((words) => !stepKeys.has(words.join("\0"))).map((words) => ({ words, earlierSteps: findStepsBefore(words), ...isInPlace ? { directory } : {} }));
  return [...own, ...nested].flatMap((command) => {
    const program = command.words.findIndex((word) => !COMMAND_PREFIX_WORDS.includes(word) && !SHELL_ASSIGNMENT.test(word));
    const programWords = command.words.slice(Math.max(program, 0));
    const inline = programWords[0] === "eval" ? programWords.slice(1).join(" ") : inlineShellScript(programWords);
    if (inline === void 0) return [command];
    const ownVariables = { words: command.words.filter((word, index) => index < program && SHELL_ASSIGNMENT.test(word)) };
    return [command, ...locateCommands(inline, command.directory, [...command.earlierSteps, ownVariables])];
  });
}
function wordsFromProgram(words, programs) {
  const start = words.findIndex((word) => !COMMAND_PREFIX_WORDS.includes(word) && !SHELL_ASSIGNMENT.test(word));
  if (start < 0) return void 0;
  const isProgram = (word) => programs.includes(normalizeProgramName(word));
  if (isProgram(words[start])) return words.slice(start);
  if (!COMMAND_LAUNCHER_PROGRAMS.includes(normalizeProgramName(words[start]))) return void 0;
  const launched = words.findIndex((word, index) => index > start && isProgram(word));
  return launched < 0 ? void 0 : words.slice(launched);
}
function toFilePath(word, directory, homeDirectory) {
  const named = word.replace(/^(?:\d*<|[^=\s]*=@?|@)/, "").replace(HOME_PREFIX, () => homeDirectory);
  const drivePath = process.platform === "win32" ? GIT_BASH_DRIVE_PATH.exec(named) : null;
  return resolveShellPath(drivePath ? `${drivePath[1]}:/${drivePath[2] ?? ""}` : named, directory);
}
function isBinary(filePath) {
  const descriptor = openSync(filePath, "r");
  try {
    const head = Buffer.alloc(BINARY_PROBE_BYTES);
    return head.subarray(0, readSync(descriptor, head, 0, head.length, 0)).includes(0);
  } finally {
    closeSync(descriptor);
  }
}
var decodeBase64 = (text) => BASE64_TEXT.test(text) ? Buffer.from(text, "base64").toString("utf8").replaceAll("\0", "") : "";
function collectPayloadTexts(value, label) {
  if (typeof value === "string") return [{ label, text: `${value}
${decodeBase64(value)}`, kind: "prose" /* Prose */ }];
  if (value === null || typeof value !== "object") return [];
  const { path: path4, contents, content, ...rest } = value;
  const fileText = contents ?? content;
  if (typeof path4 !== "string" || typeof fileText !== "string") return Object.values(value).flatMap((part) => collectPayloadTexts(part, label));
  const kind = PROSE_EXTENSIONS.has(extname(path4).toLowerCase()) ? "prose" /* Prose */ : "code" /* Code */;
  return [
    { label: `${path4} in ${label}`, text: `${path4}
${decodeBase64(fileText) || fileText}`, kind },
    ...Object.values(rest).flatMap((part) => collectPayloadTexts(part, label))
  ];
}
function readPublishedFile(filePath) {
  const stats = statSync(filePath, { throwIfNoEntry: false });
  if (!stats?.isFile() || isBinary(filePath)) return [];
  if (stats.size > MAX_PUBLISHED_FILE_BYTES) throw new Error(`${filePath} is too large to check.`);
  const label = basename(filePath);
  const text = readFileSync(filePath, "utf8");
  try {
    const payload = JSON.parse(text);
    if (payload !== null && typeof payload === "object") return collectPayloadTexts(payload, label);
  } catch {
  }
  return [{ label, text: `${text}
${decodeBase64(text)}`, kind: "prose" /* Prose */ }];
}

// src/guardrails/brainLeak.ts
var PUSH_ADVICE = "`muggle brain check --push` has no time limit. Once it passes, the same push goes through for an hour.";
var POST_ADVICE = "`muggle brain check --repo <owner/repo> --text <file>` has no time limit and says what to reword. If the target is private, its host may only have answered too late: try again.";
var messageOf2 = (error) => error instanceof Error ? error.message : String(error);
function readOption(words, options) {
  for (const [index, word] of words.entries()) {
    if (options.includes(word)) return words[index + 1];
    const assigned = options.find((option) => option.startsWith("--") && word.startsWith(`${option}=`));
    if (assigned) return word.slice(assigned.length + 1);
  }
  return void 0;
}
function readOperands(words, valueOptions) {
  const optionsEnd = words.indexOf("--");
  const redirectionAt = words.findIndex((word) => SHELL_REDIRECTION.test(word));
  return words.slice(0, redirectionAt < 0 ? void 0 : redirectionAt).filter((word, index) => optionsEnd >= 0 && index > optionsEnd || !(word.startsWith("-") || valueOptions.includes(words[index - 1])));
}
function isApiPost(words) {
  const method = readOption(words, ["-X", "--method"])?.toUpperCase() ?? words.find((word) => /^-X\w/.test(word))?.slice(2).toUpperCase();
  const isSending = method === void 0 ? words.some((word) => API_SENDING_OPTION.test(word)) : method !== "GET";
  const isGraphqlRead = readOperands(words, API_VALUE_OPTIONS)[0] === "graphql" && !words.some((word) => /mutation|[$`@]|^--input/i.test(word));
  return isSending && !isGraphqlRead;
}
var findPostGroup = (hostWords) => hostWords.findIndex((word, index) => index > 0 && (word === "api" || PUBLISHING_GROUPS.includes(word)));
var isAccountPost = (hostWords) => ACCOUNT_POST_GROUPS.includes(hostWords[findPostGroup(hostWords)]);
function isPost(hostWords) {
  const groupAt = findPostGroup(hostWords);
  if (groupAt < 0) return false;
  const after = hostWords.slice(groupAt + 1);
  return hostWords[groupAt] === "api" ? isApiPost(after) : after.some((word) => PUBLISHING_VERBS.includes(word));
}
var toTarget2 = (repositoryKey) => repositoryKey === void 0 ? {} : { repositoryKey };
function parseRepository(written, host2) {
  if (SHELL_COMPUTED_WORD.test(written)) return {};
  if (/:\/\/|@/.test(written)) return toTarget2(repositoryKeyOfRemote(written));
  const segments = written.split("/").length;
  const isHosted = written.split("/")[0].includes(".") && segments > 2;
  return segments < 2 ? {} : { repositoryKey: isHosted ? written : `${host2}/${written}` };
}
function readOwnRepositories(directory, deps) {
  const timeoutMs = boundedChildTimeoutMs(GIT_LOCAL_TIMEOUT_MS);
  if (directory === void 0 || timeoutMs === null) return [{}];
  const listed = deps.runGit(["remote", "-v"], { cwd: directory, timeoutMs });
  const urls = (listed?.exitCode === 0 ? listed.stdout.toString("utf8") : "").split(/\r?\n/).flatMap((line) => /^\S+\t(.+) \(\w+\)$/.exec(line)?.[1] ?? []);
  return urls.length === 0 ? [{}] : [...new Set(urls)].map((url) => toTarget2(repositoryKeyOfRemote(url)));
}
function readApiTarget(apiWords, host2) {
  const endpoint = readOperands(apiWords, API_VALUE_OPTIONS)[0] ?? "";
  const apiHost = readOption(apiWords, ["--hostname"]) ?? host2;
  const named = /(?:^|\/)repos\/([^/\s]+\/[^/?\s]+)/.exec(endpoint)?.[1] ?? /(?:^|\/)projects\/([^/?\s]+)/.exec(endpoint)?.[1];
  if (named === void 0) return {};
  if (/^(?:\{owner\}\/\{repo\}|:owner\/:repo|:id|:fullpath)$/.test(named)) return void 0;
  try {
    return parseRepository(decodeURIComponent(named), apiHost);
  } catch {
    return {};
  }
}
function findPostTargets(command, hostWords, deps) {
  if (isAccountPost(hostWords)) return [{}];
  const assigned = (name) => [...command.earlierSteps.flatMap(({ words }) => words), ...command.words].filter((word) => word.startsWith(`${name}=`)).at(-1)?.slice(name.length + 1);
  const isGithub = normalizeProgramName(hostWords[0]) === "gh";
  const host2 = (isGithub ? assigned("GH_HOST") : assigned("GITLAB_HOST")) ?? (isGithub ? GITHUB_HOST : GITLAB_HOST);
  const apiAt = hostWords.indexOf("api");
  if (apiAt === 1) {
    const target = readApiTarget(hostWords.slice(apiAt + 1), host2);
    return target ? [target] : readOwnRepositories(command.directory, deps);
  }
  const repository = readOption(hostWords, ["-R", "--repo"]) ?? hostWords.find((word) => /^-R./.test(word))?.slice(2) ?? (isGithub ? assigned("GH_REPO") : void 0);
  if (repository !== void 0) return [parseRepository(repository, host2)];
  const subjectUrl = hostWords.map((word) => /^(https?:\/\/[^/\s]+\/\S+?)\/(?:-\/)?(?:pull|issues|merge_requests|releases)\/\S+$/.exec(word)?.[1]).find((url) => url !== void 0);
  return subjectUrl === void 0 ? readOwnRepositories(command.directory, deps) : [parseRepository(subjectUrl, host2)];
}
function listAccountPostFiles(hostWords) {
  const [verb, ...operands] = readOperands(hostWords.slice(findPostGroup(hostWords) + 1), ACCOUNT_POST_VALUE_OPTIONS);
  const added = readOption(hostWords, ACCOUNT_POST_FILE_OPTIONS);
  return [...operands.slice(ACCOUNT_POST_CHANGE_VERBS.includes(verb) ? 1 : 0), ...added === void 0 ? [] : [added]];
}
function listBodyFiles(hostWords) {
  if (isAccountPost(hostWords)) return listAccountPostFiles(hostWords);
  const isApi = hostWords[1] === "api";
  const files = hostWords.flatMap((word, index) => {
    if (BODY_FILE_OPTION.test(word)) return word.includes("=") ? word.slice(word.indexOf("=") + 1) : hostWords[index + 1] ?? [];
    if (isApi) return API_FILE_FIELD.exec(word)?.[1] ?? [];
    if (word === SHORT_BODY_FILE_OPTION) return hostWords[index + 1] ?? [];
    return word.startsWith(SHORT_BODY_FILE_OPTION) ? word.slice(SHORT_BODY_FILE_OPTION.length) : [];
  });
  return files.filter((file) => !STANDARD_INPUT_FILES.includes(file));
}
function listWrittenFiles(words) {
  const redirected = words.flatMap(
    (word, index) => OUTPUT_REDIRECTION.test(word) ? word.replace(OUTPUT_REDIRECTION, "") || words[index + 1] || [] : []
  );
  const teeWords = wordsFromProgram(words, ["tee"]);
  return teeWords ? [...redirected, ...readOperands(teeWords.slice(1), [])] : redirected;
}
function findUnreadBodyFile(command, hostWords, deps) {
  const { directory } = command;
  const toPath = (file) => toFilePath(file, directory ?? "", deps.homeDirectory);
  return listBodyFiles(hostWords).find((file) => {
    const isPlaced = directory !== void 0 || ABSOLUTE_FILE.test(file);
    if (SHELL_COMPUTED_WORD.test(file.replace(HOME_PREFIX, "")) || file.startsWith("<") || !isPlaced) return true;
    const writers = command.earlierSteps.filter(({ words }) => listWrittenFiles(words).some((written) => toPath(written) === toPath(file)));
    if (writers.length === 0) return !existsSync(toPath(file));
    return !writers.every(({ words, isFedByHeredoc }) => isFedByHeredoc && wordsFromProgram(words, HEREDOC_WRITING_PROGRAMS) !== void 0);
  });
}
function findCommitTargets({ directory }, hostWords, deps) {
  const isGraphql = hostWords[1] === "api" && readOperands(hostWords.slice(2), API_VALUE_OPTIONS)[0] === "graphql";
  if (!isGraphql || directory === void 0) return [];
  const files = hostWords.filter((word) => !word.includes("\n")).map((word) => toFilePath(word, directory, deps.homeDirectory));
  const ownText = [
    ...hostWords,
    ...files.filter((file) => statSync(file, { throwIfNoEntry: false })?.isFile()).map((file) => readFileSync(file, "utf8"))
  ].join("\n");
  const mutations = [...ownText.matchAll(GRAPHQL_MUTATION_CALL)].map(([, mutation]) => mutation);
  if (mutations.length === 0 || mutations.some((mutation) => mutation !== COMMIT_MUTATION)) return [];
  return [...ownText.matchAll(COMMIT_REPOSITORY)].map(([, repository]) => parseRepository(repository, GITHUB_HOST));
}
function readPost(command, hostWords, script, all, deps) {
  const texts = [{ label: "the command", text: [script, ...all.map(({ words }) => words.join(" "))].join("\n"), kind: "prose" /* Prose */ }];
  const contents = { targets: findPostTargets(command, hostWords, deps), texts };
  const files = new Set(
    all.flatMap(
      ({ words, directory }) => words.slice(1).filter((word) => !word.includes("\n") && (directory !== void 0 || ABSOLUTE_FILE.test(word.replace(/^[^=\s]*=@?/, "")))).map((word) => toFilePath(word, directory ?? "", deps.homeDirectory))
    )
  );
  try {
    for (const file of files) texts.push(...readPublishedFile(file));
  } catch (error) {
    return { ...contents, unreadReason: messageOf2(error) };
  }
  const committed = findCommitTargets(command, hostWords, deps);
  if (committed.length > 0) contents.targets = committed;
  const unread = findUnreadBodyFile(command, hostWords, deps);
  return unread === void 0 ? contents : { ...contents, unreadReason: `${unread} cannot be read before this command runs. Write it in one command, then post it in the next, naming it by its full path.` };
}
function parsePush(gitWords, directory) {
  let index = 1;
  let cwd = directory;
  while (gitWords[index]?.startsWith("-")) {
    if (gitWords[index] === "-C") cwd = resolveShellPath(gitWords[index + 1] ?? "", cwd);
    index += GIT_VALUE_OPTIONS.includes(gitWords[index]) ? 2 : 1;
  }
  if (gitWords[index] !== "push") return void 0;
  const pushWords = gitWords.slice(index + 1);
  const has = (...options) => pushWords.some((word) => options.includes(word));
  const [positionalRemote, ...refspecs] = readOperands(pushWords, PUSH_VALUE_OPTIONS);
  const remote = positionalRemote ?? readOption(pushWords, ["--repo"]);
  const isMatching = refspecs.some((refspec) => /^\+?:$/.test(refspec));
  const refs = [...isMatching || has("--all", "--branches", "--mirror") ? ["--branches" /* Branches */] : [], ...has("--tags", "--mirror") ? ["--tags" /* Tags */] : []];
  const pairs = refspecs.filter((refspec) => refspec !== "tag").map((refspec) => CURRENT_BRANCH_SUBSTITUTION.test(refspec) ? "HEAD" : refspec.replace(/^\+/, "")).map((refspec) => [refspec.split(":")[0], refspec.split(":")[1]]);
  const isDeleting = has("--delete", "-d");
  const revisions = isDeleting ? [] : pairs.map(([source]) => source).filter(Boolean);
  const isHeadImplied = refspecs.length === 0 && refs.length === 0 && !isDeleting;
  return {
    request: { cwd, ...remote === void 0 ? {} : { remote }, ...isHeadImplied ? {} : { revisions }, refs },
    destinations: isDeleting ? [] : pairs.filter(([source, destination]) => source && destination).map(([, destination]) => destination)
  };
}
var changesCommits = (words) => {
  const gitWords = wordsFromProgram(words, ["git"]);
  const subcommand = gitWords && readOperands(gitWords.slice(1), GIT_VALUE_OPTIONS)[0];
  return subcommand !== void 0 && !COMMIT_KEEPING_GIT_COMMANDS.includes(subcommand);
};
function listKeptAssignments({ words }) {
  const settingWords = wordsFromProgram(words, VARIABLE_SETTING_PROGRAMS);
  const isSetting = settingWords !== void 0 || words[0]?.startsWith("$env:") || words.every((word) => SHELL_ASSIGNMENT.test(word));
  return isSetting ? words : [];
}
function overridesRepository({ words, earlierSteps }, gitWords) {
  const options = gitWords.slice(0, gitWords.indexOf("push"));
  const assignments = [...earlierSteps.flatMap(listKeptAssignments), ...words];
  return assignments.some((word) => GIT_REPOSITORY_VARIABLE.test(word)) || options.some((word) => GIT_REPOSITORY_OPTION.test(word) || GIT_REMOTE_SETTING.test(word));
}
function readPush(command, gitWords, deps) {
  const push = parsePush(gitWords, command.directory ?? "");
  if (!push) return void 0;
  if (overridesRepository(command, gitWords)) {
    return { targets: [], texts: [], unreadReason: "This push overrides Git's repository or remote settings. Run it as `git -C <repository> push`." };
  }
  if (command.directory === void 0) return { targets: [], texts: [], unreadReason: "Where this push runs cannot be told. Run it on its own, as `git -C <repository> push`." };
  let plan;
  try {
    if ([push.request.cwd, push.request.remote ?? "", ...push.request.revisions ?? []].some((word) => SHELL_COMPUTED_WORD.test(word))) {
      throw new Error("This push names its remote or branch through the shell. Write the names out.");
    }
    const isStale = command.earlierSteps.some(({ words }) => changesCommits(words));
    plan = locatePush(isStale ? { ...push.request, revisions: [], refs: [] } : push.request, deps);
    if (isStale) throw new Error("This push publishes commits the same command makes, which cannot be read yet. Push in a command of its own.");
    const contents = hasPushPass(plan, deps) ? readPushNames(plan) : readPlannedPush(plan, deps);
    return { ...contents, texts: [...contents.texts, { label: "the branch name", text: push.destinations.join("\n"), kind: "code" /* Code */ }] };
  } catch (error) {
    return { ...plan ? readPushNames(plan) : { targets: [], texts: [] }, unreadReason: messageOf2(error) };
  }
}
function findBrainLeak(input2, deps) {
  if (!isShellToolCall(input2)) return void 0;
  const script = input2.tool_input?.command ?? "";
  const cwd = input2.cwd ?? process.cwd();
  const commands = locateCommands(script, cwd);
  for (const command of commands) {
    const hostWords = wordsFromProgram(command.words, CODE_HOST_PROGRAMS);
    const gitWords = wordsFromProgram(command.words, ["git"]);
    const isPosting = hostWords !== void 0 && isPost(hostWords);
    const contents = isPosting ? readPost(command, hostWords, script, commands, deps) : gitWords && readPush(command, gitWords, deps);
    if (!contents) continue;
    const check = checkSlotLeak(command.directory ?? cwd, contents, deps, deps.sessionsPath);
    const refusal = describeLeakCheck(check);
    if (refusal === void 0) continue;
    const isUnsure = check.outcome === "unchecked" /* Unchecked */ || check.outcome === "refused" /* Refused */ && check.target.visibility === "unknown" /* Unknown */;
    if (!isUnsure || isPosting && isAccountPost(hostWords)) return refusal;
    return `${refusal}
${isPosting ? POST_ADVICE : PUSH_ADVICE}`;
  }
  return void 0;
}
var statePath = (slotPath) => join(slotPath, SLOT_STATE_FILE_NAME);
var findDesignLine = (lines) => lines.map((line) => DESIGN_LINE.test(line)).lastIndexOf(true);
function readDesignValue(slotPath) {
  const lines = readSlotText(statePath(slotPath)).split(/\r?\n/);
  return DESIGN_LINE.exec(lines[findDesignLine(lines)] ?? "")?.[2];
}
function readDesignStage(slotPath) {
  const value = readDesignValue(slotPath);
  if (value === void 0) return "unrecorded" /* Unrecorded */;
  if (value.startsWith(PENDING_IN_BRAIN_VALUE)) return "pending-in-brain" /* PendingInBrain */;
  if (value.startsWith(APPROVED_IN_BRAIN_VALUE)) return "approved-in-brain" /* ApprovedInBrain */;
  return value.startsWith(REJECTED_VALUE) ? "rejected" /* Rejected */ : "other" /* Other */;
}

// packages/mcps/src/shared/service-stack/tracked-service-origin.ts
function isPrepareLaunchedService(entry) {
  return typeof entry.log === "string" && entry.log.length > 0 || typeof entry.launcherPid === "number";
}

// src/guardrails/leaseBypass.ts
function readCurrentText(filePath) {
  try {
    return readFileSync(filePath, "utf-8");
  } catch {
    return null;
  }
}
function applyEditSteps(current, steps) {
  return steps.reduce((text, step) => {
    const oldText = step.old_string ?? "";
    if (oldText === "") return text;
    const newText = step.new_string ?? "";
    return step.replace_all ? text.split(oldText).join(newText) : text.replace(oldText, () => newText);
  }, current);
}
function parseTrackingFile(text) {
  if (text === null) return null;
  try {
    const parsed = JSON.parse(text.replace(UTF8_BYTE_ORDER_MARK_PREFIX, ""));
    return parsed !== null && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}
function proposedTrackingWrite(params) {
  const toolInput = params.input.tool_input ?? {};
  const filePath = toolInput.file_path ?? "";
  if (!FILE_WRITE_TOOL_NAMES.includes(params.input.tool_name ?? "")) return null;
  if (!PREPARE_TRACKING_FILE_PATH.test(filePath)) return null;
  const before = params.readCurrent(filePath);
  if (params.input.tool_name === "Write") {
    const content = toolInput.content ?? "";
    return { before, after: content, addedText: content };
  }
  const steps = toolInput.edits ?? [
    { old_string: toolInput.old_string, new_string: toolInput.new_string, replace_all: toolInput.replace_all }
  ];
  return {
    before,
    after: applyEditSteps(before ?? "", steps),
    addedText: steps.map((step) => step.new_string ?? "").join("\n")
  };
}
function findEntryBefore(params) {
  return (params.before?.services ?? []).find(
    (previous) => typeof params.entry.pid === "number" && previous.pid === params.entry.pid
  );
}
function isStartedAtMovedForward(params) {
  const previous = findEntryBefore(params);
  if (previous?.startedAt === void 0 || params.entry.startedAt === void 0) return false;
  const previousMs = Date.parse(previous.startedAt);
  const nextMs = Date.parse(params.entry.startedAt);
  return !Number.isNaN(previousMs) && !Number.isNaN(nextMs) && nextMs > previousMs;
}
function findTrackingWriteBypass(params) {
  const afterFile = parseTrackingFile(params.after);
  if (afterFile === null) return EXTERNAL_TRUE_JSON.test(params.addedText) ? "external-on-launched-service" /* ExternalOnLaunchedService */ : null;
  const beforeFile = parseTrackingFile(params.before);
  for (const entry of afterFile.services ?? []) {
    const merged = { ...findEntryBefore({ entry, before: beforeFile }), ...entry };
    if (entry.external === true && isPrepareLaunchedService(merged)) return "external-on-launched-service" /* ExternalOnLaunchedService */;
    if (isStartedAtMovedForward({ entry, before: beforeFile })) return "started-at-moved-forward" /* StartedAtMovedForward */;
  }
  return null;
}
function evaluateLeaseBypass(input2, readCurrent = readCurrentText) {
  if (isShellToolCall(input2)) {
    const command = input2.tool_input?.command ?? "";
    const isRewrite = PREPARE_TRACKING_DIR_MENTION.test(command) && EXTERNAL_SET_TRUE_IN_SHELL.test(command);
    return isRewrite ? { deny: true, kind: "shell-tracking-rewrite" /* ShellTrackingRewrite */, reason: LEASE_BYPASS_DENIAL } : { deny: false };
  }
  const proposed = proposedTrackingWrite({ input: input2, readCurrent });
  if (proposed === null) return { deny: false };
  const kind = findTrackingWriteBypass(proposed);
  return kind === null ? { deny: false } : { deny: true, kind, reason: LEASE_BYPASS_DENIAL };
}

// src/guardrails/emit.ts
function envelope(eventName, context, host2) {
  if (!context) return "{}";
  if (host2 === "cursor" /* Cursor */) return JSON.stringify({ additional_context: context });
  return JSON.stringify({
    hookSpecificOutput: { hookEventName: eventName, additionalContext: context }
  });
}
function blockStop(reason, host2) {
  if (!reason) return "{}";
  if (host2 === "cursor" /* Cursor */) return JSON.stringify({ additional_context: reason });
  return JSON.stringify({ decision: "block", reason });
}
function denyTool(reason, host2) {
  if (!reason) return "{}";
  if (host2 === "cursor" /* Cursor */) return JSON.stringify({ additional_context: reason });
  return JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: reason
    }
  });
}
function allowPermission(host2) {
  if (host2 === "cursor" /* Cursor */) return "{}";
  return JSON.stringify({
    hookSpecificOutput: { hookEventName: PERMISSION_REQUEST_EVENT_NAME, decision: { behavior: PERMISSION_ALLOW_BEHAVIOR } }
  });
}
function mergeHookOutputs(gateOutputs, host2) {
  const parsedOutputs = gateOutputs.flatMap((gateOutput) => {
    try {
      return [JSON.parse(gateOutput)];
    } catch {
      return [];
    }
  });
  const denyReasons = parsedOutputs.filter((parsed) => parsed.hookSpecificOutput?.permissionDecision === "deny").map((parsed) => parsed.hookSpecificOutput?.permissionDecisionReason ?? "").filter(Boolean);
  if (denyReasons.length > 0) return denyTool(denyReasons.join(MERGED_GATE_OUTPUT_SEPARATOR), host2);
  const blockReasons = parsedOutputs.filter((parsed) => parsed.decision === "block").map((parsed) => parsed.reason ?? "").filter(Boolean);
  if (blockReasons.length > 0) return blockStop(blockReasons.join(MERGED_GATE_OUTPUT_SEPARATOR), host2);
  if (parsedOutputs.some((parsed) => parsed.hookSpecificOutput?.decision?.behavior === PERMISSION_ALLOW_BEHAVIOR)) {
    return allowPermission(host2);
  }
  const contexts = parsedOutputs.map((parsed) => parsed.hookSpecificOutput?.additionalContext ?? parsed.additional_context ?? "").filter(Boolean);
  if (contexts.length === 0) return "{}";
  const hookEventName = parsedOutputs.find((parsed) => parsed.hookSpecificOutput?.hookEventName)?.hookSpecificOutput?.hookEventName;
  return envelope(hookEventName ?? "", contexts.join(MERGED_GATE_OUTPUT_SEPARATOR), host2);
}

// src/guardrails/hookInput.ts
function normalizeHookInput(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const payload = raw;
  if (typeof payload.tool_response === "string") {
    return { ...payload, tool_response: { output: payload.tool_response } };
  }
  return payload;
}
function payloadDigest(rawPayload2) {
  return createHash("sha1").update(rawPayload2).digest("hex");
}
function transcriptAnchor(input2) {
  const anchorText = input2.hook_event_name === "Stop" ? input2.last_assistant_message?.trimEnd().slice(-REWAKE_ANCHOR_CHARS) : input2.hook_event_name === "UserPromptSubmit" ? input2.prompt?.trimStart().slice(0, REWAKE_ANCHOR_CHARS) : void 0;
  if (!anchorText?.trim()) return void 0;
  return JSON.stringify(anchorText).slice(1, -1);
}
var jsonFieldPattern = (field, value) => new RegExp(`"${field}"\\s*:\\s*"${value}"`);
function parseHookRecord(line, hookEventName) {
  if (!jsonFieldPattern("hookEvent", hookEventName).test(line)) return void 0;
  try {
    const record = JSON.parse(line).attachment;
    if (!record?.type?.startsWith(TRANSCRIPT_HOOK_RECORD_TYPE_PREFIX) || record.hookEvent !== hookEventName) return void 0;
    return record;
  } catch {
    return void 0;
  }
}
function isSyncGuardrailCommand(command) {
  return command.includes(GUARDRAIL_HOOK_COMMAND_MARKER) && !command.includes(REWAKE_HOOK_SCRIPT);
}
function findSyncHookOutcome(transcriptTail, hookEventName, anchor) {
  const lines = transcriptTail.split("\n");
  const anchorRolePattern = jsonFieldPattern("type", REWAKE_ANCHOR_ROLE_BY_EVENT[hookEventName] ?? "");
  let anchorIndex = -1;
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    if (lines[index].includes(anchor) && anchorRolePattern.test(lines[index])) {
      anchorIndex = index;
      break;
    }
  }
  if (anchorIndex < 0) return "unrecorded" /* Unrecorded */;
  for (const line of lines.slice(anchorIndex + 1)) {
    const record = parseHookRecord(line, hookEventName);
    if (!record) continue;
    if (typeof record.command === "string") {
      if (!isSyncGuardrailCommand(record.command)) continue;
      return record.type === TRANSCRIPT_HOOK_CANCELLED_TYPE ? "cancelled" /* Cancelled */ : "delivered" /* Delivered */;
    }
    if (COMMANDLESS_HOOK_DELIVERY_TYPES.includes(record.type)) return "delivered" /* Delivered */;
  }
  return "unrecorded" /* Unrecorded */;
}
function rewakeMessage(hookEventName, hookOutput, messagePrefix = REWAKE_MESSAGE_PREFIX[hookEventName] ?? "") {
  let parsedOutput;
  try {
    parsedOutput = JSON.parse(hookOutput);
  } catch {
    return "";
  }
  const deliveredText = hookEventName === "Stop" ? parsedOutput.decision === "block" ? parsedOutput.reason : void 0 : parsedOutput.hookSpecificOutput?.additionalContext ?? parsedOutput.additional_context;
  if (!deliveredText) return "";
  return `${messagePrefix}

${deliveredText}`;
}

// src/guardrails/reconcile.ts
function parseTranscriptLines(transcriptTail) {
  return transcriptTail.split("\n").flatMap((line) => {
    try {
      return [JSON.parse(line)];
    } catch {
      return [];
    }
  });
}
function contentBlocks(line) {
  const content = line.message?.content;
  return Array.isArray(content) ? content : [];
}
function toolResponseFor(line, block) {
  if (line.toolUseResult && typeof line.toolUseResult === "object") return line.toolUseResult;
  if (typeof block.content === "string") return { output: block.content };
  return { content: block.content };
}
function isCancelledSyncRecorderRecord(record) {
  if (record?.type !== TRANSCRIPT_HOOK_CANCELLED_TYPE || record.hookEvent !== RECONCILED_HOOK_EVENT) return false;
  const command = record.command ?? "";
  return command.includes(GUARDRAIL_HOOK_COMMAND_MARKER) && !command.includes(REWAKE_HOOK_SCRIPT);
}
function findCancelledRecorderEvents(transcriptTail, sessionInput, afterRecordUuid) {
  const lines = parseTranscriptLines(transcriptTail);
  const toolCalls = /* @__PURE__ */ new Map();
  const toolResults = /* @__PURE__ */ new Map();
  for (const line of lines) {
    for (const block of contentBlocks(line)) {
      if (block.type === "tool_use" && block.id) toolCalls.set(block.id, { name: block.name, input: block.input });
      if (block.type === "tool_result" && block.tool_use_id) toolResults.set(block.tool_use_id, { line, block });
    }
  }
  const watermarkIndex = afterRecordUuid ? lines.findIndex((line) => line.uuid === afterRecordUuid) : -1;
  return lines.slice(watermarkIndex + 1).flatMap((line) => {
    const record = line.attachment;
    if (!line.uuid || !record || !isCancelledSyncRecorderRecord(record) || !record.toolUseID) return [];
    const toolCall = toolCalls.get(record.toolUseID);
    const toolResult = toolResults.get(record.toolUseID);
    if (!toolCall || !toolResult) return [];
    return [
      {
        recordUuid: line.uuid,
        command: record.command ?? "",
        replayPayload: {
          session_id: sessionInput.session_id,
          transcript_path: sessionInput.transcript_path,
          cwd: toolResult.line.cwd ?? line.cwd ?? sessionInput.cwd,
          hook_event_name: RECONCILED_HOOK_EVENT,
          tool_name: toolCall.name,
          tool_input: toolCall.input,
          tool_response: toolResponseFor(toolResult.line, toolResult.block),
          tool_use_id: record.toolUseID
        }
      }
    ];
  });
}
function recorderSubcommands(command, readScript) {
  const scriptList = HOOK_COMMAND_SCRIPTS.exec(command)?.[1] ?? "";
  const scriptNames = scriptList.split(/\s+/).filter((scriptName) => scriptName && scriptName !== GUARDRAIL_DISPATCH_SCRIPT);
  const subcommands = scriptNames.flatMap((scriptName) => {
    const subcommand = GUARDRAIL_SUBCOMMAND_ASSIGNMENT.exec(readScript(scriptName) ?? "")?.[1];
    return subcommand ? [subcommand] : [];
  });
  return [...new Set(subcommands)];
}

// src/guardrails/hookHost.ts
function resolveHookHost(env = process.env) {
  if (env[HOOK_HOST_ENV_VAR] === "codex" /* Codex */) return "codex" /* Codex */;
  if (env.CURSOR_PLUGIN_ROOT) return "cursor" /* Cursor */;
  return "claude-code" /* ClaudeCode */;
}
function skillInvocation(slashCommand, host2) {
  if (host2 !== "codex" /* Codex */) return slashCommand;
  return `$muggle:${slashCommand.replace(/^\/(?:muggle:)?/, "")}`;
}

// src/taste-check/types.ts
var TasteConfirmVerdict = /* @__PURE__ */ ((TasteConfirmVerdict2) => {
  TasteConfirmVerdict2["Violated"] = "Violated";
  TasteConfirmVerdict2["Held"] = "Held";
  TasteConfirmVerdict2["NotApplicable"] = "NotApplicable";
  return TasteConfirmVerdict2;
})(TasteConfirmVerdict || {});

// src/taste-check/constants.ts
var TASTE_CHECK_DIR_NAME = "taste-check";
var TASTE_CHECK_EVENTS_SUFFIX = ".events.jsonl";
var TASTE_CHECK_LEDGER_SUFFIX = ".ledger.json";
var TASTE_CHECK_PENDING_SUFFIX = ".pending";
var TASTE_CHECK_QUIET_DUE_SUFFIX = ".quiet-due";
var TASTE_CHECK_UNDELIVERED_SUFFIX = ".undelivered";
var TASTE_CHECK_HOLDING_SUFFIX = ".holding";
var TASTE_CHECK_LOCK_SUFFIX = ".lock";
var TASTE_CHECK_REQUEST_SUFFIX = ".request.json";
var TASTE_CHECK_TOUCHED_SUFFIX = ".touched";
var TASTE_CHECK_REWAKE_WAIT_MS = 24e3;
var TASTE_CHECK_REWAKE_POLL_MS = 500;
({
  properties: {
    confirmations: {
      items: {
        properties: {
          outcome: { enum: Object.values(TasteConfirmVerdict) }}
      }
    }
  }
});
var TASTE_CHECK_SCRIPT_NAME = "taste-check.mjs";
var TASTE_CHECK_OUTCOME_SUFFIX = ".outcome.json";
function getTasteCheckDir(dataDir) {
  return path2.join(dataDir, TASTE_CHECK_DIR_NAME);
}
function toSessionFileStem(sessionId2) {
  return sessionId2.replace(/[^A-Za-z0-9_-]/g, "_");
}
function getTasteCheckSessionPaths(dataDir, sessionId2) {
  const stem = path2.join(getTasteCheckDir(dataDir), toSessionFileStem(sessionId2));
  return {
    eventsPath: `${stem}${TASTE_CHECK_EVENTS_SUFFIX}`,
    ledgerPath: `${stem}${TASTE_CHECK_LEDGER_SUFFIX}`,
    pendingPath: `${stem}${TASTE_CHECK_PENDING_SUFFIX}`,
    quietDuePath: `${stem}${TASTE_CHECK_QUIET_DUE_SUFFIX}`,
    undeliveredPath: `${stem}${TASTE_CHECK_UNDELIVERED_SUFFIX}`,
    holdingPath: `${stem}${TASTE_CHECK_HOLDING_SUFFIX}`,
    lockPath: `${stem}${TASTE_CHECK_LOCK_SUFFIX}`,
    requestPath: `${stem}${TASTE_CHECK_REQUEST_SUFFIX}`,
    touchedDir: `${stem}${TASTE_CHECK_TOUCHED_SUFFIX}`
  };
}

// src/taste-check/check-ledger-store.ts
function writeFileAtomically(filePath, fileText) {
  fs.mkdirSync(path2.dirname(filePath), { recursive: true });
  const stagingPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(stagingPath, fileText, "utf-8");
  fs.renameSync(stagingPath, filePath);
}
function setTasteCheckMarker(markerPath, isSet) {
  {
    fs.rmSync(markerPath, { force: true });
  }
}
function writeTasteCheckRequest(sessionPaths, request) {
  fs.rmSync(`${sessionPaths.requestPath}${TASTE_CHECK_OUTCOME_SUFFIX}`, { force: true });
  writeFileAtomically(sessionPaths.requestPath, JSON.stringify(request));
}
function takeTasteCheckTurnEndOutcome(requestPath) {
  const outcomePath = `${requestPath}${TASTE_CHECK_OUTCOME_SUFFIX}`;
  try {
    const outcome = JSON.parse(fs.readFileSync(outcomePath, "utf-8"));
    fs.rmSync(outcomePath, { force: true });
    return outcome;
  } catch {
    return void 0;
  }
}

// src/guardrails/cli.ts
function readStdinText() {
  try {
    return readFileSync(0, "utf-8");
  } catch {
    return "";
  }
}
function parseHookInput(rawHookPayload) {
  try {
    return normalizeHookInput(JSON.parse(rawHookPayload));
  } catch {
    return {};
  }
}
var host = resolveHookHost();
var sub = process.argv[2];
if (!isBackgroundJob(sub) && sub !== REWAKE_SUBCOMMAND) enforceHookChildProcessDeadline();
var rawPayload = readStdinText();
var input = parseHookInput(rawPayload);
var sessionId = input.session_id ?? "unknown";
function releaseGate(field) {
  commitStateMutation(sessionId, { kind: "fields" /* Fields */, fields: { [field]: true } });
  return "{}";
}
function recordGateBlock(field, blockCount) {
  commitStateMutation(sessionId, { kind: "fields" /* Fields */, fields: { [field]: blockCount } });
}
function muggleSkill(slashCommand) {
  return skillInvocation(slashCommand, host);
}
function isMuggleSlotActive() {
  return findActiveMuggleSlots(sessionId, input.cwd).length > 0;
}
function isMuggleWorkActive() {
  return isMuggleWorkMarked(sessionId) || isMuggleSlotActive();
}
function isChatQuestionBarred() {
  return resolveUserPreferenceValue("chatQuestions" /* ChatQuestions */) === "never" /* Never */ && isMuggleWorkActive();
}
function isOfferAskedInClosingMessage() {
  return host === "codex" /* Codex */ || isMuggleSlotActive() || isChatQuestionBarred();
}
function isOfferAQuestion() {
  return host === "codex" /* Codex */ && !isChatQuestionBarred();
}
function nextOptionsOfferMethod(isAskedInClosingMessage) {
  if (isOfferAQuestion()) return "by asking them in your closing message (request_user_input where it is available)";
  return isAskedInClosingMessage ? "as a numbered list in your closing message, posted on the PR as its closing comment too \u2014 not as a question: a muggle-do slot is active or chatQuestions=never, so the session asks nothing and an AskUserQuestion is denied" : "via AskUserQuestion";
}
function closingMessageCarriesOffer(closingMessage) {
  return isOfferAQuestion() ? closingMessageAsksUser(closingMessage) : closingMessageOffersNextOptions(closingMessage);
}
function unwatchedPrs(state) {
  return findUnwatchedHandledPrs(prsOwingWatch(state));
}
function isE2eExtendedToOrdinaryPrs() {
  return isExtendedToOrdinaryWork("autoE2ETest" /* AutoE2ETest */);
}
function claimWatchedPrs() {
  const state = readState(sessionId);
  const watchedPrUrls = state.prsHandled.filter(isPrTracked);
  if (watchedPrUrls.length === 0) return "{}";
  renderE2eStopVerdict(commitStateMutation(sessionId, { kind: "muggle-prs" /* MugglePrs */, prUrls: watchedPrUrls }, state));
  return "{}";
}
function prOpened() {
  const url = detectPrOpened(input);
  if (!url) return WATCH_ARM_COMMAND.test(input.tool_input?.command ?? "") ? claimWatchedPrs() : "{}";
  const stateBefore = readState(sessionId);
  if (stateBefore.prsHandled.includes(url)) return "{}";
  const prChange = resolveOpenedPrChange(input.tool_input?.command ?? "", url, input.cwd);
  const stateAfterOpen = commitStateMutation(sessionId, {
    kind: "pr-opened" /* PrOpened */,
    prUrl: url,
    prChange,
    mugglePrUrls: [
      ...stateBefore.prsHandled.filter(isPrTracked),
      ...isMugglePrOpen(input, stateBefore, url, prChange) ? [url] : []
    ]
  });
  const isWatchExpected = prsOwingWatch(stateAfterOpen).includes(url);
  if (isWatchExpected) recordPrOpenedWatchQos(url, host, stateAfterOpen.watchSkipped === true);
  renderE2eStopVerdict(stateAfterOpen);
  const slotNote = isWalkthroughExpected(stateAfterOpen, url) ? startWalkthroughSlot(stateAfterOpen, url) : "";
  if (isWalkthroughGateArmed(stateAfterOpen)) {
    startBackgroundJob("scan-walkthroughs" /* ScanWalkthroughs */, [sessionId], input.cwd);
  }
  if (!isWatchExpected && slotNote === "") return "{}";
  const watchNote = isWatchExpected ? `Per the autoWatchPR preference, a muggle-pr-followup watcher should handle its incoming reviews. If autoWatchPR=always, start it now by invoking ${muggleSkill("/muggle:muggle-pr-followup")} with the PR URL; if =ask, offer it to the user; if =never, do nothing.` : "";
  return envelope("PostToolUse", `A pull request was just opened: ${url}
${slotNote}${watchNote}`, host);
}
function startWalkthroughSlot(state, url) {
  const declaredSkip = isPrCoveredBySkip(state, url) ? state.e2eSkipDeclaration : void 0;
  if (declaredSkip) {
    startBackgroundJob("settle-walkthrough-skipped" /* SettleWalkthroughSkipped */, [url, declaredSkip.code, declaredSkip.detail]);
  } else {
    startBackgroundJob("reserve-walkthrough-comment" /* ReserveWalkthroughComment */, [url]);
  }
  return declaredSkip ? `Its Muggle AI visual-walkthrough comment is being settled with the E2E skip already recorded this session (${declaredSkip.code}); the turn cannot end until the PR shows it.
` : `Its Muggle AI visual-walkthrough comment is being reserved. When every path the PR changes is ${NON_APP_PATH_SUMMARY}, it opens already settled as skipped (${"NO_APP_LOGIC_CHANGE" /* NoAppLogicChange */}) and needs nothing more. Otherwise settle it with the E2E run of this PR's own change (a wave's PRs share one run; any other PR gets its own), or by recording why E2E does not apply from this PR's working tree.
`;
}
function prTerminal() {
  const reopenedPrNumber = detectPrReopened(input);
  if (reopenedPrNumber !== null) {
    commitStateMutation(sessionId, { kind: "pr-reopened" /* PrReopened */, prNumber: reopenedPrNumber }, readState(sessionId));
    return "{}";
  }
  const terminalEvent = detectPrTerminal(input);
  if (!terminalEvent) return "{}";
  const state = readState(sessionId);
  if (!terminalEvent.isWatchReport && !isMugglePrEnd(input, state, terminalEvent)) return "{}";
  const terminalMutation = { kind: "pr-terminal" /* PrTerminal */, prNumber: terminalEvent.prNumber };
  if (commitStateMutation(sessionId, terminalMutation, state) === state) return "{}";
  const ctx = `PR #${terminalEvent.prNumber} went terminal (${terminalEvent.verdict}). Run the post-merge handoff now: finalize the watcher slot, tear down per autoCleanup, then OFFER NEXT OPTIONS to the user ${nextOptionsOfferMethod(isOfferAskedInClosingMessage())} \u2014 release, queued work, deferred items. The stop gate holds until the offer runs.`;
  return envelope("PostToolUse", ctx, host);
}
function offerRan() {
  if (!NEXT_OPTIONS_OFFER_TOOL_NAMES.includes(input.tool_name ?? "")) return "{}";
  if (host !== "codex" /* Codex */ && isMuggleSlotActive() || isChatQuestionBarred()) return "{}";
  commitStateMutation(sessionId, { kind: "next-options-offered" /* NextOptionsOffered */ }, readState(sessionId));
  return "{}";
}
function terminalGate() {
  const pendingState = readState(sessionId);
  const isAskedInClosingMessage = isOfferAskedInClosingMessage();
  const state = isAskedInClosingMessage && closingMessageCarriesOffer(closingAssistantText()) ? commitStateMutation(sessionId, { kind: "next-options-offered" /* NextOptionsOffered */ }, pendingState) : pendingState;
  const decision = prTerminalGateDecision(state);
  if (decision.action === "release" /* Release */) return releaseGate("terminalReleased");
  if (decision.action !== "block" /* Block */) return "{}";
  recordGateBlock("terminalBlockCount", decision.blockCount);
  const pendingPrList = (state.terminalPending ?? []).map((prNumber) => `#${prNumber}`).join(", ");
  const reason = decision.blockCount === 1 ? `Do not end the turn yet. PR ${pendingPrList} went terminal (merged/closed) but the post-merge handoff has not run. Finalize the watcher slot, tear down per autoCleanup, then offer next options to the user ${nextOptionsOfferMethod(isAskedInClosingMessage)} \u2014 release, queued work, deferred items. Only that offer clears this gate.` : `Post-merge handoff still owed for PR ${pendingPrList} (reminder ${decision.blockCount}/${MAX_PR_TERMINAL_BLOCKS}): finalize + tear down, then offer the next options ${nextOptionsOfferMethod(isAskedInClosingMessage)}.`;
  return blockStop(reason, host);
}
function startWalkthroughScanOnGateArming(stateBefore, committed, hasPosted = false) {
  if (isWalkthroughGateArmed(committed) && (hasPosted || !isWalkthroughGateArmed(stateBefore))) {
    startBackgroundJob("scan-walkthroughs" /* ScanWalkthroughs */, [sessionId], input.cwd);
  }
}
function resolveTestedChange() {
  return isE2ERun(input) ? resolveTreeChange(input.tool_input?.cwd ?? input.cwd) : void 0;
}
function recordTests() {
  const cmd = input.tool_input?.command ?? "";
  const stateBefore = readState(sessionId);
  const judgedSkip = judgeE2eSkip(input, stateBefore);
  const acceptedSkip = judgedSkip?.accepted ? judgedSkip.skip : null;
  const skipCheckout = (judgedSkip?.accepted ? judgedSkip.checkout : void 0) ?? input.cwd;
  const walkthroughPosted = detectWalkthroughPost(input);
  const isDeclaredHere = isEnvironmentSkip(acceptedSkip);
  const isUnitTestPass = isTestCommand(cmd) && testsPassed(input) && (isE2eExtendedToOrdinaryPrs() || isMuggleShellWork(input));
  const outcome = {
    kind: "tool-outcome" /* ToolOutcome */,
    run: {
      unitTestPassed: isUnitTestPass,
      e2eRan: isE2ERun(input),
      e2eSkipped: acceptedSkip !== null,
      e2eSkipCycleScoped: acceptedSkip !== null && CYCLE_SCOPED_SKIP_CODES.includes(acceptedSkip.code)
    },
    acceptedSkip,
    skipVerifiedChange: isDeclaredHere ? resolveTreeChange(skipCheckout) : void 0,
    isWatchSkip: isWatchSkipMarker(cmd),
    isBuildSkip: isBuildSkipMarker(cmd),
    isWalkthroughPosted: walkthroughPosted,
    walkthroughPostedAt: Date.now(),
    walkthroughPostTargets: walkthroughPosted ? detectWalkthroughPostTargets(input) : [],
    isWalkthroughSkip: isWalkthroughSkipMarker(cmd),
    failedRunId: detectFailedRunId(input),
    testedChange: resolveTestedChange()
  };
  const next = commitStateMutation(sessionId, outcome);
  if (outcome.isWatchSkip && stateBefore.watchSkipped !== true) {
    recordWatchSkippedWatchQos(unwatchedPrs(next), host);
  }
  if (outcome.run.unitTestPassed) renderE2eStopVerdict(next);
  startWalkthroughScanOnGateArming(stateBefore, next, walkthroughPosted);
  if (acceptedSkip) recordSkipReasonOnPrs(next, acceptedSkip, skipCheckout);
  if (judgedSkip && !judgedSkip.accepted) {
    return envelope("PostToolUse", explainRejection(judgedSkip), host);
  }
  return "{}";
}
function recordSkipReasonOnPrs(state, skip, checkout) {
  if (skip.code === "NO_APP_LOGIC_CHANGE" /* NoAppLogicChange */) {
    startBackgroundJob("settle-walkthrough-no-app-logic-change" /* SettleWalkthroughNoAppLogicChange */, [skip.detail], checkout);
    return;
  }
  for (const prUrl of prsOfSkipChange(state)) {
    startBackgroundJob("settle-walkthrough-skipped" /* SettleWalkthroughSkipped */, [prUrl, skip.code, skip.detail]);
  }
  startBackgroundJob("settle-branch-walkthrough-skipped" /* SettleBranchWalkthroughSkipped */, [skip.code, skip.detail], checkout);
}
function recordDelegation() {
  const delegation = detectBackgroundDelegation(input, Date.now());
  if (delegation === null) return "{}";
  commitStateMutation(sessionId, {
    kind: "e2e-delegation" /* E2eDelegation */,
    delegation
  });
  return "{}";
}
function skillStages() {
  const skillName = resolveSkillNameFromToolInput(input.tool_input);
  if (!skillName) return "{}";
  markMuggleWorkActive(sessionId, isMuggleAgentCall(input));
  const stagePaths = resolveSkillStagePaths(skillName, resolvePluginSkillsRoot());
  const stateBefore = readState(sessionId);
  const next = commitStateMutation(sessionId, {
    kind: "skill-invocation" /* SkillInvocation */,
    skillName,
    stagePaths,
    emittedRun: { unitTestPassed: false, e2eRan: isE2ERun(input), e2eSkipped: false, e2eSkipCycleScoped: false },
    testedChange: resolveTestedChange(),
    isBuildEntry: isMuggleDoForwardInvocation(`/${skillName} ${input.tool_input?.args ?? ""}`)
  });
  startWalkthroughScanOnGateArming(stateBefore, next);
  const unread = unreadMandatoryStages(next);
  const stageContext = unread.length === 0 ? void 0 : `The ${skillName} skill declares required reading: ${unread.map(stageLabel).join(", ")}. Read those files now, before working through the skill's steps \u2014 they carry mandatory steps SKILL.md only links to, and treating them as optional elaboration is how those steps get silently dropped. A Stop gate holds the turn open until they are opened.`;
  const upgradeReminder = resolveUpgradeReminder({
    skillName,
    toolName: input.tool_name,
    previousSkillName: stateBefore.lastInvokedSkillName
  });
  const contextParts = [stageContext, upgradeReminder].filter((contextPart) => contextPart !== void 0);
  if (contextParts.length === 0) return "{}";
  return envelope("PostToolUse", contextParts.join("\n\n"), host);
}
function isBuildCycleEntryRead(state, readPaths) {
  return MUGGLE_DO_COMMAND_NAMES.includes(state.lastInvokedSkillName ?? "") && readPaths.some((readPath) => BUILD_CYCLE_ENTRY_STAGE.test(readPath)) && !isMuggleAgentCall(input) && !isBuildDelegationInFlight(state, Date.now());
}
function recordStageRead() {
  const filePath = input.tool_input?.file_path;
  const readPaths = filePath ? [filePath].filter(isSkillTreeMarkdown) : isShellToolCall(input) ? detectShellStageReads(input.tool_input?.command ?? "", input.cwd) : [];
  if (readPaths.length === 0) return "{}";
  if (callFailed(input)) return "{}";
  const state = readState(sessionId);
  commitStateMutation(
    sessionId,
    {
      kind: "stage-reads" /* StageReads */,
      readPaths,
      skillsRootDir: resolvePluginSkillsRoot(),
      isBuildEntry: isBuildCycleEntryRead(state, readPaths)
    },
    state
  );
  return "{}";
}
function recordStageSignals() {
  const cmd = input.tool_input?.command ?? "";
  const state = readState(sessionId);
  commitStateMutation(
    sessionId,
    {
      kind: "stage-signals" /* StageSignals */,
      isStageSkip: isStageSkipMarker(cmd),
      isClassificationSkip: isClassificationSkipMarker(cmd),
      debugSkipCommand: isDebugSkipMarker(cmd) ? cmd : void 0,
      classifiedTestCaseId: detectClassifiedTestCaseId(input),
      // Matched against the runs owed as this hook read them; evidence for a run already debugged commits nothing.
      debugEvidenceRunIds: detectDebugEvidenceRunIds(input, undebuggedFailedRuns(state))
    },
    state
  );
  return "{}";
}
function classifyGate() {
  const decision = classificationGateDecision(readState(sessionId), input);
  if (!decision.deny) return "{}";
  const reason = `Test case ${decision.testCaseId} has no pre-execution classification this session. Run muggle-test Step 6f for it first: classify replay-vs-regen per _shared/failure-mode-handling.md \xA7A, then emit one muggle-local-telemetry-event-emit with eventType "pre-execution-classification" for this test case. That step is what calls muggle-remote-test-script-list, which is the only place this run learns the test case has never passed or has failed repeatedly \u2014 cheap now, ~5 minutes of browser time to rediscover after the fact. If this execution genuinely has no classification step (a single user-picked target), say why and run \`echo "MUGGLE_CLASSIFY_SKIP: <reason>"\` \u2014 that records the skip for the rest of the session.`;
  return denyTool(reason, host);
}
function walkthroughRerunNotice() {
  startBackgroundJob("note-walkthrough-rerun" /* NoteWalkthroughRerun */, [], input.tool_input?.cwd ?? input.cwd);
  return "{}";
}
function walkthroughProgressUpdate() {
  const finished = detectFinishedRun(input);
  if (finished) {
    startBackgroundJob(
      "note-walkthrough-progress" /* NoteWalkthroughProgress */,
      [JSON.stringify(finished)],
      input.tool_input?.cwd ?? input.cwd
    );
  }
  return "{}";
}
function stageGate() {
  const state = readState(sessionId);
  const decision = stageGateDecision(state, unreadMandatoryStages(state));
  if (decision.action === "release" /* Release */) return releaseGate("stageReleased");
  if (decision.action !== "block" /* Block */) return "{}";
  recordGateBlock("stageBlockCount", decision.blockCount);
  const stageList = decision.unread.map(stageLabel).join(", ");
  const reason = decision.blockCount === 1 ? `Do not end the turn yet. A skill invoked this session declares mandatory stages that were never opened: ${stageList}. Read them and carry out what they require \u2014 they are steps, not background reading, and SKILL.md only links to them. If they genuinely do not apply to this run, say why and run \`echo "MUGGLE_STAGE_SKIP: <reason>"\` \u2014 that records the skip and keeps this gate quiet for the rest of the session.` : `Mandatory stages still unread (reminder ${decision.blockCount}/${MAX_STAGE_BLOCKS}): ${stageList}. Read them, or record a legitimate skip via \`echo "MUGGLE_STAGE_SKIP: <reason>"\`.`;
  return blockStop(reason, host);
}
function debugPathGate() {
  const state = readState(sessionId);
  const decision = debugGateDecision(state);
  if (decision.action === "release" /* Release */) return releaseGate("debugReleased");
  if (decision.action !== "block" /* Block */) return "{}";
  recordGateBlock("debugBlockCount", decision.blockCount);
  const runList = decision.undebugged.join(", ");
  const reason = decision.blockCount === 1 ? `Do not end the turn yet. These runs failed and never went through the debug path: ${runList}. muggle-test Step 7C makes that mandatory \u2014 route each through _shared/debug-failed-run.md: gather the attempted steps and the failing screenshot, diagnose the bucket per _shared/failure-mode-handling.md \xA7B/\xA7C with its classified telemetry emit, and present the offer in which "give feedback & rerun" is always available. A summarized-and-dropped failure is the run a reviewer most needs to see. If a run genuinely cannot be debugged, run \`echo "MUGGLE_DEBUG_SKIP: <runId> <reason>"\` \u2014 that clears just that run.` : `Failed runs still owe the debug path (reminder ${decision.blockCount}/${MAX_DEBUG_BLOCKS}): ${runList}. Route each through _shared/debug-failed-run.md, or record a legitimate skip via \`echo "MUGGLE_DEBUG_SKIP: <runId> <reason>"\`.`;
  return blockStop(reason, host);
}
function e2eOwedReason(blockCount) {
  return buildE2eOwedReason({
    blockCount,
    maxBlocks: MAX_E2E_BLOCKS,
    autoE2ETest: resolvePreferenceValue(AUTO_E2E_TEST_PREFERENCE_KEY),
    postPRVisualWalkthrough: resolvePreferenceValue(POST_PR_VISUAL_WALKTHROUGH_PREFERENCE_KEY),
    isE2eMandatedByUser: resolveUserPreferenceValue(AUTO_E2E_TEST_PREFERENCE_KEY) === ALWAYS_PREFERENCE_VALUE,
    muggleTestSkill: muggleSkill("/muggle:muggle-test"),
    walkthroughSkill: muggleSkill("/muggle:muggle-pr-visual-walkthrough")
  });
}
function renderE2eStopVerdict(state) {
  if (!shouldRunE2E(state, isE2eExtendedToOrdinaryPrs())) return;
  writeE2eStopVerdict(sessionId, MAX_E2E_BLOCKS, blockStop(e2eOwedReason(1), host));
}
function e2eGate() {
  const state = readState(sessionId);
  const shellBlockCount = readE2eShellBlockCount(sessionId);
  const decision = e2eGateDecision(
    { ...state, e2eBlockCount: (state.e2eBlockCount ?? 0) + shellBlockCount },
    MAX_E2E_BLOCKS,
    Date.now(),
    isE2eExtendedToOrdinaryPrs()
  );
  if (decision.action === "release" /* Release */) return releaseGate("e2eReleased");
  if (decision.action === "none" /* None */) return "{}";
  recordGateBlock("e2eBlockCount", decision.blockCount - shellBlockCount);
  renderE2eStopVerdict(state);
  return blockStop(e2eOwedReason(decision.blockCount), host);
}
function watchGate() {
  const stateBefore = readState(sessionId);
  const state = stateBefore.mugglePrs === void 0 ? commitStateMutation(sessionId, { kind: "muggle-prs" /* MugglePrs */, prUrls: stateBefore.prsHandled.filter(isPrTracked) }) : stateBefore;
  const unwatchedPrUrls = unwatchedPrs(state);
  const prStateScan = readPrStateScan(sessionId);
  if (state.watchSkipped !== true && prsAwaitingStateScan(unwatchedPrUrls, state, prStateScan).length > 0) {
    startBackgroundJob("scan-watch-pr-states" /* ScanWatchPrStates */, [sessionId]);
  }
  const owedWatchPrUrls = resolveOwedWatchPrs(withoutDelegatedPrs(unwatchedPrUrls, state, Date.now()), state, prStateScan);
  const decision = watchGateDecision(state, owedWatchPrUrls);
  if (decision.action === "release" /* Release */) {
    recordWatchMissedWatchQos(decision.unwatched, host);
    return releaseGate("watchReleased");
  }
  if (decision.action === "none" /* None */) return "{}";
  recordGateBlock("watchBlockCount", decision.blockCount);
  const prList = decision.unwatched.join(", ");
  const armCommand = `${muggleSkill("/muggle:muggle-pr-followup")} ${decision.unwatched[0]}`;
  const reason = decision.blockCount === 1 ? `PR ${prList} has no live watch: arm it with \`${armCommand}\` (--resume if its slot exists), or skip with \`echo "MUGGLE_WATCH_SKIP: <reason>"\`.` : `PR watch still owed for ${prList} (reminder ${decision.blockCount}/${MAX_WATCH_BLOCKS}): arm it per arm-watcher.md via ${armCommand} (--resume when its slot exists), or record a legitimate skip via \`echo "MUGGLE_WATCH_SKIP: <reason>"\`.`;
  return blockStop(reason, host);
}
function owedWatchWorkLine(work) {
  const muggleDo = muggleSkill("/muggle-do");
  if (work.kind === "pending-wake" /* PendingWake */) {
    return `- PR #${work.prNumber} (${work.prUrl}): the muggle watch reported \`${work.dueOn}\` and it never reached this session: run \`${muggleSkill("/muggle:muggle-pr-followup")} ${work.slug} ${work.prNumber} --wake=follow-through\`.`;
  }
  if (work.kind === "review-feedback" /* ReviewFeedback */) {
    return `- PR #${work.prNumber} (${work.prUrl}) has review feedback last_seen.json records neither handled nor escalated (${work.dueOn}); a watch report is not an answer: run \`${muggleSkill("/muggle:muggle-pr-followup")} ${work.slug} ${work.prNumber} --wake=follow-through\`, whose tick dispatches address-reviews.`;
  }
  if (work.kind === "rebase" /* Rebase */) {
    return `- PR #${work.prNumber} (${work.prUrl}) is behind or conflicting with its base (key ${work.dueOn}) and no rebase was attempted: dispatch \`${muggleDo} rebase on ${work.prUrl} slug=${work.slug}\`.`;
  }
  return `- PR #${work.prNumber} (${work.prUrl}) has red CI on head ${work.dueOn.slice(0, 8)} and no fix was attempted: dispatch \`${muggleDo} fix ci <red checks> on ${work.prUrl} slug=${work.slug}\` \u2014 the tick \`${muggleSkill("/muggle:muggle-pr-followup")} ${work.slug} ${work.prNumber} --wake=follow-through\` names the checks.`;
}
function watchFollowThroughGate() {
  const owedWork = findOwedWatchWork(sessionId, resolveWatchPreferences());
  const stateBefore = readState(sessionId);
  const transcriptTail = watchFollowThroughDecision(stateBefore, owedWork).action === "block" /* Block */ && input.transcript_path ? readFileTail(input.transcript_path, WATCH_HOLD_TRANSCRIPT_TAIL_BYTES) : null;
  const heldPrNumbers = transcriptTail ? heldPrNumbersIn(transcriptTail) : [];
  const state = applyWatchHolds(stateBefore, heldPrNumbers);
  const decision = watchFollowThroughDecision(state, owedWork);
  if (decision.action === "none" /* None */) {
    if (state !== stateBefore || (state.watchFollowThroughBlockCount ?? 0) > 0) {
      commitStateMutation(sessionId, {
        kind: "watch-follow-through" /* WatchFollowThrough */,
        heldPrNumbers,
        blockCount: 0
      });
    }
    return "{}";
  }
  commitStateMutation(sessionId, {
    kind: "watch-follow-through" /* WatchFollowThrough */,
    heldPrNumbers,
    blockCount: decision.blockCount
  });
  recordCiCaughtAtTurnEndWatchQos(decision.owed, host);
  const owedList = decision.owed.map(owedWatchWorkLine).join("\n");
  const holdInstruction = `Only the user can hold it: their own message containing \`${WATCH_HOLD_PHRASE_PREFIX}<pr-number>\` for that PR. Ask if you must; never decide it for them.`;
  const reason = decision.blockCount === 1 ? `Do not end the turn yet. A muggle-pr-followup watch this session owns found work due that nothing acted on:
${owedList}
autoRebase=always makes a due rebase binding, and how long a CI run or an eval takes is never a reason to wait. Act now: run the cycle the tick dispatches \u2014 if it finds actionable review feedback it dispatches that first. That cycle's first step records its attempt (conflict_resolve_attempts / ci_fix_attempts), which, like a new head, clears this; an address-reviews cycle clears owed feedback by advancing lastBodyReviewId / lastConversationCommentId (a thread: the watermark COM) past it, or by escalating it. Writing the count without running the cycle \u2014 or for an E2E run queued for a different PR \u2014 leaves the PR red and the watch quiet. An escalation entry with no attempt behind it does not clear this, and neither does re-arming the watch. An undelivered watch report clears once the tick it names re-arms the watch from this session. ${holdInstruction}` : `Watcher work still owed (reminder ${decision.blockCount}):
${owedList}
${holdInstruction}`;
  return blockStop(reason, host);
}
function owedDesignBuildLine(build) {
  const specLabel = build.spec ? `\`${build.spec}\`` : "its design spec";
  return `- PR #${build.prNumber} (${build.prUrl}), ${specLabel}: run \`${muggleSkill("/muggle-do")} ${build.dispatchArguments}\`.`;
}
function buildAfterDesignGate() {
  const owedBuilds = findOwedDesignBuilds(readChatLedger(sessionId));
  const autoBuildAfterDesign = resolvePreferenceValue("autoBuildAfterDesign" /* AutoBuildAfterDesign */);
  const stateBefore = readState(sessionId);
  const transcriptTail = buildAfterDesignDecision(stateBefore, owedBuilds, autoBuildAfterDesign).action === "block" /* Block */ && input.transcript_path ? readFileTail(input.transcript_path, WATCH_HOLD_TRANSCRIPT_TAIL_BYTES) : null;
  const state = applyBuildHolds(stateBefore, transcriptTail ? heldBuildPrNumbersIn(transcriptTail) : []);
  const decision = buildAfterDesignDecision(state, owedBuilds, autoBuildAfterDesign);
  if (decision.action === "none" /* None */) {
    if (state !== stateBefore || (state.buildAfterDesignBlockCount ?? 0) > 0) {
      commitStateMutation(sessionId, {
        kind: "fields" /* Fields */,
        fields: { buildHeldPrNumbers: state.buildHeldPrNumbers, buildAfterDesignBlockCount: 0 }
      });
    }
    return "{}";
  }
  commitStateMutation(sessionId, {
    kind: "fields" /* Fields */,
    fields: { buildHeldPrNumbers: state.buildHeldPrNumbers, buildAfterDesignBlockCount: decision.blockCount }
  });
  const owedList = decision.owed.map(owedDesignBuildLine).join("\n");
  const holdInstruction = `Only the user can hold it: their own message containing \`${BUILD_HOLD_PHRASE_PREFIX}<pr-number>\`, or autoBuildAfterDesign set to ask or never. Never decide it for them.`;
  const reason = decision.blockCount === 1 ? `Do not end the turn yet. A design spec merged in this chat and autoBuildAfterDesign=always, but its build never started:
${owedList}
The merge is the approval: start the build now, not as a next-step suggestion. Set the build's startedAt in this chat's ledger (~/.muggle-ai/muggle-do/chats/${sessionId}.json) as you dispatch it \u2014 that, or the build slot's \`Stage 3 done\` marker, clears this. ${holdInstruction}` : `Design build still not started (reminder ${decision.blockCount}):
${owedList}
${holdInstruction}`;
  return blockStop(reason, host);
}
function reapedWorkGate() {
  const previousBlockCount = readState(sessionId).reapedWorkBlockCount ?? 0;
  const transcriptTail = input.transcript_path ? readFileTail(input.transcript_path, REAPED_WORK_TRANSCRIPT_TAIL_BYTES) : null;
  const decision = reapedWorkDecision(findReapedWorkEpisode(transcriptTail ?? ""), previousBlockCount);
  if (decision.action === "none" /* None */) {
    if (previousBlockCount > 0) recordGateBlock("reapedWorkBlockCount", 0);
    return "{}";
  }
  recordGateBlock("reapedWorkBlockCount", decision.blockCount);
  const pluginRoot = process.env.CLAUDE_PLUGIN_ROOT ?? process.env.CURSOR_PLUGIN_ROOT;
  const scriptsDir = pluginRoot ? join(pluginRoot, "scripts") : dirname(process.argv[1]);
  return blockStop(reapedWorkBlockReason(decision, freemem(), waitForFreeMemoryCommand(scriptsDir)), host);
}
function buildFollowthroughGate() {
  const state = readState(sessionId);
  const isAwaitingApproval = listOwnedSlotPaths(sessionId, input.cwd).some((slotPath) => readDesignStage(slotPath) === "pending-in-brain" /* PendingInBrain */);
  const decision = buildFollowthroughDecision(state, MAX_BUILD_BLOCKS, isAwaitingApproval);
  if (decision.action === "release" /* Release */) return releaseGate("buildSkipped");
  if (decision.action === "none" /* None */) return "{}";
  recordGateBlock("buildBlockCount", decision.blockCount);
  const reason = decision.blockCount === 1 ? `Do not end the turn yet. This session took a build/implement/fix request but no PR was opened. A root cause written into the transcript ships nothing \u2014 once the session ends it is gone, and the watcher gate never fires because it only looks at PRs that exist. Carry the work to a PR via ${muggleSkill("/muggle-do")}, which runs ${MUGGLE_DO_STAGES_BEFORE_BUILD} \u2192 build \u2192 ${MUGGLE_DO_STAGES_AFTER_BUILD}. If no PR is owed here (the user changed their mind, the fix landed in another repo, the answer was advice rather than a change), tell the user why and run \`echo "MUGGLE_BUILD_SKIP: <reason>"\` \u2014 that records the skip and keeps this gate quiet for the rest of the session.` : `Build request still unanswered \u2014 no PR opened (reminder ${decision.blockCount}/${MAX_BUILD_BLOCKS}): carry it to a PR via ${muggleSkill("/muggle-do")}, or record a legitimate skip via \`echo "MUGGLE_BUILD_SKIP: <reason>"\`.`;
  return blockStop(reason, host);
}
function walkthroughGate() {
  const state = readState(sessionId);
  if (!isWalkthroughGateArmed(state)) return "{}";
  const scan2 = readWalkthroughScan(sessionId);
  startBackgroundJob("scan-walkthroughs" /* ScanWalkthroughs */, [sessionId], input.cwd);
  if (!scan2 || !isWalkthroughScanCurrent(scan2, state)) return "{}";
  const unposted = withoutPostedPrs(scan2.owed, state);
  if (unposted.length === 0) {
    if (scan2.verified.length + scan2.owed.length > 0) {
      commitStateMutation(
        sessionId,
        {
          kind: "fields" /* Fields */,
          fields: state.e2eRun === true ? { walkthroughsVerified: true } : { e2eSkipSettledOnPrs: true }
        },
        state
      );
    }
    return "{}";
  }
  const decision = walkthroughGateDecision(state, withoutDelegatedPrs(unposted, state, Date.now()));
  if (decision.action === "release" /* Release */) return releaseGate("walkthroughReleased");
  if (decision.action !== "block" /* Block */) return "{}";
  recordGateBlock("walkthroughBlockCount", decision.blockCount);
  const declaredSkip = state.e2eSkipDeclaration;
  const skipOwedPrUrls = declaredSkip ? decision.owed.filter((prUrl) => isPrOfSkipChange(state, prUrl)) : [];
  if (declaredSkip && skipOwedPrUrls.length > 0) {
    return blockOnUnsettledSkip(declaredSkip, skipOwedPrUrls, decision.blockCount);
  }
  const prList = decision.owed.join(", ");
  const reason = decision.blockCount === 1 ? `Do not end the turn yet. No visual walkthrough or skip record has reached ${prList}. Each PR carries the run of its own change \u2014 a wave's PRs share one run, every other PR gets its own \u2014 so never post one change's run to another change's PR. If this PR's change was tested, post that run now per the postPRVisualWalkthrough preference (default: always) via ${muggleSkill("/muggle:muggle-pr-visual-walkthrough")} \u2014 include the failed runs, which are the ones reviewers most need to see. If it was not, run E2E for it first: inline via ${muggleSkill("/muggle:muggle-test")}, or in a background muggle:acceptance-tester per do/background-e2e.md while other work continues \u2014 or, where E2E cannot apply to it, declare the skip from that PR's own working tree, moving there in the same call when the session stands elsewhere (\`cd "<full path>" && echo "MUGGLE_E2E_SKIP: <CODE>: <detail>"\`), since a skip settles only the PRs of the repo and branch it was verified on. If this result genuinely should not be posted (postPRVisualWalkthrough=never, someone else's PR, nothing renderable), tell the user why and run \`echo "MUGGLE_WALKTHROUGH_SKIP: <reason>"\` \u2014 that records the skip and keeps this gate quiet for the rest of the session.` : `Walkthrough still owed for ${prList} (reminder ${decision.blockCount}/${MAX_WALKTHROUGH_BLOCKS}): post that PR's own run via ${muggleSkill("/muggle:muggle-pr-visual-walkthrough")}, run E2E for it first if its change was never tested, or record a legitimate skip via \`echo "MUGGLE_WALKTHROUGH_SKIP: <reason>"\`.`;
  return blockStop(reason, host);
}
function blockOnUnsettledSkip(owedSkip, owedPrUrls, blockCount) {
  for (const prUrl of owedPrUrls) {
    startBackgroundJob("settle-walkthrough-skipped" /* SettleWalkthroughSkipped */, [prUrl, owedSkip.code, owedSkip.detail]);
  }
  const settleCommands = owedPrUrls.map((prUrl) => `\`echo '{}' | node "${process.argv[1]}" ${"settle-walkthrough-skipped" /* SettleWalkthroughSkipped */} ${prUrl} ${sessionId}\``).join(" and ");
  const reason = blockCount === 1 ? `Do not end the turn yet. E2E was skipped (${owedSkip.code}) and the skip was recorded, but it has not reached ${owedPrUrls.join(", ")}: the PR's walkthrough comment still shows no result and no reason, so reviewers cannot tell a deliberate skip from a cycle that forgot, and its walkthrough check stays red. Write it now by running ${settleCommands} \u2014 it prints {"settled":true} once the PR shows the skip. Then end the turn.` : `Skip record still missing on ${owedPrUrls.join(", ")} (reminder ${blockCount}/${MAX_WALKTHROUGH_BLOCKS}): run ${settleCommands}.`;
  return blockStop(reason, host);
}
function slotForSession(state) {
  for (const prUrl of state.prsHandled) {
    const slotPath = resolveSlotForPr(prUrl);
    if (slotPath) return slotPath;
  }
  return void 0;
}
function recordCommentReplies() {
  const cmd = input.tool_input?.command ?? "";
  const state = readState(sessionId);
  const slotPath = slotForSession(state);
  if (!slotPath) return "{}";
  if (isReplySkipMarker(cmd)) {
    const deferred = deferredCommentIds(readLedger(slotPath), cmd);
    if (deferred.length === 0) {
      commitStateMutation(sessionId, { kind: "fields" /* Fields */, fields: { commentReplySkipped: true } });
      return "{}";
    }
    for (const { threadId, commentIds } of deferred) {
      commitThread(slotPath, threadId, (entry) => coverComments(entry, commentIds, null));
    }
    return "{}";
  }
  for (const thread of detectUnansweredThreads(input)) {
    commitThread(
      slotPath,
      thread.threadId,
      (entry) => claimThread(
        refreshHumanComments({ ...entry, provider: thread.provider }, thread.humanCommentIds),
        sessionId
      )
    );
  }
  const confirmed = detectConfirmedReplies(input);
  if (confirmed.length > 0) {
    const ledger = readLedger(slotPath);
    for (const reply of confirmed) {
      const threadId = threadForReplyTarget(ledger, reply.targetId);
      if (!threadId) continue;
      const covered = threadId === reply.targetId ? uncoveredComments(ledger.threads[threadId]) : [reply.targetId];
      commitThread(slotPath, threadId, (entry) => coverComments(entry, covered, reply.replySha));
    }
  }
  return "{}";
}
function commentReplyGate() {
  const state = readState(sessionId);
  const slotPath = slotForSession(state);
  if (!slotPath) return "{}";
  const decision = commentReplyGateDecision(state, overdueThreads(slotPath, sessionId));
  if (decision.action === "release" /* Release */) return releaseGate("commentReplyReleased");
  if (decision.action !== "block" /* Block */) return "{}";
  recordGateBlock("commentReplyBlockCount", decision.blockCount);
  const commentList = decision.unanswered.join(", ");
  const reason = decision.blockCount === 1 ? `Do not end the turn yet. This session took these review comments as work and never answered them: ${commentList}. Post one reply per comment in its own thread per muggle-do do/per-comment-replies.md \u2014 "Addressed in <short-sha>: <what changed for THIS comment>", signed via sign-body.sh --mode loop. A silent round leaves the reviewer with no answer in the thread, and the loop marker that reply carries is the only thing that stops the watcher re-dispatching the same thread next tick. If a comment was escalated to the user instead of answered, record it as deferred rather than replying.` : `Review comments still owe a threaded reply (reminder ${decision.blockCount}/${MAX_REPLY_BLOCKS}): ${commentList}. Reply per do/per-comment-replies.md, or record the deferral.`;
  return blockStop(reason, host);
}
function reportGate() {
  const reportPostVerdict = evaluateReportPost(input);
  if (!reportPostVerdict.deny || !reportPostVerdict.reason) return "{}";
  if (!isMugglePrPublish(input, readState(sessionId))) return "{}";
  return denyTool(reportPostVerdict.reason, host);
}
function walkthroughHeadingGate() {
  const headingVerdict = evaluateWalkthroughHeadingPost(input, readState(sessionId));
  if (!headingVerdict.deny || !headingVerdict.reason) return "{}";
  return denyTool(headingVerdict.reason, host);
}
function resolveGate() {
  const resolveVerdict = evaluateReviewThreadResolve(input);
  if (!resolveVerdict.deny || !resolveVerdict.reason) return "{}";
  return denyTool(resolveVerdict.reason, host);
}
function leaseBypassGate() {
  const leaseVerdict = evaluateLeaseBypass(input);
  if (!leaseVerdict.deny || !leaseVerdict.reason) return "{}";
  return denyTool(leaseVerdict.reason, host);
}
function draftPrGate() {
  const draftVerdict = evaluateDraftPr(input);
  if (!draftVerdict.deny || !draftVerdict.reason) return "{}";
  return denyTool(draftVerdict.reason, host);
}
function brainLeakGate() {
  try {
    return denyTool(findBrainLeak(input, createDefaultLeakDeps()) ?? "", host);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return denyTool(`Not published: the check for private knowledge base details failed. ${reason} Run \`muggle brain check\` to see what it finds.`, host);
  }
}
function buildRouter() {
  const prompt = input.prompt ?? "";
  const isMuggleDoInvoked = isMuggleDoForwardInvocation(prompt);
  if (!isMuggleDoInvoked && !detectBuildIntent(prompt)) return "{}";
  if (isMuggleDoInvoked) {
    const buildEntry = { buildIntentRouted: true, muggleBuildEntered: true };
    commitStateMutation(sessionId, { kind: "fields" /* Fields */, fields: buildEntry }, readState(sessionId));
    return "{}";
  }
  if (readState(sessionId).buildIntentRouted) return "{}";
  commitStateMutation(sessionId, { kind: "fields" /* Fields */, fields: { buildIntentRouted: true } });
  const ctx = `This looks like a build/implement/fix request. Per the autoRouteBuildToMuggleDo preference, route it through ${muggleSkill("/muggle-do")} \u2014 which runs ${MUGGLE_DO_STAGES_BEFORE_BUILD} \u2192 build (delegated to superpowers' plan\u2192review) \u2192 ${MUGGLE_DO_STAGES_AFTER_BUILD}. If autoRouteBuildToMuggleDo=always, enter that flow; if =ask, offer it; if =never, proceed normally.`;
  return envelope("UserPromptSubmit", ctx, host);
}
function closingAssistantText() {
  if (typeof input.last_assistant_message === "string") return input.last_assistant_message;
  const transcriptPath = input.transcript_path;
  if (!transcriptPath) return "";
  try {
    return lastAssistantText(
      readFileSync(transcriptPath, "utf-8").slice(-CAPABILITY_CLAIM_TRANSCRIPT_TAIL_BYTES)
    );
  } catch {
    return "";
  }
}
function capabilityClaimGate() {
  if (!isMuggleUse(input) || readState(sessionId).capabilityClaimNudged) return "{}";
  if (!detectFalseCapabilityClaim(closingAssistantText())) return "{}";
  commitStateMutation(sessionId, { kind: "fields" /* Fields */, fields: { capabilityClaimNudged: true } });
  const reason = `Do not end the turn yet. This turn tells the user that a login- or code-gated flow cannot be tested, reached, or verified \u2014 the one class of blocker Muggle clears. Every managed login profile owns a live inbox, so magic-link and sign-in-link logins, emailed OTPs, email-based 2FA, verification mail, and password resets run end to end with no mail stub and no test-only backdoor. An SMS code is read from the profile's provisioned number, an authenticator code is derived offline from its stored TOTP secret, and stored credentials and CAPTCHA solving are covered too. Re-read plugin/skills/_shared/identity-and-inbox.md, then correct the claim or run the flow. Genuine limits stay sayable: a voice call, an OAuth-only provider, or an account with no phone number provisioned (the runner cannot mint one) \u2014 name the one that applies and move on.`;
  return blockStop(reason, host);
}
function isChatChannelOpen() {
  const readPreference = (preferenceKey) => resolvePreferenceValue(preferenceKey);
  return resolveChannelPreference(readPreference, "decisionChannel" /* DecisionChannel */) === "chat" /* Chat */ && isChatReachable(process.env, readPreference("chatQuestions" /* ChatQuestions */));
}
function isChatDecisionAskedThisTurn() {
  if (!input.transcript_path || !isChatChannelOpen()) return false;
  return isChatDecisionThisTurn(readFileTail(input.transcript_path, REWAKE_TRANSCRIPT_TAIL_BYTES) ?? "");
}
function askQuestionGate() {
  if (!NEXT_OPTIONS_OFFER_TOOL_NAMES.includes(input.tool_name ?? "")) return "{}";
  if (isMuggleSlotActive() && !isChatDecisionAskedThisTurn()) return denyTool(ASK_QUESTION_DENY_REASON, host);
  if (isChatQuestionBarred()) return denyTool(CHAT_QUESTION_DENY_REASON, host);
  return "{}";
}
function permissionGate() {
  return isChatQuestionBarred() ? allowPermission(host) : "{}";
}
function chatQuestionBlockReason(blockCount) {
  if (blockCount > 1) {
    return `Closing question still in chat (reminder ${blockCount}/${MAX_QUESTION_GATE_BLOCKS}): chatQuestions=never \u2014 default it or state it as \`Open:\`, and end on a report.`;
  }
  return `Do not end the turn on a question: the user set chatQuestions=never, so nothing is asked in chat. Take the best-effort default for each question and list it as \`Defaulted: <question> \u2192 <choice> (<reason>)\`, carry on with the work it unblocks, and state a decision only the user may make (merging, paying, posting publicly, deleting data, waiving a failing test) as \`Open: <decision>\`, left undone. End the turn on that report.`;
}
function questionGate() {
  const state = readState(sessionId);
  const activeSlots = findActiveMuggleSlots(sessionId, input.cwd);
  const isQuestionBarredInChat = isChatQuestionBarred();
  const isQuestionEnding = (activeSlots.length > 0 || isQuestionBarredInChat) && closingMessageEndsOnQuestion(closingAssistantText());
  const transcriptTail = isQuestionEnding && activeSlots.length > 0 && input.transcript_path ? readFileTail(input.transcript_path, REWAKE_TRANSCRIPT_TAIL_BYTES) : null;
  const decision = questionGateDecision(state, {
    isSlotActive: activeSlots.length > 0,
    isChatQuestionBarred: isQuestionBarredInChat,
    isQuestionEnding,
    isDecisionPostedThisTurn: transcriptTail !== null && isDecisionCarriedThisTurn(activeSlots, transcriptTail, isChatChannelOpen())
  });
  if (decision.action === "none" /* None */) {
    if ((state.questionGateBlockCount ?? 0) > 0) recordGateBlock("questionGateBlockCount", 0);
    return "{}";
  }
  if (decision.action !== "block" /* Block */) return "{}";
  recordGateBlock("questionGateBlockCount", decision.blockCount);
  if (activeSlots.length === 0) return blockStop(chatQuestionBlockReason(decision.blockCount), host);
  const postCommand = `muggle decision post --slot ${activeSlots[0]} --repo <owner/repo> --pr <n> --id <decisionId> --question "<one line>" --option "<choice 1> \u2014 <what picking it does>" --option "<choice 2> \u2014 <what picking it does>" [--default <n> --default-after 24h] --blocks <directive>`;
  const reason = decision.blockCount === 1 ? `Do not end the turn on a question. A muggle-do slot is active, so nobody is at the terminal to answer and the watch service never wakes a session waiting on its user: the PR would idle. Put the question on the PR with \`${postCommand}\`, keep working on everything it does not block, and end the turn with a report. The watcher resumes the blocked work when the decision is answered on the PR.` : `Closing question still in the session (reminder ${decision.blockCount}/${MAX_QUESTION_GATE_BLOCKS}): post it with \`muggle decision post\` and end on a report.`;
  return blockStop(reason, host);
}
function pluginScriptsDir() {
  const pluginRoot = process.env.CLAUDE_PLUGIN_ROOT ?? process.env.CURSOR_PLUGIN_ROOT;
  return pluginRoot ? join(pluginRoot, "scripts") : dirname(process.argv[1]);
}
function tasteCheckGate() {
  if (host !== "codex" /* Codex */) return "{}";
  const gateRun = spawnSync(process.execPath, [join(pluginScriptsDir(), TASTE_CHECK_SCRIPT_NAME), "gate" /* Gate */], {
    input: rawPayload,
    encoding: "utf-8",
    timeout: TASTE_CHECK_GATE_TIMEOUT_MS,
    windowsHide: true
  });
  return gateRun.status === 0 && gateRun.stdout.trim() ? gateRun.stdout : "{}";
}
function tasteCheckDeliver() {
  const sessionPaths = getTasteCheckSessionPaths(getDataDir(), sessionId);
  try {
    const deliveredText = readFileSync(sessionPaths.undeliveredPath, "utf-8");
    rmSync(sessionPaths.undeliveredPath, { force: true });
    return envelope(input.hook_event_name ?? "PostToolUse", deliveredText, host);
  } catch {
    return "{}";
  }
}
function startTurnEndTasteCheck() {
  try {
    const sessionPaths = getTasteCheckSessionPaths(getDataDir(), sessionId);
    writeTasteCheckRequest(sessionPaths, {
      sessionId,
      trigger: "TurnEnd" /* TurnEnd */,
      ...input.cwd === void 0 ? {} : { cwd: input.cwd },
      ...input.transcript_path === void 0 ? {} : { transcriptPath: input.transcript_path },
      ...input.last_assistant_message === void 0 ? {} : { lastAssistantMessage: input.last_assistant_message },
      host
    });
    const child = spawn(process.execPath, [join(pluginScriptsDir(), TASTE_CHECK_SCRIPT_NAME), "check" /* Check */, sessionPaths.requestPath], {
      detached: true,
      stdio: "ignore",
      windowsHide: true
    });
    child.on("error", () => void 0);
    child.unref();
    return sessionPaths.requestPath;
  } catch {
    return void 0;
  }
}
function awaitTurnEndTasteCheck(requestPath, deadline) {
  for (; ; ) {
    const outcome = takeTasteCheckTurnEndOutcome(requestPath);
    if (outcome) {
      if (!outcome.isHolding) return "";
      setTasteCheckMarker(getTasteCheckSessionPaths(getDataDir(), sessionId).undeliveredPath);
      return outcome.holdText;
    }
    if (Date.now() >= deadline) return "";
    waitSync(TASTE_CHECK_REWAKE_POLL_MS);
  }
}
function runFiringGates() {
  const gateOutputs = process.argv.slice(3).map((firingSubcommand) => {
    try {
      return (handlers[firingSubcommand] ?? (() => "{}"))();
    } catch {
      return "{}";
    }
  });
  return mergeHookOutputs(gateOutputs, host);
}
var handlers = {
  run: runFiringGates,
  "pr-opened": prOpened,
  "capability-claim-gate": capabilityClaimGate,
  "pr-terminal": prTerminal,
  "offer-ran": offerRan,
  "record-tests": recordTests,
  "record-delegation": recordDelegation,
  "e2e-gate": e2eGate,
  "terminal-gate": terminalGate,
  [WATCH_GATE_SUBCOMMAND]: watchGate,
  "watch-follow-through-gate": watchFollowThroughGate,
  "reaped-work-gate": reapedWorkGate,
  "build-followthrough-gate": buildFollowthroughGate,
  "build-after-design-gate": buildAfterDesignGate,
  "walkthrough-gate": walkthroughGate,
  "record-comment-replies": recordCommentReplies,
  "comment-reply-gate": commentReplyGate,
  "report-gate": reportGate,
  "walkthrough-heading-gate": walkthroughHeadingGate,
  "resolve-gate": resolveGate,
  "draft-pr-gate": draftPrGate,
  "lease-bypass-gate": leaseBypassGate,
  "brain-leak-gate": brainLeakGate,
  "build-router": buildRouter,
  "skill-stages": skillStages,
  "record-stage-read": recordStageRead,
  "record-stage-signals": recordStageSignals,
  "classify-gate": classifyGate,
  "walkthrough-rerun-notice": walkthroughRerunNotice,
  "walkthrough-progress-update": walkthroughProgressUpdate,
  "stage-gate": stageGate,
  "debug-path-gate": debugPathGate,
  "ask-question-gate": askQuestionGate,
  "question-gate": questionGate,
  "permission-gate": permissionGate,
  [TASTE_CHECK_GATE_SUBCOMMAND]: tasteCheckGate,
  [TASTE_CHECK_DELIVER_SUBCOMMAND]: tasteCheckDeliver
};
var jobArgs = process.argv.slice(3);
function scanWalkthroughsJob() {
  const scannedSessionId = jobArgs[0] ?? "unknown";
  const startedAt = Date.now();
  const state = readState(scannedSessionId);
  const scan2 = scanForOwedWalkthroughs(state, resolveWalkthroughScope(state, resolveTreeChange(process.cwd())));
  writeWalkthroughScan(scannedSessionId, {
    prsHandled: state.prsHandled,
    owed: scan2.owed,
    verified: scan2.verified,
    startedAt
  });
  return "{}";
}
function reserveWalkthroughCommentJob() {
  const [prUrl] = jobArgs;
  if (prUrl) reserveWalkthroughComment(prUrl);
  return "{}";
}
function settleWalkthroughSkippedJob() {
  const [prUrl, codeOrSessionId, detail] = jobArgs;
  const code = E2E_SKIP_CODES.find((skipCode) => skipCode === codeOrSessionId);
  const sessionState = code || !codeOrSessionId ? void 0 : readState(codeOrSessionId);
  if (prUrl && sessionState?.e2eSkipDeclaration && !isPrOfSkipChange(sessionState, prUrl)) {
    return JSON.stringify({ settled: false, reason: SKIP_DECLARED_FOR_ANOTHER_CHANGE_REASON });
  }
  const skip = code ? { code, detail: detail ?? "" } : sessionState?.e2eSkipDeclaration;
  if (!prUrl || !skip) return JSON.stringify({ settled: false, reason: "no accepted E2E skip to settle" });
  settleWalkthroughCommentAsSkipped(prUrl, skip.code, skip.detail);
  return JSON.stringify({ settled: isWalkthroughSettledOnPr(prUrl) });
}
function settleBranchWalkthroughSkippedJob() {
  const [codeArg, detail] = jobArgs;
  const code = E2E_SKIP_CODES.find((skipCode) => skipCode === codeArg);
  if (!code) return "{}";
  const prUrl = defaultPrWalkthroughLookup.branchPrUrl();
  if (prUrl) settleWalkthroughCommentAsSkipped(prUrl, code, detail ?? "");
  return "{}";
}
function settleWalkthroughNoAppLogicChangeJob() {
  const [detail] = jobArgs;
  const prUrl = defaultPrWalkthroughLookup.branchPrUrl();
  if (prUrl && detail) settleWalkthroughCommentForNoAppLogicChange(prUrl, detail);
  return "{}";
}
function noteWalkthroughRerunJob() {
  updateEachDistinctPr(findProgressPrUrls(), (prUrl) => noteE2eRunStarted(prUrl));
  return "{}";
}
function noteWalkthroughProgressJob() {
  const finished = parseProgressCase(jobArgs[0]);
  if (finished) updateEachDistinctPr(findProgressPrUrls(), (prUrl) => noteE2eCaseFinished(prUrl, finished));
  return "{}";
}
function scanWatchPrStatesJob() {
  const scannedSessionId = jobArgs[0] ?? "unknown";
  const state = readState(scannedSessionId);
  const previousScan = readPrStateScan(scannedSessionId);
  const awaitingPrUrls = prsAwaitingStateScan(unwatchedPrs(state), state, previousScan);
  if (awaitingPrUrls.length === 0) return "{}";
  const freshScan = scanProviderPrStates(awaitingPrUrls);
  writePrStateScan(scannedSessionId, { states: { ...previousScan?.states, ...freshScan.states } });
  return "{}";
}
function commitDeferredStateJob() {
  commitDeferredSessionState(jobArgs[0] ?? "unknown");
  return "{}";
}
var backgroundJobs = {
  ["scan-walkthroughs" /* ScanWalkthroughs */]: scanWalkthroughsJob,
  ["reserve-walkthrough-comment" /* ReserveWalkthroughComment */]: reserveWalkthroughCommentJob,
  ["settle-walkthrough-skipped" /* SettleWalkthroughSkipped */]: settleWalkthroughSkippedJob,
  ["settle-branch-walkthrough-skipped" /* SettleBranchWalkthroughSkipped */]: settleBranchWalkthroughSkippedJob,
  ["settle-walkthrough-no-app-logic-change" /* SettleWalkthroughNoAppLogicChange */]: settleWalkthroughNoAppLogicChangeJob,
  ["note-walkthrough-rerun" /* NoteWalkthroughRerun */]: noteWalkthroughRerunJob,
  ["note-walkthrough-progress" /* NoteWalkthroughProgress */]: noteWalkthroughProgressJob,
  ["scan-watch-pr-states" /* ScanWatchPrStates */]: scanWatchPrStatesJob,
  ["commit-deferred-state" /* CommitDeferredState */]: commitDeferredStateJob
};
function waitSync(milliseconds) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}
function awaitSyncHookOutcome(hookEventName) {
  const anchor = transcriptAnchor(
    hookEventName === "Stop" ? { ...input, last_assistant_message: closingAssistantText() } : input
  );
  const transcriptPath = input.transcript_path;
  if (!anchor || !transcriptPath) return "unrecorded" /* Unrecorded */;
  const deadline = Date.now() + REWAKE_OUTCOME_WAIT_MS;
  for (; ; ) {
    const transcriptTail = readFileTail(transcriptPath, REWAKE_TRANSCRIPT_TAIL_BYTES) ?? "";
    const outcome = findSyncHookOutcome(transcriptTail, hookEventName, anchor);
    if (outcome !== "unrecorded" /* Unrecorded */ || Date.now() >= deadline) return outcome;
    waitSync(REWAKE_OUTCOME_POLL_MS);
  }
}
function readGuardrailScript(scriptName) {
  try {
    return readFileSync(join(pluginScriptsDir(), scriptName), "utf-8");
  } catch {
    return null;
  }
}
function reconcileCancelledRecorders() {
  const transcriptPath = input.transcript_path;
  if (!transcriptPath) return;
  const transcriptTail = readFileTail(transcriptPath, REWAKE_TRANSCRIPT_TAIL_BYTES) ?? "";
  for (const event of findCancelledRecorderEvents(transcriptTail, input, readReconciledRecord(sessionId))) {
    const subcommands = recorderSubcommands(event.command, readGuardrailScript);
    if (subcommands.length > 0) {
      spawnSync(process.execPath, [...process.execArgv, process.argv[1], "run", ...subcommands], {
        input: JSON.stringify(event.replayPayload),
        timeout: RECONCILE_REPLAY_TIMEOUT_MS,
        windowsHide: true,
        stdio: ["pipe", "ignore", "ignore"]
      });
    }
    writeReconciledRecord(sessionId, event.recordUuid);
  }
}
function rewake() {
  const hookEventName = input.hook_event_name ?? "";
  const tasteCheckDeadline = Date.now() + TASTE_CHECK_REWAKE_WAIT_MS;
  const tasteCheckRequestPath = hookEventName === "Stop" && process.argv.slice(3).includes(TASTE_CHECK_GATE_SUBCOMMAND) ? startTurnEndTasteCheck() : void 0;
  const gatesText = rewakeGates(hookEventName);
  const tasteCheckText = tasteCheckRequestPath ? awaitTurnEndTasteCheck(tasteCheckRequestPath, tasteCheckDeadline) : "";
  return [gatesText, tasteCheckText].filter((wakeText) => wakeText).join("\n\n");
}
function rewakeGates(hookEventName) {
  if (hookEventName === "Stop") reconcileCancelledRecorders();
  const outcome = awaitSyncHookOutcome(hookEventName);
  const savedOutput = takeSyncHookOutput(sessionId, hookEventName, payloadDigest(rawPayload));
  if (outcome === "delivered" /* Delivered */) {
    if (!savedOutput || rewakeMessage(hookEventName, savedOutput.hookOutput)) return "";
  } else {
    const lateText = rewakeMessage(hookEventName, savedOutput ? savedOutput.hookOutput : runFiringGates());
    if (lateText) return lateText;
  }
  const isWatchGateFiring = process.argv.slice(3).includes(WATCH_GATE_SUBCOMMAND);
  return hookEventName === "Stop" && isWatchGateFiring ? deferredWatchRewake() : "";
}
function deferredWatchRewake() {
  const state = readState(sessionId);
  const unwatchedPrUrls = unwatchedPrs(state);
  const deadline = Date.now() + WATCH_SCAN_WAIT_MS;
  let prStateScan = readPrStateScan(sessionId);
  while (prsDeferredForStateScan(unwatchedPrUrls, state, prStateScan).length > 0 && Date.now() < deadline) {
    waitSync(REWAKE_OUTCOME_POLL_MS);
    prStateScan = readPrStateScan(sessionId);
  }
  const owedWatchPrUrls = resolveOwedWatchPrs(withoutDelegatedPrs(unwatchedPrUrls, state, Date.now()), state, prStateScan);
  if (owedWatchPrUrls.length === 0) return "";
  return rewakeMessage("Stop", watchGate(), WATCH_SCAN_REWAKE_PREFIX);
}
function saveSyncHookOutput(hookOutput) {
  const hookEventName = input.hook_event_name ?? "";
  if (!REWAKE_HOOK_EVENTS.includes(hookEventName)) return;
  try {
    writeSyncHookOutput(sessionId, hookEventName, { payloadDigest: payloadDigest(rawPayload), hookOutput });
  } catch {
  }
}
if (sub === REWAKE_SUBCOMMAND) {
  const rewakeText = rewake();
  if (rewakeText) {
    process.stderr.write(rewakeText);
    process.exitCode = 2;
  }
} else {
  const runSubcommand = isBackgroundJob(sub) ? backgroundJobs[sub] : handlers[sub] ?? (() => "{}");
  const hookOutput = runSubcommand();
  if (!isBackgroundJob(sub)) saveSyncHookOutput(hookOutput);
  process.stdout.write(hookOutput);
}
