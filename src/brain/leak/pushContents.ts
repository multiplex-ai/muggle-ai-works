import { randomUUID } from "crypto";
import { extname } from "path";
import { boundedChildTimeoutMs } from "../../hook-budget/childProcessBudget.js";
import { repositoryKeyOfRemote } from "../setting/repositoryKey.js";
import { PROSE_EXTENSIONS, PUSH_READ_TIMEOUT_MS } from "./constants.js";
import { PushRefs, TextKind, type LeakDeps, type LeakTarget, type PublishedText, type PushContents, type PushPlan, type PushRequest } from "./types.js";

/** Git's answer, or undefined when it has none. */
function askGit(args: string[], cwd: string, deps: LeakDeps): string | undefined {
  const timeoutMs = boundedChildTimeoutMs(PUSH_READ_TIMEOUT_MS);
  const outcome = timeoutMs === null ? null : deps.runGit(args, { cwd: cwd, timeoutMs: timeoutMs });
  if (!outcome) throw new Error("Git did not finish reading what would be pushed. Run `muggle brain check --push`, which has no hook time limit.");
  return outcome.exitCode === 0 ? outcome.stdout.toString("utf8").trim() || undefined : undefined;
}

function findPushRemote(cwd: string, deps: LeakDeps): string {
  const branch = askGit(["symbolic-ref", "--quiet", "--short", "HEAD"], cwd, deps);
  const settings = [...(branch ? [`branch.${branch}.pushRemote`] : []), "remote.pushDefault", ...(branch ? [`branch.${branch}.remote`] : [])];
  for (const setting of settings) {
    const remote = askGit(["config", "--get", setting], cwd, deps);
    if (remote) return remote;
  }
  return "origin";
}

const toTarget = (url: string): LeakTarget => {
  const repositoryKey = repositoryKeyOfRemote(url);
  return repositoryKey === undefined ? {} : { repositoryKey: repositoryKey };
};

/** Where a remote pushes, and its name when its known branches tell what those places hold already. */
function locateRemote(writtenRemote: string, cwd: string, deps: LeakDeps): { targets: LeakTarget[]; name?: string } {
  const names = askGit(["remote"], cwd, deps)?.split(/\r?\n/) ?? [];
  const fetchKey = (name: string): string | undefined => toTarget(askGit(["remote", "get-url", "--", name], cwd, deps) ?? "").repositoryKey;
  if (names.includes(writtenRemote)) {
    const targets = (askGit(["remote", "get-url", "--push", "--all", "--", writtenRemote], cwd, deps) ?? "").split(/\r?\n/).filter(Boolean).map(toTarget);
    // A remote may push elsewhere than it fetches from, and its known branches say nothing of that place.
    const key = fetchKey(writtenRemote);
    const isSamePlace = key !== undefined && targets.every(({ repositoryKey }) => repositoryKey === key);
    return { targets: targets, ...(isSamePlace ? { name: writtenRemote } : {}) };
  }
  const target = toTarget(writtenRemote);
  const name = names.find((candidate) => target.repositoryKey !== undefined && fetchKey(candidate) === target.repositoryKey);
  return { targets: [target], ...(name === undefined ? {} : { name: name }) };
}

/** The lines each file gains in one commit's patch, and the names it gives files. */
function readPatch(patch: string, commit: string): PublishedText[] {
  const texts: PublishedText[] = [];
  const paths: string[] = [];
  let path = "";
  let added: string[] = [];
  // Zero outside a hunk, else how many parents the patch compares with.
  let prefixLength = 0;
  const finishFile = (): void => {
    const kind = PROSE_EXTENSIONS.has(extname(path).toLowerCase()) ? TextKind.Prose : TextKind.Code;
    // Text in a two-byte encoding holds a zero byte beside each plain letter.
    if (added.length > 0) texts.push({ label: `${path} (commit ${commit})`, text: added.join("\n").replaceAll("\0", ""), kind: kind });
    added = [];
  };
  for (const line of patch.split("\n")) {
    const hunk = /^(@{2,}) /.exec(line);
    if (hunk) prefixLength = hunk[1].length - 1;
    else if (line.startsWith("diff --")) {
      finishFile();
      prefixLength = 0;
    } else if (prefixLength > 0) {
      if (line.slice(0, prefixLength).includes("+")) added.push(line.slice(prefixLength));
    } else {
      // The summary before the patches names every file, empty ones included; a deleted file's name is not published.
      const listed = /^:+\d{6} [^\t]* (?!D+\t)[A-Z]+\d*\t(?:.*\t)?"?(.+?)"?$/.exec(line);
      if (listed) paths.push(listed[1]);
      path = /^\+\+\+ "?b\/(.+?)"?\t?$/.exec(line)?.[1] ?? path;
    }
  }
  finishFile();
  if (paths.length > 0) texts.push({ label: `a file name (commit ${commit})`, text: paths.join("\n"), kind: TextKind.Code });
  return texts;
}

const REF_NAMESPACES: Readonly<Record<PushRefs, string>> = { [PushRefs.Branches]: "refs/heads", [PushRefs.Tags]: "refs/tags" };

/**
 * Finds where a push goes and which commits it starts from.
 * @throws When git cannot say.
 */
export function locatePush(request: PushRequest, deps: LeakDeps): PushPlan {
  const { cwd, refs = [] } = request;
  const revisions = request.revisions ?? ["HEAD"];
  const { targets, name: remoteName } = locateRemote(request.remote ?? findPushRemote(cwd, deps), cwd, deps);
  const commits = revisions.map((revision) => {
    const commit = revision.startsWith("-") ? undefined : askGit(["rev-parse", "--verify", "--quiet", `${revision}^{commit}`], cwd, deps);
    if (!commit) throw new Error(`Git knows no commit named ${revision}.`);
    return commit;
  });
  const branch = revisions.includes("HEAD") ? askGit(["symbolic-ref", "--quiet", "--short", "HEAD"], cwd, deps) : undefined;
  const refNames = refs.length === 0 ? undefined : askGit(["for-each-ref", "--format=%(refname:short)", ...refs.map((kind) => REF_NAMESPACES[kind])], cwd, deps);
  return {
    cwd: cwd,
    targets: targets,
    ...(remoteName === undefined ? {} : { remoteName: remoteName }),
    commits: commits,
    refs: refs,
    names: [...revisions.filter((revision) => revision !== "HEAD"), ...(branch ? [branch] : []), ...(refNames?.split(/\r?\n/) ?? [])],
  };
}

/** The names a push publishes, read without its commits. */
export const readPushNames = (plan: PushPlan): PushContents => ({
  targets: plan.targets,
  texts: [{ label: "the branch name", text: plan.names.join("\n"), kind: TextKind.Code }],
});

/**
 * Reads what a push would publish: commit messages, added lines, and the names of files and branches.
 * @throws When git cannot say, so a caller never takes that for an empty push.
 */
export function readPlannedPush(plan: PushPlan, deps: LeakDeps): PushContents {
  const { cwd, commits, refs, remoteName } = plan;
  if (commits.length === 0 && refs.length === 0) return { targets: plan.targets, texts: [] };
  // Nothing in a commit can hold this, so none can pass for the start of another.
  const marker = `muggle-commit-${randomUUID()}`;
  const timeoutMs = boundedChildTimeoutMs(PUSH_READ_TIMEOUT_MS);
  // Each commit is read, not the sum: a line added and removed again is published all the same.
  const log = timeoutMs === null ? null : deps.runGit(
    [
      "-c", "core.quotePath=false", "log", "--encoding=UTF-8", "--no-show-signature", "--no-color", "--no-ext-diff", "--no-textconv", "--no-notes", "--no-relative",
      // A repository's attributes can otherwise hide a file's lines as binary.
      "--text", "--raw",
      "--src-prefix=a/", "--dst-prefix=b/", "--patch", "--cc", "--unified=0", `--format=${marker}%n%h%n%B%n${marker}`,
      ...commits, ...refs, ...(remoteName === undefined ? [] : ["--not", `--remotes=${remoteName}`]), "--",
    ],
    { cwd: cwd, timeoutMs: timeoutMs },
  );
  if (log?.exitCode !== 0) {
    throw new Error("The commits to push could not all be read. Push fewer at a time, or run `muggle brain check --push`, which has no hook time limit.");
  }
  const { targets, texts } = readPushNames(plan);
  const [, ...parts] = log.stdout.toString("utf8").split(`${marker}\n`);
  for (let index = 0; index < parts.length; index += 2) {
    const [commit, ...message] = parts[index].split("\n");
    texts.push({ label: `the message of commit ${commit}`, text: message.join("\n"), kind: TextKind.Prose }, ...readPatch(parts[index + 1] ?? "", commit));
  }
  return { targets: targets, texts: texts };
}

/** {@link locatePush}, then {@link readPlannedPush}. */
export const readPushContents = (request: PushRequest, deps: LeakDeps): PushContents => readPlannedPush(locatePush(request, deps), deps);
