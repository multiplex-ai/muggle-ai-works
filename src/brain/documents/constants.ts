/** Folder in the Muggle home directory holding Muggle's own copies of git brains. */
export const GIT_COPIES_FOLDER_NAME = "brain-copies";

/** Folder in the Muggle home directory holding hashes of wording seen in each brain. */
export const QUOTES_FOLDER_NAME = "brain-quotes";

/** File in the Muggle home directory recording which slot wrote which document. */
export const WRITTEN_DOCUMENTS_FILE_NAME = "brain-written.json";

/** How long a write waits for another process writing the same record. */
export const DOCUMENT_RECORD_LOCK_WAIT_MS = 2_000;

/** Longest one contact with a git host may take. */
export const GIT_NETWORK_TIMEOUT_MS = 30_000;

/** Longest one git command on Muggle's own copy may take. */
export const GIT_LOCAL_TIMEOUT_MS = 10_000;

/** How long opening waits for another process updating the same copy; longer than one fetch. */
export const GIT_COPY_LOCK_WAIT_MS = 35_000;

/** Most output one git command may print. */
export const GIT_MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

/** Most document bytes read by one git command. */
export const GIT_BATCH_BYTES = 16 * 1024 * 1024;

/** Protocols a brain is fetched over; others can run programs or are unencrypted. */
export const GIT_NETWORK_PROTOCOLS = "https:ssh";

/** Ref in Muggle's own copy holding the remote's default branch. */
export const GIT_COPY_REF = "refs/muggle/brain";

/** Variables starting `GIT_` that git keeps: the user's own network and identity setup. */
export const KEPT_GIT_VARIABLE = /^GIT_(?:SSH|SSH_COMMAND|SSH_VARIANT|SSL_\w+|HTTP_\w+|PROXY_\w+|EXEC_PATH|CONFIG_GLOBAL|CONFIG_SYSTEM|CONFIG_NOSYSTEM)$/i;

/** One `ls-tree -l` entry of an ordinary file, with its object, size and path; links and submodules do not match. */
export const GIT_TREE_FILE = /^100\d{3} blob ([0-9a-f]+) +(\d+)\t([\s\S]+)$/;

/** Largest document read or written. */
export const MAX_DOCUMENT_BYTES = 1024 * 1024;

/** Most documents one brain lists. */
export const MAX_DOCUMENTS = 5_000;

/** Deepest folder level searched, the root being zero. */
export const MAX_DOCUMENT_DEPTH = 12;

/** Most different words one search looks for. */
export const MAX_SEARCH_TERMS = 20;

/** Most documents one search returns. */
export const MAX_SEARCH_HITS = 10;

/** Longest excerpt a search shows. */
export const MAX_EXCERPT_CHARACTERS = 200;

/** Words in a row that count as a quote. */
export const QUOTE_WORD_COUNT = 10;

/** Most hashes kept per brain; the oldest are dropped first. */
export const MAX_QUOTE_HASHES = 300_000;

/** One word; scripts written without spaces count by the character. */
export const QUOTE_WORD = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|(?:(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])[\p{L}\p{M}\p{N}])+(?:'\p{L}+)*/gu;

/** A Markdown link's target, which a reader copying the sentence does not see. */
export const MARKDOWN_LINK_TARGET = /\]\([^)\s\]]*(?:\s+"[^"]*")?\)/g;

/** Text shaped like a key or password, tested one line at a time; repeats are bounded so a long line stays fast. */
export const SECRET_PATTERNS: readonly RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY/,
  // A named value counts only when it mixes letters and digits, so "token: required" stays writable.
  /(?<![A-Za-z])(?:password|passwd|pwd|passphrase|secret|token|credential|(?:api|access|secret|private)[ _-]?key)s?["'`*_]*\s*[:=|]\s*["'`*_]*(?![<${[(]|https?:)(?=\S{0,200}\d)(?=\S{0,200}[A-Za-z])[^\s|"'`]{8,}/i,
  /(?<![A-Za-z])(?:password|passwd|pwd|passphrase)\s+is\s+["'`*_]*(?![<${[(]|https?:)(?=\S{0,200}\d)(?=\S{0,200}[A-Za-z])[^\s|"'`]{8,}/i,
  /\beyJ[\w-]{8,}\.[\w-]{8,}\./,
  /\bbearer\s+(?=\S{0,200}\d)[\w.~+/=-]{16,}/i,
  /\b[a-z][a-z0-9+.-]{0,20}:\/\/[^\s/:@<]{1,200}:(?![<${])[^\s/@]{1,200}@/i,
  /\b[spr]k_(?:live|test)_[A-Za-z0-9]{8,}/,
  /\bsk-(?=[\w-]{0,200}\d)[\w-]{16,}/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/,
  /\bgithub_pat_\w{20,}/,
  /\bglpat-[\w-]{20,}/,
  /\bxox[abeprs]-[A-Za-z0-9-]{10,}/,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
  /\bAIza[\w-]{35}/,
  /\bnpm_[A-Za-z0-9]{36}/,
];
