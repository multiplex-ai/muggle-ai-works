import { existsSync, realpathSync } from "fs";
import { basename, dirname, join, resolve } from "path";
import { defaultSkipProbes } from "../../e2e-skip/probes.js";
import { DOT_GIT } from "../../git-dir/constants.js";
import { locateGitDir, readRemoteUrl } from "../../git-dir/gitDir.js";
import { repoKeyOfRemoteUrl } from "../../guardrails/changeIdentity.js";
import { CHANGE_REPO_REMOTE } from "../../guardrails/constants.js";
import { HOST_ALIASES, OWNER_FIRST_HOSTS, SCHEMELESS_REMOTE } from "./constants.js";

/** The key of a remote, the same for its SSH and HTTPS forms: `github.com/acme/web`. */
export function repositoryKeyOfRemote(remoteUrl: string): string | undefined {
  // Rewritten to the one schemeless form the shared reader accepts, which also drops a password in the login.
  const key = repoKeyOfRemoteUrl(remoteUrl.trim().replace(SCHEMELESS_REMOTE, "git@$1:$2"));
  if (!key) return undefined;
  const hostEnd = key.indexOf("/");
  const host = key.slice(0, hostEnd);
  return `${HOST_ALIASES[host] ?? host}${key.slice(hostEnd)}`;
}

/** The host and owner a repository key names, or undefined when it names none. */
export function ownerOfRepositoryKey(repositoryKey: string): string | undefined {
  const segments = repositoryKey.split("/");
  if (segments.length < 3 || segments[0] === "") return undefined;
  return segments.slice(0, OWNER_FIRST_HOSTS.has(segments[0]) ? 2 : -1).join("/");
}

/** The root of the working tree containing `cwd`. */
export function findWorkingTreeRoot(cwd: string): string | undefined {
  let directory = resolve(cwd);
  while (!existsSync(join(directory, DOT_GIT))) {
    const parent = dirname(directory);
    if (parent === directory) return undefined;
    directory = parent;
  }
  return directory;
}

function canonicalPath(path: string): string {
  try {
    return realpathSync.native(path);
  } catch {
    return resolve(path);
  }
}

/** The key a repository's choices are stored under: its origin, else its main working tree; undefined outside one. */
export function resolveRepositoryKey(cwd: string): string | undefined {
  const location = locateGitDir(cwd, defaultSkipProbes.readTextFile);
  if (!location) return undefined;
  const writtenUrl = readRemoteUrl(cwd, CHANGE_REPO_REMOTE, defaultSkipProbes.readTextFile);
  const remoteUrl = writtenUrl ?? defaultSkipProbes.runGit(["remote", "get-url", CHANGE_REPO_REMOTE], cwd);
  const remoteKey = remoteUrl ? repositoryKeyOfRemote(remoteUrl) : undefined;
  if (remoteKey) return remoteKey;
  const commonDir = canonicalPath(location.commonDir);
  return basename(commonDir) === DOT_GIT ? dirname(commonDir) : commonDir;
}
