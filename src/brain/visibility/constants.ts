/** File in the Muggle home directory holding remembered answers. */
export const VISIBILITY_MEMORY_FILE_NAME = "brain-visibility.json";

/** How long a brain is remembered as not public. */
export const VISIBILITY_MEMORY_MS = 60 * 60_000;

/** Longest one host lookup may take, cut further inside a hook. */
export const VISIBILITY_LOOKUP_TIMEOUT_MS = 10_000;

/** Hosts whose visibility can be looked up. */
export const GITHUB_HOST = "github.com";
export const GITLAB_HOST = "gitlab.com";

/** One part of a repository's path, free of anything the host's CLI would expand. */
export const REPOSITORY_SEGMENT = /^(?!\.{1,2}$)[\w.-]+$/;
