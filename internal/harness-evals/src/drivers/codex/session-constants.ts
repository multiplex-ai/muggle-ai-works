/** Codex's executable when `CODEX_BIN` does not name another, such as the npm package's `bin/codex.js`. */
export const CODEX_DEFAULT_EXECUTABLE = "codex";

/** Overrides the Codex executable an eval launches. */
export const CODEX_BIN_ENV_VAR = "CODEX_BIN";

/** Ceiling on one `codex exec` turn, so a wedged session fails its rep instead of the suite. */
export const CODEX_TURN_TIMEOUT_MS = 10 * 60_000;

/** First line of every config.toml an eval's Codex harness writes; each refuses to overwrite one without it. */
export const CODEX_EVAL_HOME_MARKER = "# Written by a muggle eval harness, which owns this directory.";

/**
 * `codex exec` flags for a headless one-shot. Hook trust: a headless run cannot answer Codex's trust prompt, and
 * without the bypass the tool-call tracer is skipped, and so are the plugin's own hooks.
 */
export const CODEX_HEADLESS_EXEC_FLAGS: readonly string[] = [
  "exec",
  "--json",
  "--skip-git-repo-check",
  "--ephemeral",
  "--dangerously-bypass-hook-trust",
  "--color",
  "never",
];

/** Overrides the sandbox, for a runner where Codex cannot start its own. */
export const CODEX_SANDBOX_ENV_VAR = "MUGGLE_CODEX_SANDBOX";

/** Read-only is the closest match to a Claude Code session, which may look but not act headless. */
export const CODEX_DEFAULT_SANDBOX = "read-only";

/** The variable the tool-call tracer hook reads to find the file it appends each call to. */
export const CODEX_TOOL_CALL_TRACE_ENV_VAR = "MUGGLE_TOOL_CALL_TRACE";

/** The `type` every tracer line carries. */
export const CODEX_TOOL_CALL_TRACE_EVENT_TYPE = "muggle.tool_call";

/** Codex has no skill tool: it opens a skill by reading its SKILL.md, and the directory before it is the skill. */
export const CODEX_SKILL_FILE_PATTERN = /([A-Za-z0-9._:-]+)[\\/]SKILL\.md/;

/** Where a traced call's input carries the path it reads: a shell command, or a file tool's argument. */
export const CODEX_PATH_BEARING_INPUT_KEYS: readonly string[] = ["command", "file_path", "path"];
