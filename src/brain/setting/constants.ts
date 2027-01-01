/** The store's file name in the Muggle home directory. */
export const BRAIN_SETTING_FILE_NAME = "brain.json";

/** Shape version written to the store. */
export const BRAIN_SETTING_VERSION = 1;

/** How long a write waits for another process writing the store. */
export const BRAIN_SETTING_LOCK_WAIT_MS = 2_000;

/** Instruction files read for the brain line, in order. */
export const INSTRUCTION_FILE_NAMES = ["AGENTS.md", "CLAUDE.md"] as const;

/** Largest instruction file read. */
export const MAX_INSTRUCTION_FILE_BYTES = 1_048_576;

/** `Muggle Brain: <place>` on its own line, as a bullet or in bold or not. */
export const INSTRUCTION_LINE = /^\s*(?:[-*+]\s+)?(?:\*\*|__)?Muggle Brain(?:\*\*|__)?:(?:\*\*|__)?\s*(\S.*)$/i;

/** A value wrapped in backticks, in angle brackets, or as a Markdown link. */
export const WRAPPED_PLACE = /^(?:`([^`]+)`|<([^>]+)>|\[[^\]]*\]\(([^)]+)\))/;

/** Start of an unwrapped value that reads as a location rather than as prose. */
export const PLACE_START = /^(?:[\\/]|(?:~|\.{1,2})[\\/]|[A-Za-z]:[\\/])/;

/** Longest location read; anything longer is refused before it is matched. */
export const MAX_PLACE_LENGTH = 4_096;

/** A remote with no scheme, `[user@]host:path`, with its host and path. */
export const SCHEMELESS_REMOTE = /^(?:[^@\s/]+@)?([^@:\s/\\]{2,}):(?!\/\/)\/*(.+)$/;

/** {@link SCHEMELESS_REMOTE} limited to what is safe to hand to git: no option-like part, no credentials. */
export const SCHEMELESS_GIT_LOCATION = /^(?:([A-Za-z0-9_][\w.-]*)@)?([A-Za-z0-9][A-Za-z0-9.-]*):(?![\\/:])(.+)$/;

/** Schemes a git location may use; others can run programs (`ext::`) or are unencrypted. */
export const GIT_LOCATION_SCHEME = /^(?:https|ssh):\/\//i;

/** A host that cannot be taken for a command-line option. */
export const SAFE_HOST = /^[A-Za-z0-9][A-Za-z0-9.-]*$/;

/** A login name that cannot be taken for a command-line option. */
export const SAFE_LOGIN = /^[A-Za-z0-9_][\w.-]*$/;

/** One part of a repository's path; a percent-encoded one could read differently to git or the host. */
export const SAFE_REPOSITORY_SEGMENT = /^(?!-)(?!\.{1,2}$)[^\s\\:?#%]+$/;

/** A scheme, a remote helper or a host before any folder separator. */
export const SCHEME_LIKE_PREFIX = /^[^\\/]{2,}:/;

/** A Windows drive prefix. */
export const DRIVE_PREFIX = /^[A-Za-z]:/;

/** A Windows device path, such as `\\.\pipe\x`. */
export const DEVICE_PATH = /^[\\/]{2}[?.][\\/]/;

/** Start of a network or device path, on any system. */
export const NETWORK_PATH_START = /^[\\/]{2}/;

/** SSH-over-HTTPS hosts, and the host each one stands for. */
export const HOST_ALIASES: Readonly<Record<string, string>> = {
  "ssh.github.com": "github.com",
  "altssh.gitlab.com": "gitlab.com",
  "altssh.bitbucket.org": "bitbucket.org",
};

/** Hosts where the first part of a repository's path is its owner; elsewhere everything before the name is. */
export const OWNER_FIRST_HOSTS: ReadonlySet<string> = new Set(["github.com", "gitlab.com", "bitbucket.org"]);

/** The host where a repository's path is always `owner/name`. */
export const TWO_PART_HOST = "github.com";
