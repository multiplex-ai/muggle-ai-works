import { mkdirSync, rmSync } from "fs";
import { join } from "path";
import { withFileLock } from "../../guardrails/store/fileLock.js";
import { boundedChildTimeoutMs } from "../../hook-budget/childProcessBudget.js";
import { parseGitLocation } from "../setting/location.js";
import {
  GIT_BATCH_BYTES,
  GIT_COPIES_FOLDER_NAME,
  GIT_COPY_LOCK_WAIT_MS,
  GIT_COPY_REF,
  GIT_LOCAL_TIMEOUT_MS,
  GIT_NETWORK_PROTOCOLS,
  GIT_NETWORK_TIMEOUT_MS,
  GIT_TREE_FILE,
  MAX_DOCUMENTS,
  MAX_DOCUMENT_BYTES,
} from "./constants.js";
import { isListedPath } from "./documentPath.js";
import { tooLarge } from "./documentText.js";
import { BrainDocumentError } from "./errors.js";
import { hashText } from "./hash.js";
import { BrainDocumentProblem, type DocumentBytes, type DocumentSource, type GitOutcome, type GitTreeFile, type OpenBrainDeps } from "./types.js";

const unreadableCopy = (): BrainDocumentError =>
  new BrainDocumentError(BrainDocumentProblem.Unreachable, "Muggle's copy of the brain could not be read. Try again.");

function runGit(deps: OpenBrainDeps, args: string[], isNetwork: boolean, input?: string): GitOutcome | null {
  const timeoutMs = boundedChildTimeoutMs(isNetwork ? GIT_NETWORK_TIMEOUT_MS : GIT_LOCAL_TIMEOUT_MS);
  if (timeoutMs === null) return null;
  return deps.runGit(args, {
    cwd: deps.dataDir,
    timeoutMs: timeoutMs,
    ...(input === undefined ? {} : { input: input }),
    ...(isNetwork ? { protocols: GIT_NETWORK_PROTOCOLS } : {}),
  });
}

function fetchInto(copyPath: string, location: string, deps: OpenBrainDeps): GitOutcome | null {
  // An empty template, so no hook from the user's own template is installed.
  const created = runGit(deps, ["init", "--quiet", "--bare", "--template=", "--", copyPath], false);
  if (created?.exitCode !== 0) return created;
  return runGit(
    deps,
    [
      `--git-dir=${copyPath}`, "fetch", "--quiet", "--force", "--no-tags", "--no-auto-gc", "--no-recurse-submodules",
      "--no-write-fetch-head", "--depth=1", "--", location, `+HEAD:${GIT_COPY_REF}`,
    ],
    true,
  );
}

/** The commit now at the default branch; null for a repository with no commits, undefined when out of reach. */
function fetchLatest(copyPath: string, location: string, deps: OpenBrainDeps): string | null | undefined {
  let fetched = fetchInto(copyPath, location, deps);
  if (!fetched) return undefined;
  if (fetched.exitCode !== 0) {
    const remoteRefs = runGit(deps, ["ls-remote", "--quiet", "--", location], true);
    if (remoteRefs?.exitCode !== 0) return undefined;
    if (remoteRefs.stdout.length === 0) return null;
    // The remote answers, so the copy is what is broken: an interrupted fetch can leave a lock behind.
    rmSync(copyPath, { recursive: true, force: true });
    fetched = fetchInto(copyPath, location, deps);
    if (fetched?.exitCode !== 0) return undefined;
  }
  const commit = runGit(deps, [`--git-dir=${copyPath}`, "rev-parse", "--verify", "--quiet", `${GIT_COPY_REF}^{commit}`], false);
  return commit?.exitCode === 0 ? commit.stdout.toString("utf8").trim() : undefined;
}

function listTree(copyPath: string, commit: string, deps: OpenBrainDeps): Map<string, GitTreeFile> {
  const listed = runGit(deps, [`--git-dir=${copyPath}`, "ls-tree", "-r", "-l", "-z", "--full-tree", commit], false);
  if (listed?.exitCode !== 0) throw unreadableCopy();
  const files = new Map<string, GitTreeFile>();
  for (const entry of listed.stdout.toString("utf8").split("\0")) {
    const file = GIT_TREE_FILE.exec(entry);
    if (file) files.set(file[3], { objectId: file[1], size: Number(file[2]) });
  }
  return files;
}

function readObjects(copyPath: string, files: GitTreeFile[], deps: OpenBrainDeps): Buffer[] {
  const input = files.map((file) => `${file.objectId}\n`).join("");
  const printed = runGit(deps, [`--git-dir=${copyPath}`, "cat-file", "--batch"], false, input);
  if (printed?.exitCode !== 0) throw unreadableCopy();
  let offset = 0;
  return files.map((file) => {
    const header = Buffer.from(`${file.objectId} blob ${file.size}\n`);
    const start = offset + header.length;
    if (!printed.stdout.subarray(offset, start).equals(header)) throw unreadableCopy();
    offset = start + file.size + 1;
    return printed.stdout.subarray(start, start + file.size);
  });
}

function createGitSource(copyPath: string, files: Map<string, GitTreeFile>, deps: OpenBrainDeps): DocumentSource {
  return {
    list: () => {
      const paths = [...files.keys()].filter(isListedPath).sort();
      return { paths: paths.slice(0, MAX_DOCUMENTS), isIncomplete: paths.length > MAX_DOCUMENTS };
    },
    read: (path) => {
      const file = files.get(path);
      if (!file) return undefined;
      if (file.size > MAX_DOCUMENT_BYTES) throw tooLarge(path);
      return readObjects(copyPath, [file], deps)[0];
    },
    *readEach(paths): Iterable<DocumentBytes> {
      let batch: [string, GitTreeFile][] = [];
      let batchBytes = 0;
      const readBatch = (): DocumentBytes[] => {
        const contents = batch.length > 0 ? readObjects(copyPath, batch.map(([, file]) => file), deps) : [];
        const documents = batch.map(([path], index) => ({ path: path, bytes: contents[index] }));
        batch = [];
        batchBytes = 0;
        return documents;
      };
      for (const path of paths) {
        const file = files.get(path);
        if (!file || file.size > MAX_DOCUMENT_BYTES) continue;
        if (batchBytes + file.size > GIT_BATCH_BYTES) yield* readBatch();
        batch.push([path, file]);
        batchBytes += file.size;
      }
      yield* readBatch();
    },
  };
}

/**
 * Fetches a git brain's default branch into Muggle's own copy, never a clone of the user's.
 * @returns undefined when the brain is out of reach.
 */
export function openGitSource(writtenLocation: string, deps: OpenBrainDeps): DocumentSource | undefined {
  const location = parseGitLocation(writtenLocation)?.location;
  if (!location) return undefined;
  const copiesFolder = join(deps.dataDir, GIT_COPIES_FOLDER_NAME);
  const copyPath = join(copiesFolder, hashText(location));
  mkdirSync(copiesFolder, { recursive: true, mode: 0o700 });
  return withFileLock(`${copyPath}.lock`, GIT_COPY_LOCK_WAIT_MS, () => {
    const commit = fetchLatest(copyPath, location, deps);
    if (commit === undefined) return undefined;
    return createGitSource(copyPath, commit === null ? new Map<string, GitTreeFile>() : listTree(copyPath, commit, deps), deps);
  });
}
