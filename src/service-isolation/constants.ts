/**
 * Programs the standing service may start. `claude` restarts and lists
 * sessions, `codex` resumes an idle PR owner, `gh` reads pull requests and arms watches, and `bash` runs the shipped
 * PR watch arm script; the process-table and notification helpers are
 * `powershell.exe`/`where` on Windows and `ps`/`osascript`/`notify-send` elsewhere.
 */
export const SERVICE_EXECUTABLE_ALLOWLIST: readonly string[] = [
  "claude",
  "codex",
  "gh",
  "bash",
  "powershell.exe",
  "where",
  "ps",
  "osascript",
  "notify-send",
];

/** The Windows suffixes a program name is compared without. */
export const EXECUTABLE_SUFFIX_PATTERN = /\.(exe|cmd|bat)$/i;

/** Environment variables a child keeps by exact name; everything else is dropped. */
export const CHILD_ENV_PASSTHROUGH_KEYS: readonly string[] = [
  "PATH",
  "Path",
  "PATHEXT",
  "HOME",
  "USERPROFILE",
  "HOMEDRIVE",
  "HOMEPATH",
  "USERNAME",
  "USERDOMAIN",
  "USER",
  "LOGNAME",
  "APPDATA",
  "LOCALAPPDATA",
  "SystemRoot",
  "SYSTEMROOT",
  "windir",
  "ComSpec",
  "TEMP",
  "TMP",
  "TMPDIR",
  "LANG",
  "LC_ALL",
  "TERM",
  "SHELL",
  "XDG_CONFIG_HOME",
  "XDG_RUNTIME_DIR",
  "DBUS_SESSION_BUS_ADDRESS",
  "ProgramFiles",
  "ProgramFiles(x86)",
  "ProgramW6432",
  "ProgramData",
  "ALLUSERSPROFILE",
  "CommonProgramFiles",
  "SystemDrive",
  "PSModulePath",
  "OS",
  "COMPUTERNAME",
  "NUMBER_OF_PROCESSORS",
  "PROCESSOR_ARCHITECTURE",
  "XDG_DATA_HOME",
  "XDG_STATE_HOME",
  "XDG_CACHE_HOME",
  "DISPLAY",
  "WAYLAND_DISPLAY",
  "HTTPS_PROXY",
  "HTTP_PROXY",
  "NO_PROXY",
  "https_proxy",
  "http_proxy",
  "no_proxy",
];

/**
 * Environment prefixes a child keeps: the agents' and the code host's own
 * configuration (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `GH_CONFIG_DIR`, a token
 * the user chose to export) and Muggle's own switches.
 */
export const CHILD_ENV_PASSTHROUGH_PREFIXES: readonly string[] = ["CLAUDE_", "ANTHROPIC_", "CODEX_", "GH_", "GITHUB_", "MUGGLE_"];

/** Refusals `muggle watch audit` and the control plane list, newest last. */
export const AUDIT_REFUSAL_COUNT = 20;

/** Claude's global config, which caches the account's usage: beside the Claude folder in the home dir unless `CLAUDE_CONFIG_DIR` moves both. */
export const CLAUDE_GLOBAL_CONFIG_FILE_NAME = ".claude.json";

/** The Claude folder under the home dir when `CLAUDE_CONFIG_DIR` is unset. */
export const CLAUDE_CONFIG_DIR_NAME = ".claude";

/** The Codex folder under the home dir when `CODEX_HOME` is unset. */
export const CODEX_HOME_DIR_NAME = ".codex";

/** The environment overrides the agents themselves honour for their folders. */
export const CLAUDE_CONFIG_DIR_ENV = "CLAUDE_CONFIG_DIR";
export const CODEX_HOME_ENV = "CODEX_HOME";

/** What runs outside the path guard: the lock, the scheduler entry, and the steps the tick runs after the guarded pass, each with its own preference. */
export const UNGUARDED_TICK_STEPS: readonly string[] = [
  "the watch lock file (in the Muggle data dir)",
  "install and uninstall of the scheduled entry, which the OS scheduler keeps outside the roots",
  "stack lease reaper (ends idle local E2E leases; stops the services of an ended lease)",
  "taste chat capture (tasteChatCapture)",
  "taste review collection (tasteReviewCollection)",
  "watch quality upload (Muggle telemetry, when telemetry is on)",
];
