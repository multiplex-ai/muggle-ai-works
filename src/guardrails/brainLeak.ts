/**
 * Refuses a command that would publish details of the user's private knowledge base. What gives one away is decided in
 * `src/brain/leak`; this reads what a shell command publishes, and where. Whatever it cannot read counts as unsafe.
 */

import { existsSync, readFileSync, statSync } from "fs";
import { describeLeakCheck } from "../brain/leak/describeLeak.js";
import { locatePush, readPlannedPush, readPushNames } from "../brain/leak/pushContents.js";
import { hasPushPass } from "../brain/leak/pushPasses.js";
import { checkSlotLeak } from "../brain/leak/slotLeak.js";
import { LeakOutcome, PushRefs, TextKind, type LeakTarget, type PushContents, type PushPlan, type PushRequest } from "../brain/leak/types.js";
import { repositoryKeyOfRemote } from "../brain/setting/repositoryKey.js";
import { GITHUB_HOST, GITLAB_HOST } from "../brain/visibility/constants.js";
import { RepositoryVisibility } from "../brain/visibility/types.js";
import { GIT_LOCAL_TIMEOUT_MS } from "../brain/documents/constants.js";
import { boundedChildTimeoutMs } from "../hook-budget/childProcessBudget.js";
import {
  ABSOLUTE_FILE,
  ACCOUNT_POST_CHANGE_VERBS,
  ACCOUNT_POST_FILE_OPTIONS,
  ACCOUNT_POST_GROUPS,
  ACCOUNT_POST_VALUE_OPTIONS,
  API_FILE_FIELD,
  API_SENDING_OPTION,
  API_VALUE_OPTIONS,
  BODY_FILE_OPTION,
  CODE_HOST_PROGRAMS,
  COMMIT_KEEPING_GIT_COMMANDS,
  COMMIT_MUTATION,
  COMMIT_REPOSITORY,
  GRAPHQL_MUTATION_CALL,
  HEREDOC_WRITING_PROGRAMS,
  HOME_PREFIX,
  OUTPUT_REDIRECTION,
  CURRENT_BRANCH_SUBSTITUTION,
  GIT_REMOTE_SETTING,
  GIT_REPOSITORY_OPTION,
  GIT_REPOSITORY_VARIABLE,
  GIT_VALUE_OPTIONS,
  PUBLISHING_GROUPS,
  PUBLISHING_VERBS,
  PUSH_VALUE_OPTIONS,
  SHELL_ASSIGNMENT,
  SHELL_COMPUTED_WORD,
  SHELL_REDIRECTION,
  SHORT_BODY_FILE_OPTION,
  STANDARD_INPUT_FILES,
  VARIABLE_SETTING_PROGRAMS,
} from "./constants.js";
import { locateCommands, wordsFromProgram } from "./locatedCommands.js";
import { readPublishedFile, toFilePath } from "./publishedFiles.js";
import { normalizeProgramName } from "./shellCommands.js";
import { resolveShellPath } from "./shellPath.js";
import { isShellToolCall } from "./shellTool.js";
import type { BrainLeakGateDeps, EarlierStep, HookInput, LocatedCommand } from "./types.js";

const PUSH_ADVICE = "`muggle brain check --push` has no time limit. Once it passes, the same push goes through for an hour.";
const POST_ADVICE =
  "`muggle brain check --repo <owner/repo> --text <file>` has no time limit and says what to reword. If the target is private, its host may only have answered too late: try again.";

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** The value of the first of these options, written `--option value` or `--option=value`. */
function readOption(words: readonly string[], options: readonly string[]): string | undefined {
  for (const [index, word] of words.entries()) {
    if (options.includes(word)) return words[index + 1];
    const assigned = options.find((option) => option.startsWith("--") && word.startsWith(`${option}=`));
    if (assigned) return word.slice(assigned.length + 1);
  }
  return undefined;
}

/** The words that are neither options nor their values. */
function readOperands(words: readonly string[], valueOptions: readonly string[]): string[] {
  const optionsEnd = words.indexOf("--");
  const redirectionAt = words.findIndex((word) => SHELL_REDIRECTION.test(word));
  return words
    .slice(0, redirectionAt < 0 ? undefined : redirectionAt)
    .filter((word, index) => (optionsEnd >= 0 && index > optionsEnd) || !(word.startsWith("-") || valueOptions.includes(words[index - 1])));
}

// --- Posts ---

function isApiPost(words: readonly string[]): boolean {
  const method = readOption(words, ["-X", "--method"])?.toUpperCase() ?? words.find((word) => /^-X\w/.test(word))?.slice(2).toUpperCase();
  const isSending = method === undefined ? words.some((word) => API_SENDING_OPTION.test(word)) : method !== "GET";
  const isGraphqlRead = readOperands(words, API_VALUE_OPTIONS)[0] === "graphql" && !words.some((word) => /mutation|[$`@]|^--input/i.test(word));
  return isSending && !isGraphqlRead;
}

const findPostGroup = (hostWords: readonly string[]): number =>
  hostWords.findIndex((word, index) => index > 0 && (word === "api" || PUBLISHING_GROUPS.includes(word)));

/** Whether a post is a gist or a snippet. */
const isAccountPost = (hostWords: readonly string[]): boolean => ACCOUNT_POST_GROUPS.includes(hostWords[findPostGroup(hostWords)]);

/** Whether a `gh` or `glab` command publishes text. */
function isPost(hostWords: readonly string[]): boolean {
  const groupAt = findPostGroup(hostWords);
  if (groupAt < 0) return false;
  const after = hostWords.slice(groupAt + 1);
  return hostWords[groupAt] === "api" ? isApiPost(after) : after.some((word) => PUBLISHING_VERBS.includes(word));
}

const toTarget = (repositoryKey: string | undefined): LeakTarget => (repositoryKey === undefined ? {} : { repositoryKey: repositoryKey });

/** `owner/name`, `host/owner/name` or a URL as the repository it names. */
function parseRepository(written: string, host: string): LeakTarget {
  if (SHELL_COMPUTED_WORD.test(written)) return {};
  if (/:\/\/|@/.test(written)) return toTarget(repositoryKeyOfRemote(written));
  const segments = written.split("/").length;
  const isHosted = written.split("/")[0].includes(".") && segments > 2;
  return segments < 2 ? {} : { repositoryKey: isHosted ? written : `${host}/${written}` };
}

/** Every repository a working tree knows, since the host's CLI picks among them itself. */
function readOwnRepositories(directory: string | undefined, deps: BrainLeakGateDeps): LeakTarget[] {
  const timeoutMs = boundedChildTimeoutMs(GIT_LOCAL_TIMEOUT_MS);
  if (directory === undefined || timeoutMs === null) return [{}];
  const listed = deps.runGit(["remote", "-v"], { cwd: directory, timeoutMs: timeoutMs });
  const urls = (listed?.exitCode === 0 ? listed.stdout.toString("utf8") : "").split(/\r?\n/).flatMap((line) => /^\S+\t(.+) \(\w+\)$/.exec(line)?.[1] ?? []);
  return urls.length === 0 ? [{}] : [...new Set(urls)].map((url) => toTarget(repositoryKeyOfRemote(url)));
}

/** Where an `api` call posts; undefined when it is the working tree's own repository. */
function readApiTarget(apiWords: readonly string[], host: string): LeakTarget | undefined {
  const endpoint = readOperands(apiWords, API_VALUE_OPTIONS)[0] ?? "";
  const apiHost = readOption(apiWords, ["--hostname"]) ?? host;
  const named = /(?:^|\/)repos\/([^/\s]+\/[^/?\s]+)/.exec(endpoint)?.[1] ?? /(?:^|\/)projects\/([^/?\s]+)/.exec(endpoint)?.[1];
  if (named === undefined) return {};
  if (/^(?:\{owner\}\/\{repo\}|:owner\/:repo|:id|:fullpath)$/.test(named)) return undefined;
  try {
    return parseRepository(decodeURIComponent(named), apiHost);
  } catch {
    return {};
  }
}

function findPostTargets(command: LocatedCommand, hostWords: readonly string[], deps: BrainLeakGateDeps): LeakTarget[] {
  if (isAccountPost(hostWords)) return [{}];
  const assigned = (name: string): string | undefined =>
    [...command.earlierSteps.flatMap(({ words }) => words), ...command.words].filter((word) => word.startsWith(`${name}=`)).at(-1)?.slice(name.length + 1);
  const isGithub = normalizeProgramName(hostWords[0]) === "gh";
  const host = (isGithub ? assigned("GH_HOST") : assigned("GITLAB_HOST")) ?? (isGithub ? GITHUB_HOST : GITLAB_HOST);
  const apiAt = hostWords.indexOf("api");
  if (apiAt === 1) {
    const target = readApiTarget(hostWords.slice(apiAt + 1), host);
    return target ? [target] : readOwnRepositories(command.directory, deps);
  }
  const repository = readOption(hostWords, ["-R", "--repo"]) ?? hostWords.find((word) => /^-R./.test(word))?.slice(2) ?? (isGithub ? assigned("GH_REPO") : undefined);
  if (repository !== undefined) return [parseRepository(repository, host)];
  const subjectUrl = hostWords
    .map((word) => /^(https?:\/\/[^/\s]+\/\S+?)\/(?:-\/)?(?:pull|issues|merge_requests|releases)\/\S+$/.exec(word)?.[1])
    .find((url) => url !== undefined);
  return subjectUrl === undefined ? readOwnRepositories(command.directory, deps) : [parseRepository(subjectUrl, host)];
}

/** The files a gist or snippet command names. */
function listAccountPostFiles(hostWords: readonly string[]): string[] {
  const [verb, ...operands] = readOperands(hostWords.slice(findPostGroup(hostWords) + 1), ACCOUNT_POST_VALUE_OPTIONS);
  const added = readOption(hostWords, ACCOUNT_POST_FILE_OPTIONS);
  return [...operands.slice(ACCOUNT_POST_CHANGE_VERBS.includes(verb) ? 1 : 0), ...(added === undefined ? [] : [added])];
}

/** The body files a post names, standard input left out. */
function listBodyFiles(hostWords: readonly string[]): string[] {
  if (isAccountPost(hostWords)) return listAccountPostFiles(hostWords);
  const isApi = hostWords[1] === "api";
  const files = hostWords.flatMap((word, index) => {
    if (BODY_FILE_OPTION.test(word)) return word.includes("=") ? word.slice(word.indexOf("=") + 1) : (hostWords[index + 1] ?? []);
    if (isApi) return API_FILE_FIELD.exec(word)?.[1] ?? [];
    if (word === SHORT_BODY_FILE_OPTION) return hostWords[index + 1] ?? [];
    return word.startsWith(SHORT_BODY_FILE_OPTION) ? word.slice(SHORT_BODY_FILE_OPTION.length) : [];
  });
  return files.filter((file) => !STANDARD_INPUT_FILES.includes(file));
}

/** The files a command writes by redirection or as `tee`, as they are written. */
function listWrittenFiles(words: readonly string[]): string[] {
  const redirected = words.flatMap((word, index) =>
    OUTPUT_REDIRECTION.test(word) ? (word.replace(OUTPUT_REDIRECTION, "") || words[index + 1] || []) : [],
  );
  const teeWords = wordsFromProgram(words, ["tee"]);
  return teeWords ? [...redirected, ...readOperands(teeWords.slice(1), [])] : redirected;
}

/** The first body file a post names that cannot be read now, when the call does not show its text either. */
function findUnreadBodyFile(command: LocatedCommand, hostWords: readonly string[], deps: BrainLeakGateDeps): string | undefined {
  const { directory } = command;
  const toPath = (file: string): string => toFilePath(file, directory ?? "", deps.homeDirectory);
  return listBodyFiles(hostWords).find((file) => {
    const isPlaced = directory !== undefined || ABSOLUTE_FILE.test(file);
    // `<(…)` arrives as its opening sign.
    if (SHELL_COMPUTED_WORD.test(file.replace(HOME_PREFIX, "")) || file.startsWith("<") || !isPlaced) return true;
    const writers = command.earlierSteps.filter(({ words }) => listWrittenFiles(words).some((written) => toPath(written) === toPath(file)));
    if (writers.length === 0) return !existsSync(toPath(file));
    // What `cat` or `tee` writes from a heredoc is in the call itself.
    return !writers.every(({ words, isFedByHeredoc }) => isFedByHeredoc && wordsFromProgram(words, HEREDOC_WRITING_PROGRAMS) !== undefined);
  });
}

/** The repositories a server-signed commit names in its own words and files; empty for any other post, or one that does more. */
function findCommitTargets({ directory }: LocatedCommand, hostWords: readonly string[], deps: BrainLeakGateDeps): LeakTarget[] {
  const isGraphql = hostWords[1] === "api" && readOperands(hostWords.slice(2), API_VALUE_OPTIONS)[0] === "graphql";
  if (!isGraphql || directory === undefined) return [];
  const files = hostWords.filter((word) => !word.includes("\n")).map((word) => toFilePath(word, directory, deps.homeDirectory));
  const ownText = [
    ...hostWords,
    ...files.filter((file) => statSync(file, { throwIfNoEntry: false })?.isFile()).map((file) => readFileSync(file, "utf8")),
  ].join("\n");
  const mutations = [...ownText.matchAll(GRAPHQL_MUTATION_CALL)].map(([, mutation]) => mutation);
  if (mutations.length === 0 || mutations.some((mutation) => mutation !== COMMIT_MUTATION)) return [];
  return [...ownText.matchAll(COMMIT_REPOSITORY)].map(([, repository]) => parseRepository(repository, GITHUB_HOST));
}

function readPost(command: LocatedCommand, hostWords: readonly string[], script: string, all: LocatedCommand[], deps: BrainLeakGateDeps): PushContents {
  // The whole call: a variable or a heredoc before the post can hold what it publishes.
  const texts = [{ label: "the command", text: [script, ...all.map(({ words }) => words.join(" "))].join("\n"), kind: TextKind.Prose }];
  const contents: PushContents = { targets: findPostTargets(command, hostWords, deps), texts: texts };
  const files = new Set(
    all.flatMap(({ words, directory }) =>
      words
        .slice(1)
        .filter((word) => !word.includes("\n") && (directory !== undefined || ABSOLUTE_FILE.test(word.replace(/^[^=\s]*=@?/, ""))))
        .map((word) => toFilePath(word, directory ?? "", deps.homeDirectory)),
    ),
  );
  try {
    for (const file of files) texts.push(...readPublishedFile(file));
  } catch (error) {
    return { ...contents, unreadReason: messageOf(error) };
  }
  const committed = findCommitTargets(command, hostWords, deps);
  if (committed.length > 0) contents.targets = committed;
  const unread = findUnreadBodyFile(command, hostWords, deps);
  return unread === undefined
    ? contents
    : { ...contents, unreadReason: `${unread} cannot be read before this command runs. Write it in one command, then post it in the next, naming it by its full path.` };
}

// --- Pushes ---

/** A `git push` as a request; undefined when the command is not one. */
function parsePush(gitWords: readonly string[], directory: string): { request: PushRequest; destinations: string[] } | undefined {
  let index = 1;
  let cwd = directory;
  while (gitWords[index]?.startsWith("-")) {
    if (gitWords[index] === "-C") cwd = resolveShellPath(gitWords[index + 1] ?? "", cwd);
    index += GIT_VALUE_OPTIONS.includes(gitWords[index]) ? 2 : 1;
  }
  if (gitWords[index] !== "push") return undefined;
  const pushWords = gitWords.slice(index + 1);
  const has = (...options: string[]): boolean => pushWords.some((word) => options.includes(word));
  const [positionalRemote, ...refspecs] = readOperands(pushWords, PUSH_VALUE_OPTIONS);
  const remote = positionalRemote ?? readOption(pushWords, ["--repo"]);
  // `:` alone pushes every branch the remote has too.
  const isMatching = refspecs.some((refspec) => /^\+?:$/.test(refspec));
  const refs = [...(isMatching || has("--all", "--branches", "--mirror") ? [PushRefs.Branches] : []), ...(has("--tags", "--mirror") ? [PushRefs.Tags] : [])];
  const pairs = refspecs
    .filter((refspec) => refspec !== "tag")
    .map((refspec) => (CURRENT_BRANCH_SUBSTITUTION.test(refspec) ? "HEAD" : refspec.replace(/^\+/, "")))
    .map((refspec) => [refspec.split(":")[0], refspec.split(":")[1]]);
  const isDeleting = has("--delete", "-d");
  const revisions = isDeleting ? [] : pairs.map(([source]) => source).filter(Boolean);
  const isHeadImplied = refspecs.length === 0 && refs.length === 0 && !isDeleting;
  return {
    request: { cwd: cwd, ...(remote === undefined ? {} : { remote: remote }), ...(isHeadImplied ? {} : { revisions: revisions }), refs: refs },
    destinations: isDeleting ? [] : pairs.filter(([source, destination]) => source && destination).map(([, destination]) => destination),
  };
}

const changesCommits = (words: readonly string[]): boolean => {
  const gitWords = wordsFromProgram(words, ["git"]);
  const subcommand = gitWords && readOperands(gitWords.slice(1), GIT_VALUE_OPTIONS)[0];
  return subcommand !== undefined && !COMMIT_KEEPING_GIT_COMMANDS.includes(subcommand);
};

/** The words of a command that set variables for what runs after it. */
function listKeptAssignments({ words }: EarlierStep): string[] {
  const settingWords = wordsFromProgram(words, VARIABLE_SETTING_PROGRAMS);
  const isSetting = settingWords !== undefined || words[0]?.startsWith("$env:") || words.every((word) => SHELL_ASSIGNMENT.test(word));
  return isSetting ? words : [];
}

/** Whether a push is told to use another repository, or other remotes, than its directory's own. */
function overridesRepository({ words, earlierSteps }: LocatedCommand, gitWords: readonly string[]): boolean {
  const options = gitWords.slice(0, gitWords.indexOf("push"));
  const assignments = [...earlierSteps.flatMap(listKeptAssignments), ...words];
  return assignments.some((word) => GIT_REPOSITORY_VARIABLE.test(word)) || options.some((word) => GIT_REPOSITORY_OPTION.test(word) || GIT_REMOTE_SETTING.test(word));
}

function readPush(command: LocatedCommand, gitWords: readonly string[], deps: BrainLeakGateDeps): PushContents | undefined {
  const push = parsePush(gitWords, command.directory ?? "");
  if (!push) return undefined;
  if (overridesRepository(command, gitWords)) {
    return { targets: [], texts: [], unreadReason: "This push overrides Git's repository or remote settings. Run it as `git -C <repository> push`." };
  }
  if (command.directory === undefined) return { targets: [], texts: [], unreadReason: "Where this push runs cannot be told. Run it on its own, as `git -C <repository> push`." };
  let plan: PushPlan | undefined;
  try {
    if ([push.request.cwd, push.request.remote ?? "", ...(push.request.revisions ?? [])].some((word) => SHELL_COMPUTED_WORD.test(word))) {
      throw new Error("This push names its remote or branch through the shell. Write the names out.");
    }
    const isStale = command.earlierSteps.some(({ words }) => changesCommits(words));
    // What the remote is called still holds; the commits do not exist yet.
    plan = locatePush(isStale ? { ...push.request, revisions: [], refs: [] } : push.request, deps);
    if (isStale) throw new Error("This push publishes commits the same command makes, which cannot be read yet. Push in a command of its own.");
    const contents = hasPushPass(plan, deps) ? readPushNames(plan) : readPlannedPush(plan, deps);
    return { ...contents, texts: [...contents.texts, { label: "the branch name", text: push.destinations.join("\n"), kind: TextKind.Code }] };
  } catch (error) {
    return { ...(plan ? readPushNames(plan) : { targets: [], texts: [] }), unreadReason: messageOf(error) };
  }
}

/** Why a shell command may not run; undefined when it publishes nothing that gives a private brain away. */
export function findBrainLeak(input: HookInput, deps: BrainLeakGateDeps): string | undefined {
  if (!isShellToolCall(input)) return undefined;
  const script = input.tool_input?.command ?? "";
  const cwd = input.cwd ?? process.cwd();
  const commands = locateCommands(script, cwd);
  for (const command of commands) {
    const hostWords = wordsFromProgram(command.words, CODE_HOST_PROGRAMS);
    const gitWords = wordsFromProgram(command.words, ["git"]);
    const isPosting = hostWords !== undefined && isPost(hostWords);
    const contents = isPosting ? readPost(command, hostWords, script, commands, deps) : gitWords && readPush(command, gitWords, deps);
    if (!contents) continue;
    const check = checkSlotLeak(command.directory ?? cwd, contents, deps, deps.sessionsPath);
    const refusal = describeLeakCheck(check);
    if (refusal === undefined) continue;
    const isUnsure = check.outcome === LeakOutcome.Unchecked || (check.outcome === LeakOutcome.Refused && check.target.visibility === RepositoryVisibility.Unknown);
    if (!isUnsure || (isPosting && isAccountPost(hostWords))) return refusal;
    return `${refusal}\n${isPosting ? POST_ADVICE : PUSH_ADVICE}`;
  }
  return undefined;
}
