/** The agent type a hook payload carries inside one of Muggle's own agents, bare or plugin-namespaced. */
export const MUGGLE_AGENT_TYPE = /^muggle:|(?:^|:)(?:do-runner|acceptance-tester)$/;

/** The Muggle-use marker's contents when only a Muggle agent, not the session itself, invoked a skill. */
export const MUGGLE_AGENT_USE_MARKER = '{"isMuggleAgent":true}';

/** A `state.md` line naming the cycle's branch, or a wave's branches: `- Branch: users/me/x (web), users/me/y (api)`. */
export const SLOT_BRANCH_LINES = /^\s*[-*]?\s*(?:\*\*)?Branch(?:\*\*)?:(?:\*\*)?[ \t]*(.+)$/gim;

/** What separates the branch names, and the notes beside them, on a slot's branch line. */
export const SLOT_BRANCH_SEPARATOR = /[\s,`()]+/;

/** A `cd` destination the shell computes rather than reads as written. */
export const COMPUTED_DIRECTORY = /[$`*?]|^~/;

/** Git Bash's spelling of a Windows path, `/c/repo`, capturing the drive letter and the rest. */
export const GIT_BASH_PATH = /^\/([A-Za-z])(?:\/(.*))?$/;

/** The programs a shell changes directory with. */
export const CHANGE_DIRECTORY_PROGRAMS: readonly string[] = ["cd", "pushd", "chdir", "set-location", "push-location"];

/** The script that arms a PR's watch, which makes a hand-made PR Muggle's. */
export const WATCH_ARM_COMMAND = /pr-watch-arm\.sh/;

/** The `gh pr` actions whose operand names the PR they publish to. */
export const PR_PUBLISH_ACTIONS: readonly string[] = ["comment", "edit"];

/** A PR operand given as a number: `7` or `#7`. */
export const PR_NUMBER_OPERAND = /^#?(\d+)$/;

/** The `owner/repo` in a GitHub PR's web URL, and its number. */
export const PR_URL_PARTS = /github\.com\/([^/\s]+\/[^/\s]+)\/pull\/(\d+)/;

/** The flag naming a `gh` command's repo, and the repo: `--repo acme/web`, `-R=acme/web`. */
export const REPO_FLAG = /(?:^|\s)(?:--repo|-R)[=\s]+["']?(?:https?:\/\/[^/\s]+\/)?([\w.-]+\/[\w.-]+)/;

/** The `owner/repo` of a REST path editing a comment, which names no PR. */
export const COMMENT_EDIT_REPO = /repos\/([\w.-]+\/[\w.-]+)\/issues\/comments\/\d/;

/** The forward pipeline's first stage file, whose opening means muggle-do is building rather than serving a directive. */
export const BUILD_CYCLE_ENTRY_STAGE = /[\\/]do[\\/]pre-flight\.md$/i;
