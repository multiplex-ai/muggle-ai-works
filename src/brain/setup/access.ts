import { randomUUID } from "crypto";
import { closeSync, openSync, readdirSync, realpathSync, rmSync, statSync, writeSync } from "fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "path";
import { GITHUB_HOST, GITLAB_HOST, REPOSITORY_SEGMENT } from "../visibility/constants.js";
import { CHECK_FILE_PREFIX, CHECK_FILE_REMOVE_RETRIES, GITLAB_PUSH_ACCESS_LEVEL, REMOTE_QUERY_TIMEOUT_MS } from "./constants.js";
import { AccessProblem, PushPermission, type FolderProblem, type SetupDeps } from "./types.js";

/** A path with links followed; one that does not exist yet goes through its nearest existing parent. */
export function canonicalPath(path: string): string {
  const absolutePath = resolve(path);
  try {
    return realpathSync.native(absolutePath);
  } catch {
    const parent = dirname(absolutePath);
    return parent === absolutePath ? absolutePath : join(canonicalPath(parent), basename(absolutePath));
  }
}

/** Whether `folder` is `path` or holds it, links followed. */
export function holdsPath(folder: string, path: string): boolean {
  const relativePath = relative(canonicalPath(folder), canonicalPath(path));
  return !isAbsolute(relativePath) && relativePath.split(sep)[0] !== "..";
}

function checkWrite(folder: string): FolderProblem | undefined {
  const checkPath = join(folder, `${CHECK_FILE_PREFIX}${randomUUID()}.tmp`);
  let isCreated = false;
  let problem: FolderProblem | undefined;
  try {
    const fileDescriptor = openSync(checkPath, "wx");
    isCreated = true;
    try {
      writeSync(fileDescriptor, "ok");
    } finally {
      closeSync(fileDescriptor);
    }
  } catch {
    problem = { problem: AccessProblem.NotWritable };
  }
  if (!isCreated) return problem;
  try {
    // Node retries a held file only for a recursive removal.
    rmSync(checkPath, { force: true, recursive: true, maxRetries: CHECK_FILE_REMOVE_RETRIES });
  } catch {
    return { problem: AccessProblem.CheckFileLeft, leftBehindPath: checkPath };
  }
  return problem;
}

/** What stops a folder from being used; undefined when it can be read and written. */
export function checkFolderAccess(folder: string, homeDirectory: string): FolderProblem | undefined {
  try {
    if (!statSync(folder).isDirectory()) return { problem: AccessProblem.NotAFolder };
  } catch (error) {
    const isMissing = (error as NodeJS.ErrnoException).code === "ENOENT";
    return { problem: isMissing ? AccessProblem.NotFound : AccessProblem.NotReadable };
  }
  if (holdsPath(folder, homeDirectory)) return { problem: AccessProblem.TooBroad };
  try {
    readdirSync(folder);
  } catch {
    return { problem: AccessProblem.NotReadable };
  }
  return checkWrite(folder);
}

function toGitLabPermission(stdout: string): PushPermission {
  const { permissions } = JSON.parse(stdout) as {
    permissions?: { project_access?: { access_level?: number } | null; group_access?: { access_level?: number } | null };
  };
  const levels = [permissions?.project_access?.access_level, permissions?.group_access?.access_level].filter(
    (level): level is number => typeof level === "number",
  );
  if (levels.length === 0) return PushPermission.Unknown;
  return Math.max(...levels) >= GITLAB_PUSH_ACCESS_LEVEL ? PushPermission.Granted : PushPermission.Denied;
}

/** Asks the repository's host whether the user may push; changes nothing there. */
export function askPushPermission(repositoryKey: string, deps: SetupDeps): PushPermission {
  const [host, ...segments] = repositoryKey.split("/");
  if (!segments.every((segment) => REPOSITORY_SEGMENT.test(segment))) return PushPermission.Unknown;
  const path = segments.join("/");
  // Run from the home folder, so no repository's own CLI configuration applies.
  const options = { cwd: deps.homeDirectory, timeoutMs: REMOTE_QUERY_TIMEOUT_MS };
  try {
    if (host === GITHUB_HOST) {
      const outcome = deps.runCommand("gh", ["api", "--hostname", host, `repos/${path}`, "--jq", ".permissions.push"], options);
      const answer = outcome?.exitCode === 0 ? outcome.stdout.trim() : "";
      return answer === "true" ? PushPermission.Granted : answer === "false" ? PushPermission.Denied : PushPermission.Unknown;
    }
    if (host === GITLAB_HOST) {
      const outcome = deps.runCommand("glab", ["api", "--hostname", host, `projects/${encodeURIComponent(path)}`], options);
      return outcome?.exitCode === 0 ? toGitLabPermission(outcome.stdout) : PushPermission.Unknown;
    }
  } catch {
    return PushPermission.Unknown;
  }
  return PushPermission.Unknown;
}
