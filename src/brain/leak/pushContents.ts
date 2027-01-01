import { extname } from "path";
import { boundedChildTimeoutMs } from "../../hook-budget/childProcessBudget.js";
import { repositoryKeyOfRemote } from "../setting/repositoryKey.js";
import { PROSE_EXTENSIONS, PUSH_READ_TIMEOUT_MS } from "./constants.js";
import { TextKind, type LeakDeps, type LeakTarget, type PublishedText, type PushContents, type PushRequest } from "./types.js";

const COMMIT_FORMAT = "--format=%x00%h%n%B%x00";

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

/** Where a remote pushes, and the name its known branches are kept under. */
function locateRemote(writtenRemote: string, cwd: string, deps: LeakDeps): { targets: LeakTarget[]; name?: string } {
  const names = askGit(["remote"], cwd, deps)?.split(/\r?\n/) ?? [];
  const pushTargets = (name: string): LeakTarget[] =>
    (askGit(["remote", "get-url", "--push", "--all", "--", name], cwd, deps) ?? "").split(/\r?\n/).filter(Boolean).map(toTarget);
  if (names.includes(writtenRemote)) return { targets: pushTargets(writtenRemote), name: writtenRemote };
  const target = toTarget(writtenRemote);
  const name = names.find((candidate) => target.repositoryKey !== undefined && pushTargets(candidate).some((known) => known.repositoryKey === target.repositoryKey));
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
    if (added.length > 0) texts.push({ label: `${path} (commit ${commit})`, text: added.join("\n"), kind: kind });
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
      const name = /^(?:\+\+\+ "?b\/|(?:rename|copy) to "?)(.+?)"?\t?$/.exec(line.replace(/\r$/, ""));
      if (!name) continue;
      path = name[1];
      paths.push(path);
    }
  }
  finishFile();
  if (paths.length > 0) texts.push({ label: `a file name (commit ${commit})`, text: paths.join("\n"), kind: TextKind.Code });
  return texts;
}

/**
 * Reads what a push would publish: commit messages, added lines, and the names of files and branches.
 * @throws When git cannot say, so a caller never takes that for an empty push.
 */
export function readPushContents(request: PushRequest, deps: LeakDeps): PushContents {
  const { cwd } = request;
  const revisions = request.revisions ?? ["HEAD"];
  const { targets, name: remoteName } = locateRemote(request.remote ?? findPushRemote(cwd, deps), cwd, deps);
  if (revisions.length === 0) return { targets: targets, texts: [] };
  const commits = revisions.map((revision) => {
    const commit = revision.startsWith("-") ? undefined : askGit(["rev-parse", "--verify", "--quiet", `${revision}^{commit}`], cwd, deps);
    if (!commit) throw new Error(`Git knows no commit named ${revision}.`);
    return commit;
  });
  const timeoutMs = boundedChildTimeoutMs(PUSH_READ_TIMEOUT_MS);
  // Each commit is read, not the sum: a line added and removed again is published all the same.
  const log = timeoutMs === null ? null : deps.runGit(
    [
      "-c", "core.quotePath=false", "log", "--encoding=UTF-8", "--no-show-signature", "--no-color", "--no-ext-diff", "--no-textconv", "--no-notes", "--no-relative",
      "--src-prefix=a/", "--dst-prefix=b/", "--patch", "--cc", "--unified=0", COMMIT_FORMAT,
      ...commits, ...(remoteName === undefined ? [] : ["--not", `--remotes=${remoteName}`]), "--",
    ],
    { cwd: cwd, timeoutMs: timeoutMs },
  );
  if (log?.exitCode !== 0) {
    throw new Error("The commits to push could not all be read. Push fewer at a time, or run `muggle brain check --push`, which has no hook time limit.");
  }
  const branch = askGit(["symbolic-ref", "--quiet", "--short", "HEAD"], cwd, deps);
  const names = [...revisions.filter((revision) => revision !== "HEAD"), ...(branch && revisions.includes("HEAD") ? [branch] : [])];
  const texts: PublishedText[] = [{ label: "the branch name", text: names.join("\n"), kind: TextKind.Code }];
  const [, ...parts] = log.stdout.toString("utf8").split("\0");
  for (let index = 0; index < parts.length; index += 2) {
    const [commit, ...message] = parts[index].split("\n");
    texts.push({ label: `the message of commit ${commit}`, text: message.join("\n"), kind: TextKind.Prose }, ...readPatch(parts[index + 1] ?? "", commit));
  }
  return { targets: targets, texts: texts };
}
