import { execFileSync } from "child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { dirname, join } from "path";
import { defaultGitRunner } from "../../brain/documents/gitRunner.js";
import { openBrain } from "../../brain/documents/openBrain.js";
import type { GitRunner, OpenBrain } from "../../brain/documents/types.js";
import { describeNewBrain } from "../../brain/setting/brainStore.js";
import { BrainKind, BrainResolutionStatus, BrainRule, type BrainResolution } from "../../brain/setting/types.js";

export const BRAIN_URL = "https://github.com/acme/handbook.git";

export const makeFolder = (): string => realpathSync.native(mkdtempSync(join(tmpdir(), "muggle-brain-documents-")));

export function writeFiles(root: string, files: Record<string, string | Buffer>): void {
  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), contents);
  }
}

export function git(cwd: string, ...args: string[]): string {
  const identity = ["-c", "user.name=Acme", "-c", "user.email=dev@acme.example", "-c", "core.autocrlf=false", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null"];
  return execFileSync("git", [...identity, ...args], { cwd: cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

export function commitAll(repository: string): void {
  git(repository, "add", "-A");
  git(repository, "commit", "--quiet", "-m", "update");
}

/** The real runner, with the brain's URL served from a local repository. */
export const serveFrom = (repository: string): GitRunner => (args, options) =>
  defaultGitRunner(
    args.map((argument) => (argument === BRAIN_URL ? repository : argument)),
    options.protocols === undefined ? options : { ...options, protocols: "file" },
  );

export const readyAt = (kind: BrainKind.Folder | BrainKind.Git, location: string): BrainResolution => ({
  status: BrainResolutionStatus.Ready,
  rule: BrainRule.PersonalDefault,
  brain: describeNewBrain({ kind: kind, location: location }),
});

export function openFolder(root: string, dataDir: string): OpenBrain {
  const opened = openBrain(readyAt(BrainKind.Folder, root), { dataDir: dataDir, runGit: () => null });
  if (opened.status !== BrainResolutionStatus.Ready) throw new Error(`The brain is ${opened.status}.`);
  return opened.brain;
}
