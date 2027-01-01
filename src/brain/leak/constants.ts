/** Longest one git command reading a push may take, cut further inside a hook. */
export const PUSH_READ_TIMEOUT_MS = 120_000;

/** File in the Muggle home directory holding the pushes a check let through. */
export const PUSH_PASSES_FILE_NAME = "brain-push-passes.json";

/** How long a checked push need not be read again. */
export const PUSH_PASS_MS = 60 * 60_000;

/** Characters looked at before a match to tell what precedes it. */
export const LOOKBEHIND_CHARACTERS = 200;

/** What may precede a repository's `owner/name`: nothing that continues a path or a name. */
export const BARE_REPOSITORY_START = /(?:^|[^\w./@-])$/;

/** A host, a URL or an API path before a repository's `owner/name`. */
export const HOSTED_REPOSITORY_START = /(?:[\w-]\.[\w-]+(?::\d+)?[/:]+(?:repos\/)?|:\/\/\S*\/|(?:^|[^\w./@-])repos\/)$/;

/** What may precede a folder's path or a name. */
export const PATH_START = /(?:^|[^\p{L}\p{N}_.~-])$/u;
export const NAME_START = /(?:^|[^\p{L}\p{N}])$/u;

/** What may not follow a repository or folder, because it makes another name of it. */
export const LONGER_NAME = /^(?:[\p{L}\p{N}_-]|\.(?!git(?![\p{L}\p{N}_-]))[\p{L}\p{N}_])/u;
export const LONGER_WORD = /^[\p{L}\p{N}]/u;

/** Percent-encoded characters in a row. */
export const PERCENT_ENCODED = /(?:%[0-9a-f]{2})+/gi;

/** Spaces, hyphens and formatting between the words of a name. */
export const NAME_GAPS = /[\s_\-–—*`"']+/g;

/** Words that, alone or together, name any knowledge base and so give none away. */
export const GENERIC_NAME_WORDS: ReadonlySet<string> = new Set([
  "a", "and", "base", "brain", "company", "decisions", "design", "designs", "dev", "doc", "docs", "document", "documentation",
  "documents", "engineering", "facts", "handbook", "internal", "knowledge", "knowledgebase", "my", "notes", "our", "private", "product",
  "project", "public", "shared", "specs", "team", "the", "wiki", "work",
]);

/** Extensions of files read by people, where a quote matters. */
export const PROSE_EXTENSIONS: ReadonlySet<string> = new Set([".md", ".markdown", ".mdx", ".txt", ".rst", ".adoc"]);

/** The requirements line where brain documents begin to be named; nothing from it on is the user's own wording. */
export const RELIED_ON_LINE = /^[\s*_-]*Relied on\b/im;

/** Slot file holding the user's request. */
export const REQUIREMENTS_FILE_NAME = "requirements.md";

/** Most matches of one kind a refusal names per text. */
export const MAX_FINDINGS_PER_TEXT = 5;

/** Longest matched passage a refusal shows. */
export const MAX_MATCHED_CHARACTERS = 200;
