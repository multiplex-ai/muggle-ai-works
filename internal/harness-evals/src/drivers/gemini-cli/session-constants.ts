/** Gemini CLI's executable. */
export const GEMINI_CLI_EXECUTABLE = "gemini";

/** Lists every configured server and tries to connect each one. */
export const GEMINI_MCP_LIST_ARGS: readonly string[] = ["mcp", "list"];

/** Flags after `-p <prompt>`: newline-delimited JSON events, every tool auto-approved. */
export const GEMINI_HEADLESS_FLAGS: readonly string[] = ["-o", "stream-json", "--approval-mode=yolo"];

/** Gemini CLI's API-key credential. */
export const GEMINI_API_KEY_ENV_VAR = "GEMINI_API_KEY";

/**
 * Where Gemini CLI keeps per-folder trust decisions; an untrusted folder starts no MCP server
 * (google-gemini/gemini-cli docs/cli/trusted-folders.md).
 */
export const GEMINI_TRUSTED_FOLDERS_SEGMENTS: readonly string[] = [".gemini", "trustedFolders.json"];
