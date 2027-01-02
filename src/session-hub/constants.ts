/** Version of the neutral session form every segment and handoff carries. */
export const NEUTRAL_FORM_VERSION = 1;

/** HKDF info string that binds a derived envelope key to Session Hub's first envelope format. */
export const ENVELOPE_HKDF_INFO = "muggle-session-hub/v1";

/** First byte of every sealed envelope. */
export const ENVELOPE_FORMAT_BYTE = 0x01;

/** Lengths, in bytes, of the envelope's parts. */
export const ENVELOPE_KEY_BYTES = 32;
export const ENVELOPE_NONCE_BYTES = 12;
export const ENVELOPE_TAG_BYTES = 16;

/** DER header of a PKCS#8 X25519 private key; the raw 32-byte key follows it. */
export const X25519_PKCS8_PREFIX = Buffer.from("302e020100300506032b656e04220420", "hex");

/** AES mode envelopes are sealed with. */
export const ENVELOPE_CIPHER = "aes-256-gcm";

/** Largest plaintext of one archive segment, kept well under the archive's per-document limit once sealed. */
export const SEGMENT_MAX_PLAINTEXT_BYTES = 512 * 1024;

/** Appended to text cut to fit one segment. */
export const OVERSIZE_TEXT_MARKER = " [cut to fit the archive]";

/** Longest session title, taken from the first user message. */
export const SESSION_TITLE_MAX_CHARS = 80;

/** Folder under the Muggle data dir that holds Session Hub's files. */
export const SESSION_HUB_DIR_NAME = "session-hub";
export const MACHINE_SETTINGS_FILE_NAME = "machine.json";
export const SYNC_STATE_FILE_NAME = "sync-state.json";
export const HANDOFFS_DIR_NAME = "handoffs";
export const BRIEF_FILE_NAME = "brief.md";
export const TRANSCRIPT_FILE_NAME = "transcript.md";

/** File mode for files holding a private key. */
export const PRIVATE_FILE_MODE = 0o600;

/** A session id inside a session file name. */
export const SESSION_ID_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/** Codex rollouts live in `sessions/YYYY/MM/DD/rollout-<local stamp>-<uuidv7>.jsonl`. */
export const CODEX_ROLLOUT_FILE_PATTERN = /^rollout-.+\.jsonl$/;
export const CODEX_ROLLOUT_PREFIX = "rollout-";

/** Versions written into rebuilt sessions; the 2027-01-01 conversion proof resumed with these. */
export const REBUILT_CODEX_CLI_VERSION = "0.180.0";
export const REBUILT_CLAUDE_LINE_VERSION = "2.1.352";

/** Codex user messages that open with these carry harness context, not something the user typed. */
export const CODEX_HARNESS_CONTEXT_PREFIXES = ["<environment_context>", "<user_instructions>", "<permissions", "# AGENTS.md instructions"];

/** Content kinds Codex tags a typed user message with. */
export const CODEX_USER_TEXT_KINDS = ["user.text", "unknown"];

/** User text a rebuilt Codex turn carries when the source opened with an assistant turn. */
export const NO_USER_MESSAGE_TEXT = "[no user message]";

/** Prefixes of the text a tool call and its result flatten to. */
export const TOOL_CALL_TEXT_PREFIX = "[tool call";
export const TOOL_RESULT_TEXT_PREFIX = "[tool result";

/** Claude Code content blocks that count as reasoning. */
export const CLAUDE_REASONING_BLOCK_TYPES = ["thinking", "redacted_thinking"];

/** Commands a prepared session is resumed or started with. */
export const CLAUDE_RESUME_COMMAND = "claude --resume";
export const CODEX_RESUME_COMMAND = "codex resume";
export const CLAUDE_START_COMMAND = "claude";
export const CODEX_START_COMMAND = "codex";

/** Prompt a Briefed session starts from; the brief path follows it. */
export const BRIEFED_START_PROMPT = "Read the brief at";

/** Routes of the archive API, under the prompt service's protected v1 router. */
export const ARCHIVE_API_PREFIX = "/v1/protected/session-hub";

/** Time limit of one archive API call. */
export const ARCHIVE_REQUEST_TIMEOUT_MS = 30_000;

/** Time limit of one read-only git probe. */
export const GIT_PROBE_TIMEOUT_MS = 5_000;

/** Longest a single sync pass spends before leaving the rest for the next tick. */
export const SYNC_PASS_TIME_LIMIT_MS = 60_000;

/** What `enable` says when the phone has not created the archive key. */
export const ARCHIVE_KEY_MISSING_MESSAGE = "No archive key yet: open Session Hub on the phone and sign in first, then run this again.";
